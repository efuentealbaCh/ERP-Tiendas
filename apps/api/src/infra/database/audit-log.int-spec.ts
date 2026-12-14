import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * `audit_log` (migración 0011): de solo inserción, con los permisos, políticas,
 * triggers y restricciones de la sección 3.4 del diseño de la fase 1, contra
 * PostgreSQL real. Hay dos negocios con una entrada cada uno; cada intento
 * corre en una transacción que se deshace.
 */
import { Client, Pool } from 'pg';
import { captureLogger } from '../../../test/support/capture-logger';
import {
  startPostgres,
  type DatabaseRole,
  type TestPostgres,
} from '../../../test/support/containers';
import { AuditRepository } from '../../modules/audit/audit.repository';
import {
  makeAuditService,
  type AuditEntry,
} from '../../modules/audit/audit.service';
import { runDomain } from '../effect';
import { runMigrations } from './migrator';
import { PlatformDb, TenantDb } from './tenant-db';

const DENIED = '42501';
const FOREIGN_KEY = '23503';
const CHECK = '23514';
const RAISED = 'P0001';

const NO_SUCH_ID = '0193f1a2-0000-7000-8000-0000000000ff';

interface Tenant {
  id: string;
  store: string;
}

let postgres: TestPostgres;
let A: Tenant;
let B: Tenant;

/** Ejecuta `work` como `role` (en el contexto de `business`) y deshace todo. */
async function rolledBack<T>(
  role: DatabaseRole,
  business: string | null,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  return postgres.as(role, async (client) => {
    await client.query('BEGIN');
    try {
      if (business) {
        await client.query("SELECT set_config('app.business_id', $1, true)", [
          business,
        ]);
      }
      return await work(client);
    } finally {
      await client.query('ROLLBACK');
    }
  });
}

const attempt = (
  role: DatabaseRole,
  business: string | null,
  sql: string,
  params: unknown[] = [],
) => rolledBack(role, business, (client) => client.query(sql, params));

const INSERT = `INSERT INTO audit_log (business_id, store_id, actor_kind, actor_name, action, entity)
  VALUES ($1, $2, 'member', 'Dueña', 'store.created', 'store')`;

/** Alta de un negocio con un local y una entrada, como la hacen las apps. */
async function createTenant(name: string): Promise<Tenant> {
  const id = await postgres.as('erp_platform', async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
      [name],
    );
    return rows[0]!.id;
  });
  return postgres.as('erp_app', async (client) => {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.business_id', $1, true)", [id]);
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'Casa', 'casa') RETURNING id",
      [id],
    );
    const store = rows[0]!.id;
    await client.query(INSERT, [id, store]);
    await client.query('COMMIT');
    return { id, store };
  });
}

beforeAll(async () => {
  postgres = await startPostgres();
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  A = await createTenant('Negocio A');
  B = await createTenant('Negocio B');
});

afterAll(async () => {
  await postgres?.container.stop();
});

/** Todas las filas, saltándose RLS: para comprobar que nada cambió. */
const everyRow = () =>
  postgres.as('postgres', async (client) => {
    const { rows } = await client.query(
      'SELECT * FROM audit_log ORDER BY at, id',
    );
    return rows;
  });

