import {
  describe,
  expect,
  it,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
} from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { captureLogger } from '../../../test/support/capture-logger';
import {
  PASSWORDS,
  startPostgres,
  type TestPostgres,
} from '../../../test/support/containers';
import { runNode } from '../../../test/support/run-node';
import { runMigrations, type RunMigrationsOptions } from './migrator';

const TABLE = 'erp_migrations.applied_migrations';
const INSUFFICIENT_PRIVILEGE = '42501';

let postgres: TestPostgres;
let directory: string;

beforeAll(async () => {
  postgres = await startPostgres();
});

afterAll(async () => {
  await postgres?.container.stop();
});

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'erp-migrations-'));
});

afterEach(async () => {
  rmSync(directory, { recursive: true, force: true });
  // Base como recién creada para la prueba siguiente.
  await postgres.as('postgres', async (client) => {
    await client.query('DROP SCHEMA IF EXISTS erp_migrations CASCADE');
    // Las de las pruebas y las de las migraciones del repositorio.
    await client.query(`
      DO $$
      DECLARE name text;
      BEGIN
        FOR name IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
          EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', name);
        END LOOP;
        -- Borrar las tablas no borra las funciones de sus triggers.
        DROP FUNCTION IF EXISTS public.audit_log_reject_change();
      END $$`);
  });
});

const write = (name: string, sql: string) =>
  writeFileSync(path.join(directory, name), sql);

const migrate = (options: Partial<RunMigrationsOptions> = {}) =>
  runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
    directory,
    ...options,
  });

/** Primera columna de la primera fila, leída como superusuario. */
const scalar = (sql: string) =>
  postgres.as('postgres', async (client) => {
    const { rows } = await client.query({ text: sql, rowMode: 'array' });
    return (rows[0] as unknown[] | undefined)?.[0];
  });

const recorded = () =>
  scalar(`SELECT array_agg(name ORDER BY name) FROM ${TABLE}`);
const tableExists = (name: string) =>
  scalar(`SELECT to_regclass('public.${name}') IS NOT NULL`);
const ownerOf = (schema: string, table: string) =>
  scalar(
    `SELECT tableowner FROM pg_tables WHERE schemaname = '${schema}' AND tablename = '${table}'`,
  );

// Sin IF NOT EXISTS: aplicar dos veces cualquiera de estas falla.
const CREATE_WIDGETS = 'CREATE TABLE widgets (id int PRIMARY KEY);';
const CREATE_GADGETS =
  'CREATE TABLE gadgets (id int PRIMARY KEY);\nINSERT INTO gadgets VALUES (1);';

