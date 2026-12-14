import { describe, expect, it, beforeAll, afterAll, afterEach } from 'bun:test';
/**
 * Las cuatro pruebas de aislamiento de `CLAUDE.md`, como `erp_app` contra
 * PostgreSQL real, con los roles de `infra/postgres/init` y las migraciones del
 * repositorio:
 *
 * 1. Toda tabla con `business_id` (y `businesses`) tiene RLS activada, forzada y
 *    con política.
 * 2. Sin contexto, 0 filas.
 * 3. En el contexto del negocio A no se leen, cambian ni insertan filas de B.
 * 4. `erp_app` no tiene `BYPASSRLS` ni es dueño de nada.
 *
 * La prueba 1 recorre las tablas reales de las migraciones. Las pruebas 2 y 3
 * usan `rls_probe`, creada aquí con la política de siempre, para probar el
 * mecanismo sin depender de ningún modelo; las tablas reales se prueban en
 * `access-tables.int-spec.ts`.
 */
import { Pool } from 'pg';
import { captureLogger } from '../../../test/support/capture-logger';
import {
  startPostgres,
  type TestPostgres,
} from '../../../test/support/containers';
import { runMigrations } from './migrator';
import { findTablesWithoutRls } from './rls-guard';
import { PlatformDb, TenantDb } from './tenant-db';

const A = '0193f1a2-0000-7000-8000-00000000000a';
const B = '0193f1a2-0000-7000-8000-00000000000b';
const INSUFFICIENT_PRIVILEGE = '42501';

let postgres: TestPostgres;
/** Una sola conexión: así la prueba ve qué deja una transacción en la siguiente. */
let appPool: Pool;
let platformPool: Pool;
let tenantDb: TenantDb;

const PROBE = `
  CREATE TABLE rls_probe (
    id          int PRIMARY KEY,
    business_id uuid NOT NULL,
    label       text NOT NULL
  );
  ALTER TABLE rls_probe ENABLE ROW LEVEL SECURITY;
  ALTER TABLE rls_probe FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON rls_probe TO erp_app
    USING      (business_id = nullif(current_setting('app.business_id', true), '')::uuid)
    WITH CHECK (business_id = nullif(current_setting('app.business_id', true), '')::uuid);
  GRANT SELECT, INSERT, UPDATE, DELETE ON rls_probe TO erp_app;
`;

beforeAll(async () => {
  postgres = await startPostgres();
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  await postgres.as('erp_owner', (client) => client.query(PROBE));

  appPool = new Pool({ connectionString: postgres.url('erp_app'), max: 1 });
  platformPool = new Pool({
    connectionString: postgres.url('erp_platform'),
    max: 1,
  });
  tenantDb = new TenantDb(appPool);

  // Los datos entran por la propia política (WITH CHECK).
  await tenantDb.run(A, (tx) =>
    tx.query("INSERT INTO rls_probe VALUES (1, $1, 'a1'), (2, $1, 'a2')", [A]),
  );
  await tenantDb.run(B, (tx) =>
    tx.query("INSERT INTO rls_probe VALUES (3, $1, 'b1')", [B]),
  );
});

afterAll(async () => {
  await Promise.all([appPool?.end(), platformPool?.end()]);
  await postgres?.container.stop();
});

/** Filas de `rls_probe` que ve el negocio indicado, ordenadas. */
const rowsOf = (businessId: string) =>
  tenantDb.run(businessId, async (tx) => {
    const { rows } = await tx.query<{ id: number; label: string }>(
      'SELECT id, label FROM rls_probe ORDER BY id',
    );
    return rows;
  });

describe('1. tenancy guard (as erp_app)', () => {
  const asApp = () =>
    postgres.as('erp_app', (client) => findTablesWithoutRls(client));

  it('finds no tenant table without row-level security', async () => {
    await expect(asApp()).resolves.toEqual([]);
  });

  describe('fails when a table is left open', () => {
    const cases = [
      [
        'without ENABLE',
        'CREATE TABLE t_open (business_id uuid)',
        'public.t_open: row-level security is not enabled, not forced, without a policy',
      ],
      [
        'without FORCE',
        `CREATE TABLE t_open (business_id uuid);
         ALTER TABLE t_open ENABLE ROW LEVEL SECURITY;
         CREATE POLICY p ON t_open TO erp_app USING (true)`,
        'public.t_open: row-level security is not forced',
      ],
      [
        'without a policy',
        `CREATE TABLE t_open (business_id uuid);
         ALTER TABLE t_open ENABLE ROW LEVEL SECURITY;
         ALTER TABLE t_open FORCE ROW LEVEL SECURITY`,
        'public.t_open: row-level security is without a policy',
      ],
      [
        'in another schema, partitioned',
        `CREATE SCHEMA other;
         CREATE TABLE other.t_open (business_id uuid) PARTITION BY HASH (business_id)`,
        'other.t_open: row-level security is not enabled, not forced, without a policy',
      ],
      [
        'businesses, which has no business_id',
        'ALTER TABLE businesses NO FORCE ROW LEVEL SECURITY',
        'public.businesses: row-level security is not forced',
      ],
    ] as const;

    afterEach(async () => {
      await postgres.as('erp_owner', (client) =>
        client.query(
          `ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
           DROP TABLE IF EXISTS t_open;
           DROP SCHEMA IF EXISTS other CASCADE`,
        ),
      );
    });

    it.each(cases)('%s', async (_case, ddl, problem) => {
      await postgres.as('erp_owner', (client) => client.query(ddl));

      await expect(asApp()).resolves.toEqual([problem]);
    });
  });
});