describe('shape of audit_log (design, section 3.4)', () => {
  it('gives new entries a time-ordered id and the time', async () => {
    const { rows } = await attempt(
      'erp_app',
      A.id,
      `${INSERT} RETURNING uuid_extract_version(id) AS version, at = now() AS stamped`,
      [A.id, null],
    );

    expect(rows).toEqual([{ version: 7, stamped: true }]);
  });

  it('has the indexes of the design', async () => {
    const indexes = await postgres.as('postgres', async (client) => {
      const { rows } = await client.query<{ definition: string }>(
        `SELECT regexp_replace(indexdef, '^.* USING btree ', '') AS definition
         FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = 'audit_log'
           AND indexname <> 'audit_log_pkey'`,
      );
      return rows.map((row) => row.definition).sort();
    });

    expect(indexes).toEqual([
      '(business_id, at DESC, id DESC)',
      '(business_id, entity, entity_id, at DESC)',
      '(business_id, store_id, at DESC, id DESC) WHERE (store_id IS NOT NULL)',
    ]);
  });

  it('has exactly the policies and grants of the design', async () => {
    const found = await postgres.as('postgres', async (client) => {
      const policies = await client.query<{ line: string }>(
        `SELECT format('%s %s %s', policyname, cmd, array_to_string(roles, ',')) AS line
         FROM pg_policies WHERE schemaname = 'public' AND tablename = 'audit_log'
         ORDER BY policyname`,
      );
      const grants = await client.query<{ line: string }>(
        `SELECT format('%s %s', grantee, string_agg(privilege_type, ',' ORDER BY privilege_type)) AS line
         FROM information_schema.role_table_grants
         WHERE table_name = 'audit_log' AND grantee IN ('erp_app', 'erp_platform', 'PUBLIC')
         GROUP BY grantee ORDER BY grantee`,
      );
      return [...policies.rows, ...grants.rows].map((row) => row.line);
    });

    expect(found).toEqual([
      'platform_insert INSERT erp_platform',
      'tenant_insert INSERT erp_app',
      'tenant_read SELECT erp_app',
      'erp_app INSERT,SELECT',
      'erp_platform INSERT',
    ]);
  });

  it('lets nobody but the owner execute the trigger function', async () => {
    const executable = await postgres.as('postgres', async (client) => {
      const { rows } = await client.query<{
        app: boolean;
        platform: boolean;
        config: string[];
        definer: boolean;
      }>(
        `SELECT has_function_privilege('erp_app', oid, 'EXECUTE') AS app,
                has_function_privilege('erp_platform', oid, 'EXECUTE') AS platform,
                proconfig AS config, prosecdef AS definer
         FROM pg_proc WHERE proname = 'audit_log_reject_change'`,
      );
      return rows;
    });

    expect(executable).toEqual([
      {
        app: false,
        platform: false,
        config: ['search_path=pg_catalog, pg_temp'],
        definer: false,
      },
    ]);
  });
});