describe('runMigrations', () => {
  it('prepares an empty database and can run again', async () => {
    await expect(migrate()).resolves.toEqual([]);
    await expect(migrate()).resolves.toEqual([]);

    expect(await ownerOf('erp_migrations', 'applied_migrations')).toBe(
      'erp_owner',
    );
  });

  it('applies each migration once, as erp_owner, in public', async () => {
    write('0001_widgets.sql', CREATE_WIDGETS);
    write('0002_gadgets.sql', CREATE_GADGETS);

    await expect(migrate()).resolves.toEqual([
      '0001_widgets.sql',
      '0002_gadgets.sql',
    ]);
    await expect(migrate()).resolves.toEqual([]);

    expect(await ownerOf('public', 'widgets')).toBe('erp_owner');
    expect(await ownerOf('public', 'gadgets')).toBe('erp_owner');
    expect(await scalar('SELECT count(*)::int FROM gadgets')).toBe(1);
    // Las tablas nacen cerradas (diseño de la fase 1, D2): cada migración
    // concede lo justo.
    for (const role of ['erp_app', 'erp_platform']) {
      expect(
        await scalar(
          `SELECT has_any_column_privilege('${role}', 'widgets', 'SELECT, INSERT, UPDATE, REFERENCES')
               OR has_table_privilege('${role}', 'widgets', 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')`,
        ),
      ).toBe(false);
    }
  });

  it('applies only the new migrations later', async () => {
    write('0001_widgets.sql', CREATE_WIDGETS);
    await migrate();
    write('0002_gadgets.sql', CREATE_GADGETS);

    await expect(migrate()).resolves.toEqual(['0002_gadgets.sql']);
  });

  it('is safe when several processes run it at once', async () => {
    // La pausa asegura que las ejecuciones se solapen.
    write('0001_widgets.sql', `SELECT pg_sleep(0.5);\n${CREATE_WIDGETS}`);
    write('0002_gadgets.sql', CREATE_GADGETS);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => migrate()),
    );

    expect(results.flat().sort()).toEqual([
      '0001_widgets.sql',
      '0002_gadgets.sql',
    ]);
    expect(await recorded()).toEqual(['0001_widgets.sql', '0002_gadgets.sql']);
    expect(await scalar('SELECT count(*)::int FROM gadgets')).toBe(1);
  });

  it('rolls back a failed migration and keeps the earlier ones', async () => {
    write('0001_widgets.sql', CREATE_WIDGETS);
    write('0002_broken.sql', `${CREATE_GADGETS}\nSELECT 1 / 0;`);

    await expect(migrate()).rejects.toThrow(
      'Migration "0002_broken.sql" failed: division by zero (SQLSTATE 22012)',
    );

    expect(await tableExists('widgets')).toBe(true);
    expect(await tableExists('gadgets')).toBe(false);
    expect(await recorded()).toEqual(['0001_widgets.sql']);

    // Corregida, la siguiente ejecución sigue desde ahí.
    write('0002_broken.sql', CREATE_GADGETS);
    await expect(migrate()).resolves.toEqual(['0002_broken.sql']);
  });

  it('rejects a migration changed after it was applied', async () => {
    write('0001_widgets.sql', CREATE_WIDGETS);
    await migrate();
    write('0001_widgets.sql', `${CREATE_WIDGETS}\n-- edited`);
    write('0002_gadgets.sql', CREATE_GADGETS);

    await expect(migrate()).rejects.toThrow('was modified');
    expect(await tableExists('gadgets')).toBe(false);
  });

  it('detects a migration that ends the transaction', async () => {
    write('0001_widgets.sql', `${CREATE_WIDGETS}\nCOMMIT;`);

    await expect(migrate()).rejects.toThrow('it ends the transaction');
    expect(await recorded()).toBeNull();
  });

  describe('row-level security check before COMMIT', () => {
    const TENANT_TABLE =
      'CREATE TABLE things (id int PRIMARY KEY, business_id uuid NOT NULL);';
    const ENABLE = 'ALTER TABLE things ENABLE ROW LEVEL SECURITY;';
    const FORCE = 'ALTER TABLE things FORCE ROW LEVEL SECURITY;';
    const POLICY = `CREATE POLICY tenant_isolation ON things TO erp_app
      USING (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
      WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);`;

    it.each([
      [
        'without ENABLE',
        'things',
        [TENANT_TABLE, FORCE, POLICY],
        'not enabled',
      ],
      ['without FORCE', 'things', [TENANT_TABLE, ENABLE, POLICY], 'not forced'],
      [
        'without a policy',
        'things',
        [TENANT_TABLE, ENABLE, FORCE],
        'without a policy',
      ],
      [
        'without anything (businesses)',
        'businesses',
        ['CREATE TABLE businesses (id uuid PRIMARY KEY);'],
        'not enabled, not forced, without a policy',
      ],
    ])(
      'rolls back a migration that leaves a table %s',
      async (_case, table, sql, problem) => {
        write('0001_things.sql', sql.join('\n'));

        await expect(migrate()).rejects.toThrow(
          `Migration "0001_things.sql" failed: it leaves tables without row-level security: public.${table}: row-level security is ${problem}`,
        );
        expect(await tableExists(table)).toBe(false);
        expect(await recorded()).toBeNull();
      },
    );

    it('rolls back a later migration that removes FORCE', async () => {
      write(
        '0001_things.sql',
        [TENANT_TABLE, ENABLE, FORCE, POLICY].join('\n'),
      );
      write(
        '0002_unforce.sql',
        'ALTER TABLE things NO FORCE ROW LEVEL SECURITY;',
      );

      await expect(migrate()).rejects.toThrow(
        'Migration "0002_unforce.sql" failed: it leaves tables without row-level security: public.things: row-level security is not forced',
      );
      expect(await recorded()).toEqual(['0001_things.sql']);
      expect(
        await scalar(
          "SELECT relforcerowsecurity FROM pg_class WHERE oid = 'things'::regclass",
        ),
      ).toBe(true);
    });

    it('accepts a backfill that lifts FORCE and restores it', async () => {
      write(
        '0001_things.sql',
        [TENANT_TABLE, ENABLE, FORCE, POLICY].join('\n'),
      );
      write(
        '0002_backfill.sql',
        [
          'ALTER TABLE things NO FORCE ROW LEVEL SECURITY;',
          "INSERT INTO things VALUES (1, '0193f1a2-0000-7000-8000-00000000000a');",
          FORCE,
        ].join('\n'),
      );

      await expect(migrate()).resolves.toEqual([
        '0001_things.sql',
        '0002_backfill.sql',
      ]);
      expect(await scalar('SELECT count(*)::int FROM things')).toBe(1);
    });
  });

  it('does not wait forever for another runner', async () => {
    await postgres.as('erp_owner', async (other) => {
      await other.query(
        "SELECT pg_advisory_lock(hashtext('erp-tiendas:migrations'))",
      );
      await expect(migrate({ runnerWaitMs: 500 })).rejects.toThrow(
        'lock timeout',
      );
    });
    // Al cerrarse esa conexión el bloqueo se libera solo.
    await expect(migrate({ runnerWaitMs: 5_000 })).resolves.toEqual([]);
  });

  it('does not wait forever for a table lock', async () => {
    // Sin permisos por defecto: la migración concede lo que erp_app usa.
    write(
      '0001_widgets.sql',
      `${CREATE_WIDGETS}\nGRANT SELECT ON widgets TO erp_app;`,
    );
    await migrate();
    write('0002_alter.sql', 'ALTER TABLE widgets ADD COLUMN name text;');

    await postgres.as('erp_app', async (app) => {
      await app.query('BEGIN');
      await app.query('SELECT * FROM widgets');
      await expect(migrate({ tableLockWaitMs: 500 })).rejects.toThrow(
        'SQLSTATE 55P03',
      );
      await app.query('ROLLBACK');
    });
    await expect(migrate()).resolves.toEqual(['0002_alter.sql']);
  });

  it.each(['postgres', 'erp_app', 'erp_platform'] as const)(
    'refuses to run as %s and creates nothing',
    async (role) => {
      write('0001_widgets.sql', CREATE_WIDGETS);

      await expect(
        migrate({ connectionString: postgres.url(role) }),
      ).rejects.toThrow(`must run as erp_owner, not as ${role}`);
      expect(await scalar("SELECT to_regnamespace('erp_migrations')")).toBe(
        null,
      );
      expect(await tableExists('widgets')).toBe(false);
    },
  );
});

