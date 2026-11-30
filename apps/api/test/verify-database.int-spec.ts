/**
 * `infra/scripts/sql/verify-database.sql` (humo y restauración) contra una base
 * creada como en producción: `infra/postgres/init` y las migraciones del
 * repositorio. Mientras no existan las tablas de la fase 1 (T1.3, T1.4), se
 * crean aquí versiones mínimas con los permisos y políticas del diseño.
 *
 * Cada caso rompe una regla dentro de una transacción que se deshace, así que
 * los casos no se afectan entre sí.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runMigrations } from '../src/infra/database/migrator';
import { captureLogger } from './support/capture-logger';
import { startPostgres, type TestPostgres } from './support/containers';

const VERIFY_SQL = readFileSync(
  path.resolve(__dirname, '../../../infra/scripts/sql/verify-database.sql'),
  'utf8',
);

const CTX = "nullif(current_setting('app.business_id', true), '')::uuid";

/** Tablas de la fase 1 reducidas a lo que miran las comprobaciones. */
const PHASE_1_TABLES = `
  CREATE TABLE users (
    id uuid PRIMARY KEY, email text NOT NULL,
    is_platform_admin boolean NOT NULL DEFAULT false,
    active boolean NOT NULL DEFAULT true);
  GRANT SELECT, INSERT (id, email), UPDATE (email) ON users TO erp_app;
  GRANT SELECT, INSERT (id, email, is_platform_admin), UPDATE (is_platform_admin, active)
    ON users TO erp_platform;

  CREATE TABLE businesses (
    id uuid PRIMARY KEY, name text NOT NULL,
    status text NOT NULL DEFAULT 'active');
  ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
  ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON businesses TO erp_app USING (id = ${CTX});
  CREATE POLICY platform_all ON businesses TO erp_platform USING (true) WITH CHECK (true);
  GRANT SELECT, UPDATE (name) ON businesses TO erp_app;
  GRANT SELECT, INSERT (id, name), UPDATE (status) ON businesses TO erp_platform;

  CREATE TABLE stores (id uuid PRIMARY KEY, business_id uuid NOT NULL);
  ALTER TABLE stores ENABLE ROW LEVEL SECURITY;
  ALTER TABLE stores FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON stores TO erp_app
    USING (business_id = ${CTX}) WITH CHECK (business_id = ${CTX});
  GRANT SELECT, INSERT, UPDATE ON stores TO erp_app;

  CREATE TABLE audit_log (id uuid PRIMARY KEY, business_id uuid);
  ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
  ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_read ON audit_log FOR SELECT TO erp_app USING (business_id = ${CTX});
  CREATE POLICY tenant_insert ON audit_log FOR INSERT TO erp_app WITH CHECK (business_id = ${CTX});
  CREATE POLICY platform_insert ON audit_log FOR INSERT TO erp_platform WITH CHECK (true);
  GRANT SELECT, INSERT ON audit_log TO erp_app;
  GRANT INSERT ON audit_log TO erp_platform;
  CREATE FUNCTION audit_log_reject_change() RETURNS trigger LANGUAGE plpgsql
    SET search_path = pg_catalog, pg_temp
    AS $$BEGIN RAISE EXCEPTION 'audit_log is append-only'; END$$;
  CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_reject_change();
  CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION audit_log_reject_change();
`;

let postgres: TestPostgres;

beforeAll(async () => {
  postgres = await startPostgres();
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  await postgres.as('erp_owner', (client) => client.query(PHASE_1_TABLES));
});

afterAll(async () => {
  await postgres?.container.stop();
});

/**
 * Ejecuta `setup` como `erp_owner` (o como superusuario si empieza con
 * `RESET ROLE`), corre la verificación como superusuario y deshace todo.
 *
 * @returns Las líneas de problemas; falla si la última no es `checked`.
 */
async function problemsAfter(setup = ''): Promise<string[]> {
  return postgres.as('postgres', async (client) => {
    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL ROLE erp_owner');
      if (setup) await client.query(setup);
      await client.query('RESET ROLE');
      const { rows } = await client.query<{ line: string }>(VERIFY_SQL);
      const lines = rows.map((row) => row.line);
      expect(lines.at(-1)).toBe('checked');
      return lines.slice(0, -1);
    } finally {
      await client.query('ROLLBACK');
    }
  });
}

it('reports nothing on a database that follows the rules', async () => {
  await expect(problemsAfter()).resolves.toEqual([]);
});

