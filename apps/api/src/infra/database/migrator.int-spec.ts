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
    await client.query(
      'DROP TABLE IF EXISTS public.widgets, public.gadgets CASCADE',
    );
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
    // Los permisos por defecto de infra/postgres/init, como en producción.
    expect(
      await scalar(
        "SELECT has_table_privilege('erp_app', 'widgets', 'SELECT, INSERT, UPDATE, DELETE')",
      ),
    ).toBe(true);
    expect(
      await scalar(
        "SELECT has_table_privilege('erp_platform', 'widgets', 'SELECT')",
      ),
    ).toBe(false);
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
    write('0001_widgets.sql', CREATE_WIDGETS);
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