describe.each(['erp_app', 'erp_platform'] as const)(
  '%s and the migration table',
  (role) => {
    beforeEach(async () => {
      write('0001_widgets.sql', CREATE_WIDGETS);
      await migrate();
    });

    it.each([
      ['read', `SELECT * FROM ${TABLE}`],
      ['insert', `INSERT INTO ${TABLE} (name, checksum) VALUES ('x', 'x')`],
      ['update', `UPDATE ${TABLE} SET checksum = 'x'`],
      ['delete', `DELETE FROM ${TABLE}`],
      ['truncate', `TRUNCATE ${TABLE}`],
      ['alter', `ALTER TABLE ${TABLE} ADD COLUMN x int`],
      ['drop', `DROP TABLE ${TABLE}`],
      ['create beside it', 'CREATE TABLE erp_migrations.x (id int)'],
    ])('cannot %s', async (_action, sql) => {
      await expect(
        postgres.as(role, (client) => client.query(sql)),
      ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });

      expect(await recorded()).toEqual(['0001_widgets.sql']);
    });

    it('has no privilege on the table or its schema', async () => {
      expect(
        await scalar(
          `SELECT has_schema_privilege('${role}', 'erp_migrations', 'USAGE, CREATE')`,
        ),
      ).toBe(false);
      expect(
        await scalar(
          `SELECT has_table_privilege('${role}', '${TABLE}', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')`,
        ),
      ).toBe(false);
    });
  },
);