describe.each([
  // 1. Sin TRUNCATE, REFERENCES, TRIGGER ni MAINTAIN para las apps.
  [
    'TRUNCATE for erp_app',
    'GRANT TRUNCATE ON stores TO erp_app',
    ['role erp_app has TRUNCATE on public.stores'],
  ],
  [
    'REFERENCES on one column for erp_platform',
    'GRANT REFERENCES (id) ON stores TO erp_platform',
    ['role erp_platform has REFERENCES on public.stores'],
  ],
  [
    'TRIGGER and MAINTAIN for erp_app',
    'GRANT TRIGGER, MAINTAIN ON users TO erp_app',
    ['role erp_app has TRIGGER, MAINTAIN on public.users'],
  ],
  // 2. Esquemas.
  [
    'USAGE on erp_migrations',
    'GRANT USAGE ON SCHEMA erp_migrations TO erp_app',
    ['role erp_app has USAGE on the schema erp_migrations'],
  ],
  [
    'CREATE on public',
    'GRANT CREATE ON SCHEMA public TO erp_platform',
    ['role erp_platform has CREATE on the schema public'],
  ],
  // 3. audit_log de solo inserción.
  [
    'UPDATE on one audit_log column',
    'GRANT UPDATE (business_id) ON audit_log TO erp_app',
    ['role erp_app can UPDATE public.audit_log'],
  ],
  [
    'DELETE on audit_log',
    'GRANT DELETE ON audit_log TO erp_app',
    ['role erp_app can DELETE public.audit_log'],
  ],
  [
    'audit_log without its TRUNCATE trigger',
    'DROP TRIGGER audit_log_no_truncate ON audit_log',
    ['public.audit_log has no enabled BEFORE TRUNCATE trigger'],
  ],
  [
    'audit_log with its row trigger disabled',
    'ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_change',
    [
      'public.audit_log has no enabled BEFORE DELETE trigger',
      'public.audit_log has no enabled BEFORE UPDATE trigger',
    ],
  ],
  [
    'SELECT on audit_log for erp_platform',
    'GRANT SELECT ON audit_log TO erp_platform',
    [
      'role erp_platform has SELECT on public.audit_log, outside its allow-list',
    ],
  ],
  // 4. Políticas.
  [
    'a policy for PUBLIC',
    'CREATE POLICY open ON stores USING (true)',
    ['policy open on public.stores applies to PUBLIC'],
  ],
  [
    'a policy for erp_owner',
    'CREATE POLICY owner_peek ON stores TO erp_owner USING (true)',
    ['policy owner_peek on public.stores applies to erp_owner'],
  ],
  [
    'a policy without nullif',
    "CREATE POLICY strict ON stores TO erp_app USING (business_id = current_setting('app.business_id', true)::uuid)",
    ['policy strict on public.stores reads current_setting without nullif'],
  ],
  [
    'a policy with nullif in USING only',
    `CREATE POLICY half ON stores FOR UPDATE TO erp_app USING (business_id = ${CTX})
       WITH CHECK (business_id = current_setting('app.business_id')::uuid)`,
    ['policy half on public.stores reads current_setting without nullif'],
  ],
  // 5. businesses y tablas con business_id.
  [
    'businesses without FORCE',
    'ALTER TABLE businesses NO FORCE ROW LEVEL SECURITY',
    ['tenant table public.businesses: row-level security is not forced'],
  ],
  [
    'a tenant table without RLS',
    'CREATE TABLE member_pins (business_id uuid)',
    [
      'tenant table public.member_pins: row-level security is not enabled, not forced, without a policy',
    ],
  ],
  // 6. Funciones SECURITY DEFINER: la lista permitida está vacía (D1-B).
  [
    'a SECURITY DEFINER function',
    "CREATE FUNCTION peek() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS 'SELECT 1'",
    ['function public.peek() is SECURITY DEFINER and not in the allow-list'],
  ],
  // 7. EXECUTE.
  [
    'EXECUTE for PUBLIC',
    'GRANT EXECUTE ON FUNCTION audit_log_reject_change() TO PUBLIC',
    ['function public.audit_log_reject_change() is executable by PUBLIC'],
  ],
  [
    'EXECUTE for erp_platform',
    'GRANT EXECUTE ON FUNCTION audit_log_reject_change() TO erp_platform',
    ['function public.audit_log_reject_change() is executable by erp_platform'],
  ],
  [
    'a function created by the superuser',
    "RESET ROLE; CREATE FUNCTION made_by_superuser() RETURNS int LANGUAGE sql AS 'SELECT 1'",
    ['function public.made_by_superuser() is executable by PUBLIC'],
  ],
  // 8. Privilegios por defecto.
  [
    'default SELECT on new tables',
    'ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public GRANT SELECT ON TABLES TO erp_app',
    ['default privileges of erp_owner give erp_app SELECT on new tables'],
  ],
  [
    'default EXECUTE on new functions',
    'ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO erp_platform',
    [
      'default privileges of erp_owner give erp_platform EXECUTE on new functions',
    ],
  ],
  [
    'new functions executable by PUBLIC again',
    'ALTER DEFAULT PRIVILEGES FOR ROLE erp_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC',
    ['new functions of erp_owner are executable by PUBLIC'],
  ],
  // 9. Columnas que solo cambia la plataforma.
  [
    'erp_app inserting is_platform_admin',
    'GRANT INSERT (is_platform_admin) ON users TO erp_app',
    ['role erp_app can INSERT public.users.is_platform_admin'],
  ],
  [
    'erp_app updating is_platform_admin',
    'GRANT UPDATE ON users TO erp_app',
    [
      'role erp_app can UPDATE public.users.active',
      'role erp_app can UPDATE public.users.is_platform_admin',
    ],
  ],
  [
    'erp_app updating businesses.status',
    'GRANT UPDATE (status) ON businesses TO erp_app',
    ['role erp_app can UPDATE public.businesses.status'],
  ],
  // 10. Lista permitida de erp_platform.
  [
    'SELECT on stores for erp_platform',
    'GRANT SELECT ON stores TO erp_platform',
    ['role erp_platform has SELECT on public.stores, outside its allow-list'],
  ],
  [
    'DELETE on users for erp_platform',
    'GRANT DELETE ON users TO erp_platform',
    ['role erp_platform has DELETE on public.users, outside its allow-list'],
  ],
  [
    'INSERT on a future table for erp_platform',
    `CREATE TABLE member_pins (business_id uuid);
     ALTER TABLE member_pins ENABLE ROW LEVEL SECURITY;
     ALTER TABLE member_pins FORCE ROW LEVEL SECURITY;
     CREATE POLICY tenant_isolation ON member_pins TO erp_app USING (business_id = ${CTX});
     GRANT INSERT ON member_pins TO erp_platform`,
    [
      'role erp_platform has INSERT on public.member_pins, outside its allow-list',
    ],
  ],
] as const)('reports %s', (_case, setup, expected) => {
  it('with one line per problem', async () => {
    await expect(problemsAfter(setup)).resolves.toEqual(expected);
  });
});