describe('isolation', () => {
  const READ = 'SELECT business_id FROM audit_log';

  it('shows erp_app only the entries of its business', async () => {
    const { rows } = await attempt('erp_app', A.id, READ);

    expect(rows).toEqual([{ business_id: A.id }]);
  });

  it('shows no entry without a business context', async () => {
    const { rows } = await attempt('erp_app', null, READ);

    expect(rows).toEqual([]);
  });

  it.each([
    ["another business's entry", () => B.id],
    ['an entry without business', () => null],
  ])('stops erp_app from inserting %s', async (_case, business) => {
    await expect(
      attempt('erp_app', A.id, INSERT, [business(), null]),
    ).rejects.toMatchObject({
      code: DENIED,
      message: expect.stringContaining('row-level security policy'),
    });
  });

  const PLATFORM_INSERT = INSERT.replace("'member'", "'platform'");

  it.each([
    ['of any business', () => A.id],
    ['without business', () => null],
  ])('lets erp_platform insert an entry %s', async (_case, business) => {
    await expect(
      attempt('erp_platform', null, PLATFORM_INSERT, [business(), null]),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it('stops erp_platform from signing as a member of a business', async () => {
    await expect(
      attempt('erp_platform', null, INSERT, [A.id, null]),
    ).rejects.toMatchObject({
      code: DENIED,
      message: expect.stringContaining('row-level security policy'),
    });
  });

  // Por eso `AuditService.record` no usa RETURNING.
  it.each([
    ['read the log', 'SELECT 1 FROM audit_log'],
    [
      'insert with RETURNING',
      `INSERT INTO audit_log (actor_kind, actor_name, action, entity)
       VALUES ('platform', 'Plataforma', 'platform.admin_granted', 'user') RETURNING id`,
    ],
  ])('does not let erp_platform %s', async (_case, sql) => {
    await expect(attempt('erp_platform', null, sql)).rejects.toMatchObject({
      code: DENIED,
    });
  });
});

describe('insert-only', () => {
  const CHANGES = [
    ['UPDATE', "UPDATE audit_log SET actor_name = 'Otra'"],
    ['DELETE', 'DELETE FROM audit_log'],
    ['TRUNCATE', 'TRUNCATE audit_log'],
  ] as const;

  it.each(
    (['erp_app', 'erp_platform'] as const).flatMap((role) =>
      CHANGES.map(([verb, sql]) => [role, verb, sql] as const),
    ),
  )('%s has no permission to %s', async (role, _verb, sql) => {
    await expect(attempt(role, A.id, sql)).rejects.toMatchObject({
      code: DENIED,
      message: expect.stringContaining('permission denied'),
    });
  });

  it.each([
    [
      'an upsert',
      `INSERT INTO audit_log (id, business_id, actor_kind, actor_name, action, entity)
       SELECT id, business_id, actor_kind, 'Otra', action, entity FROM audit_log
       ON CONFLICT (id) DO UPDATE SET actor_name = excluded.actor_name`,
    ],
    ['a row lock', 'SELECT 1 FROM audit_log FOR UPDATE'],
  ])('does not let erp_app change entries through %s', async (_case, sql) => {
    await expect(attempt('erp_app', A.id, sql)).rejects.toMatchObject({
      code: DENIED,
    });
  });

  it.each(CHANGES)(
    'rejects %s from the superuser, who skips row-level security',
    async (verb, sql) => {
      await expect(attempt('postgres', null, sql)).rejects.toMatchObject({
        code: RAISED,
        message: `audit_log is append-only: ${verb} is not allowed`,
      });
    },
  );

  it.each(CHANGES)(
    'rejects %s from the owner even without FORCE',
    async (verb, sql) => {
      await expect(
        rolledBack('erp_owner', null, async (client) => {
          await client.query(
            'ALTER TABLE audit_log NO FORCE ROW LEVEL SECURITY',
          );
          return client.query(sql);
        }),
      ).rejects.toMatchObject({
        code: RAISED,
        message: `audit_log is append-only: ${verb} is not allowed`,
      });
    },
  );

  it('rejects TRUNCATE from the owner with FORCE', async () => {
    await expect(
      attempt('erp_owner', null, 'TRUNCATE audit_log'),
    ).rejects.toMatchObject({ code: RAISED });
  });

  it('keeps every entry after each committed attempt', async () => {
    const before = await everyRow();

    for (const role of ['erp_app', 'erp_platform', 'erp_owner', 'postgres']) {
      for (const [, sql] of CHANGES) {
        // Sin transacción explícita: si algo funcionara, quedaría guardado. Con
        // FORCE, el dueño no ve filas y su UPDATE o DELETE no toca ninguna.
        await postgres
          .as(role as DatabaseRole, (client) => client.query(sql))
          .catch(() => undefined);
      }
    }

    expect(before).toHaveLength(2);
    await expect(everyRow()).resolves.toEqual(before);
  });
});

describe('constraints', () => {
  const COLUMNS = {
    business_id: null as string | null,
    store_id: null as string | null,
    actor_kind: 'platform',
    actor_name: 'Plataforma',
    authorized_by_user_id: null as string | null,
    authorized_by_name: null as string | null,
    action: 'business.created',
    entity: 'business',
    reason: null as string | null,
    request_id: null as string | null,
  };

  function insert(values: Partial<typeof COLUMNS>) {
    const row = { ...COLUMNS, business_id: A.id, ...values };
    const names = Object.keys(row);
    // Como superusuario: así responde la restricción y no una política.
    return attempt(
      'postgres',
      null,
      `INSERT INTO audit_log (${names.join(', ')})
       VALUES (${names.map((_name, index) => `$${index + 1}`).join(', ')})`,
      Object.values(row),
    );
  }

  it('accepts the longest reason and request id', async () => {
    await expect(
      insert({ reason: 'a'.repeat(500), request_id: 'r'.repeat(64) }),
    ).resolves.toMatchObject({ rowCount: 1 });
  });

  it.each([
    ['an unknown actor kind', { actor_kind: 'robot' }, 'actor_kind'],
    ['an action without a verb', { action: 'business' }, 'action'],
    ['an action in upper case', { action: 'Business.created' }, 'action'],
    [
      'an authorizer without a name',
      { authorized_by_user_id: NO_SUCH_ID },
      'authorized_by',
    ],
    [
      'an authorizer without an id',
      { authorized_by_name: 'Dueña' },
      'authorized_by',
    ],
    ['a reason over 500 characters', { reason: 'a'.repeat(501) }, 'reason'],
    [
      'a request id over 64 characters',
      { request_id: 'r'.repeat(65) },
      'request_id',
    ],
  ])('rejects %s', async (_case, values, name) => {
    await expect(insert(values)).rejects.toMatchObject({
      code: CHECK,
      constraint: `audit_log_${name}_check`,
    });
  });

  it('rejects a store without a business', async () => {
    await expect(
      insert({ business_id: null, store_id: A.store }),
    ).rejects.toMatchObject({
      code: CHECK,
      constraint: 'audit_log_store_needs_business_check',
    });
  });

  it('rejects a store of another business', async () => {
    await expect(insert({ store_id: B.store })).rejects.toMatchObject({
      code: FOREIGN_KEY,
      constraint: 'audit_log_store_fkey',
    });
  });

  it('rejects a business that does not exist', async () => {
    await expect(insert({ business_id: NO_SUCH_ID })).rejects.toMatchObject({
      code: FOREIGN_KEY,
      constraint: 'audit_log_business_id_fkey',
    });
  });

  it('keeps an actor that is not an account, so history never blocks', async () => {
    await expect(
      attempt(
        'erp_platform',
        null,
        `INSERT INTO audit_log (actor_kind, actor_user_id, actor_name, action, entity)
         VALUES ('platform', $1, 'Plataforma', 'platform.admin_granted', 'user')`,
        [NO_SUCH_ID],
      ),
    ).resolves.toMatchObject({ rowCount: 1 });
  });
});

describe('AuditService.record on the real table', () => {
  const audit = makeAuditService(new AuditRepository());
  const service = {
    record: (...args: Parameters<typeof audit.record>) =>
      runDomain(audit.record(...args)),
  };
  let appPool: Pool;
  let platformPool: Pool;
  let tenantDb: TenantDb;

  beforeAll(() => {
    appPool = new Pool({ connectionString: postgres.url('erp_app'), max: 2 });
    platformPool = new Pool({
      connectionString: postgres.url('erp_platform'),
      max: 1,
    });
    tenantDb = new TenantDb(appPool);
  });

  afterAll(async () => {
    await appPool?.end();
    await platformPool?.end();
  });

  const entry = (action: AuditEntry['action']): AuditEntry => ({
    businessId: A.id,
    storeId: A.store,
    actor: { kind: 'member', userId: NO_SUCH_ID, name: 'Dueña' },
    action,
    entity: 'store',
    entityId: A.store,
    before: { name: 'Casa', address: null },
    after: { name: 'Centro', address: null, nameKey: 'centro' },
    reason: 'Cambio de nombre',
    requestId: 'req-1',
  });

  const saved = async (action: string) =>
    (await everyRow()).filter((row) => row.action === action);

  it('saves the allowed fields that changed, with the change', async () => {
    await tenantDb.run(A.id, (tx) =>
      service.record(tx, entry('store.updated')),
    );

    await expect(saved('store.updated')).resolves.toEqual([
      expect.objectContaining({
        business_id: A.id,
        store_id: A.store,
        actor_kind: 'member',
        actor_user_id: NO_SUCH_ID,
        actor_name: 'Dueña',
        authorized_by_user_id: null,
        authorized_by_name: null,
        entity: 'store',
        entity_id: A.store,
        before: { name: 'Casa' },
        after: { name: 'Centro' },
        reason: 'Cambio de nombre',
        request_id: 'req-1',
      }),
    ]);
  });

  it('leaves no entry when the change rolls back', async () => {
    await expect(
      tenantDb.run(A.id, async (tx) => {
        await service.record(tx, entry('store.deactivated'));
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');

    await expect(saved('store.deactivated')).resolves.toEqual([]);
  });

  it('rolls the change back when the entry cannot be saved', async () => {
    await expect(
      tenantDb.run(A.id, async (tx) => {
        await tx.query("UPDATE stores SET address = 'Calle 1' WHERE id = $1", [
          A.store,
        ]);
        await service.record(tx, {
          ...entry('store.updated'),
          businessId: B.id,
          storeId: B.store,
        });
      }),
    ).rejects.toMatchObject({ code: DENIED });

    const { rows } = await postgres.as('postgres', (client) =>
      client.query('SELECT address FROM stores WHERE id = $1', [A.store]),
    );
    expect(rows).toEqual([{ address: null }]);
  });

  it('records a platform event without a business', async () => {
    await new PlatformDb(platformPool).run((tx) =>
      service.record(tx, {
        businessId: null,
        actor: { kind: 'platform', userId: null, name: 'Plataforma' },
        action: 'platform.admin_granted',
        entity: 'user',
        entityId: NO_SUCH_ID,
        after: { isPlatformAdmin: true },
      }),
    );

    await expect(saved('platform.admin_granted')).resolves.toEqual([
      expect.objectContaining({
        business_id: null,
        before: null,
        after: { isPlatformAdmin: true },
      }),
    ]);
  });
});