describe('migrations of the repository', () => {
  /** Privilegios por defecto para PUBLIC o los roles de las apps. */
  const defaultGrants = () =>
    scalar(`
      SELECT coalesce(array_agg(format('%s %s %s', d.defaclobjtype, a.privilege_type,
                                       pg_get_userbyid(a.grantee)) ORDER BY 1), '{}')
      FROM pg_default_acl d, aclexplode(d.defaclacl) a
      WHERE a.grantee = 0 OR pg_get_userbyid(a.grantee) IN ('erp_app', 'erp_platform')`);

  /**
   * Lo que reciben los roles de las apps cuando `erp_owner` crea una tabla (con
   * su secuencia) y una función.
   */
  const privilegesOnNewObjects = async () => {
    await postgres.as('erp_owner', (client) =>
      client.query(`
        CREATE TABLE widgets (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
        CREATE FUNCTION public.widgets_probe() RETURNS int LANGUAGE sql AS 'SELECT 1';`),
    );
    try {
      return await scalar(`
        SELECT ARRAY[
          has_any_column_privilege('erp_app', 'widgets', 'SELECT, INSERT, UPDATE'),
          has_table_privilege('erp_app', 'widgets', 'DELETE'),
          has_sequence_privilege('erp_app', pg_get_serial_sequence('widgets', 'id'), 'USAGE, SELECT, UPDATE'),
          has_function_privilege('erp_app', 'public.widgets_probe()', 'EXECUTE'),
          has_function_privilege('erp_platform', 'public.widgets_probe()', 'EXECUTE')]`);
    } finally {
      await postgres.as('erp_owner', (client) =>
        client.query('DROP FUNCTION public.widgets_probe()'),
      );
    }
  };
  const CLOSED = [false, false, false, false, false];

  const migrateRepository = () =>
    runMigrations({
      connectionString: postgres.url('erp_owner'),
      logger: captureLogger().logger,
    });

  it('leave new objects closed on a new database', async () => {
    await expect(migrateRepository()).resolves.toContain(
      '0001_restrict_default_privileges.sql',
    );

    expect(await defaultGrants()).toEqual([]);
    expect(await privilegesOnNewObjects()).toEqual(CLOSED);
  });

  it('close a database created by the phase 0 first-boot script', async () => {
    // Lo que el 01-roles.sh de la fase 0 dejaba en pg_default_acl.
    await postgres.as('erp_owner', (client) =>
      client.query(`
        ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO erp_app;
        ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
          GRANT USAGE, SELECT ON SEQUENCES TO erp_app;
        ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public
          GRANT EXECUTE ON FUNCTIONS TO erp_app;`),
    );
    expect(await defaultGrants()).toHaveLength(7);

    await expect(migrateRepository()).resolves.toContain(
      '0001_restrict_default_privileges.sql',
    );

    expect(await defaultGrants()).toEqual([]);
    expect(await privilegesOnNewObjects()).toEqual(CLOSED);
    // Las tablas posteriores a 0001 tampoco heredan los permisos antiguos.
    expect(
      await scalar(`SELECT ARRAY[
        has_table_privilege('erp_app', 'users', 'DELETE'),
        has_table_privilege('erp_app', 'stores', 'DELETE'),
        has_any_column_privilege('erp_platform', 'stores', 'SELECT')]`),
    ).toEqual([false, false, false]);
  });
});

describe('migration step (dist/infra/database/migrate.js)', () => {
  const run = async (url: string) => {
    const child = runNode('dist/infra/database/migrate.js', {
      DATABASE_URL_MIGRATIONS: url,
    });
    return { code: await child.exited, output: child.output() };
  };

  it('migrates with the files of the repository, twice', async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await run(postgres.url('erp_owner'));

      expect(result.output).toContain('Database is up to date');
      expect(result.code).toBe(0);
      expect(result.output).not.toContain(PASSWORDS.erp_owner);
    }
  });

  it('exits 1 without printing the password', async () => {
    const result = await run(postgres.url('erp_owner', 'bad-pw-31'));

    expect(result.code).toBe(1);
    expect(result.output).toContain('password authentication failed');
    expect(result.output).not.toContain('bad-pw-31');
  });
});