describe('2. without context', () => {
  it('sees zero rows in a transaction without context', async () => {
    await expect(
      tenantDb.runGlobal(async (tx) => {
        const { rows } = await tx.query('SELECT * FROM rls_probe');
        return rows;
      }),
    ).resolves.toEqual([]);
  });

  it('sees zero rows outside any transaction', async () => {
    const { rows } = await appPool.query('SELECT * FROM rls_probe');
    expect(rows).toEqual([]);
  });

  it('does not inherit the business of the previous transaction', async () => {
    await expect(rowsOf(A)).resolves.toHaveLength(2);

    // Misma conexión (pool de 1): la variable vuelve como '' y no como A.
    const { rows } = await appPool.query<{ setting: string | null; n: number }>(
      "SELECT current_setting('app.business_id', true) AS setting, count(*)::int AS n FROM rls_probe",
    );
    expect(rows).toEqual([{ setting: '', n: 0 }]);
  });

  it('sees zero rows with only a user context', async () => {
    await expect(
      tenantDb.runAsUser(A, async (tx) => {
        const { rows } = await tx.query('SELECT * FROM rls_probe');
        return rows;
      }),
    ).resolves.toEqual([]);
  });

  it('cannot insert without context', async () => {
    await expect(
      tenantDb.runGlobal((tx) =>
        tx.query("INSERT INTO rls_probe VALUES (9, $1, 'x')", [A]),
      ),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});

describe("3. in business A's context", () => {
  it('reads only its own rows', async () => {
    await expect(rowsOf(A)).resolves.toEqual([
      { id: 1, label: 'a1' },
      { id: 2, label: 'a2' },
    ]);
    await expect(rowsOf(B)).resolves.toEqual([{ id: 3, label: 'b1' }]);
  });

  it("cannot read B's rows even by asking for them", async () => {
    const rows = await tenantDb.run(A, async (tx) => {
      const result = await tx.query(
        'SELECT * FROM rls_probe WHERE business_id = $1 OR id = 3',
        [B],
      );
      return result.rows;
    });
    expect(rows).toEqual([]);
  });

  it("cannot change or delete B's rows", async () => {
    const counts = await tenantDb.run(A, async (tx) => [
      (await tx.query("UPDATE rls_probe SET label = 'stolen' WHERE id = 3"))
        .rowCount,
      (await tx.query('DELETE FROM rls_probe WHERE business_id = $1', [B]))
        .rowCount,
    ]);

    expect(counts).toEqual([0, 0]);
    await expect(rowsOf(B)).resolves.toEqual([{ id: 3, label: 'b1' }]);
  });

  it('cannot insert a row for B', async () => {
    await expect(
      tenantDb.run(A, (tx) =>
        tx.query("INSERT INTO rls_probe VALUES (4, $1, 'x')", [B]),
      ),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(rowsOf(B)).resolves.toHaveLength(1);
  });

  it('cannot move its own row to B', async () => {
    await expect(
      tenantDb.run(A, (tx) =>
        tx.query('UPDATE rls_probe SET business_id = $1 WHERE id = 1', [B]),
      ),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    await expect(rowsOf(A)).resolves.toHaveLength(2);
    await expect(rowsOf(B)).resolves.toHaveLength(1);
  });
});

describe('4. erp_app', () => {
  it('has no BYPASSRLS, is not a superuser and owns nothing', async () => {
    const facts = await tenantDb.runGlobal(async (tx) => {
      const { rows } = await tx.query(`
        SELECT r.rolbypassrls AS bypass, r.rolsuper AS super,
          (SELECT count(*)::int FROM pg_class c WHERE c.relowner = r.oid) AS relations,
          (SELECT count(*)::int FROM pg_namespace n WHERE n.nspowner = r.oid) AS schemas,
          (SELECT count(*)::int FROM pg_proc p WHERE p.proowner = r.oid) AS functions
        FROM pg_roles r WHERE r.rolname = current_user`);
      return rows;
    });
    expect(facts).toEqual([
      { bypass: false, super: false, relations: 0, schemas: 0, functions: 0 },
    ]);
  });

  it.each([
    [
      'turn row-level security off',
      'SET LOCAL row_security = off; SELECT * FROM rls_probe',
    ],
    ['remove FORCE', 'ALTER TABLE rls_probe NO FORCE ROW LEVEL SECURITY'],
    [
      'disable row-level security',
      'ALTER TABLE rls_probe DISABLE ROW LEVEL SECURITY',
    ],
    ['drop the policy', 'DROP POLICY tenant_isolation ON rls_probe'],
    ['truncate', 'TRUNCATE rls_probe'],
  ])('cannot %s', async (_action, sql) => {
    await expect(tenantDb.run(A, (tx) => tx.query(sql))).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
    await expect(rowsOf(B)).resolves.toHaveLength(1);
  });
});

describe('erp_platform and a new tenant table', () => {
  it('has no privilege on it unless a migration grants one', async () => {
    await expect(
      new PlatformDb(platformPool).run((tx) =>
        tx.query('SELECT * FROM rls_probe'),
      ),
    ).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
  });
});
