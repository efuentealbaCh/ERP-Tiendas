import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Tablas de acceso y negocios (migraciones 0002 a 0010): permisos, políticas y
 * restricciones de la sección 3 del diseño de la fase 1, como `erp_app` y
 * `erp_platform` contra PostgreSQL real.
 *
 * Hay dos negocios con datos que se solapan: la misma dueña, un local con el
 * mismo nombre, el mismo correo invitado y el mismo módulo. Los datos los
 * escriben los propios roles de las apps. Cada intento posterior corre en una
 * transacción que se deshace, así que los casos no se afectan entre sí.
 */
import { randomBytes } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { captureLogger } from '../../../test/support/capture-logger';
import {
  startPostgres,
  type TestPostgres,
} from '../../../test/support/containers';
import { runMigrations } from './migrator';
import { PlatformDb, TenantDb, type Tx } from './tenant-db';

const DENIED = '42501';
const NOT_NULL = '23502';
const FOREIGN_KEY = '23503';
const UNIQUE = '23505';
const CHECK = '23514';
const LOCK_NOT_AVAILABLE = '55P03';

const NO_SUCH_ID = '0193f1a2-0000-7000-8000-0000000000ff';
const ROLES_OF_APPS = ['erp_app', 'erp_platform'] as const;
type AppRole = (typeof ROLES_OF_APPS)[number];

/** Tablas de un negocio y la columna que las aísla. */
const TENANT_TABLES = [
  ['businesses', 'id'],
  ['stores', 'business_id'],
  ['memberships', 'business_id'],
  ['invitations', 'business_id'],
  ['member_pins', 'business_id'],
  ['business_modules', 'business_id'],
] as const;

const TABLES = [
  'users',
  ...TENANT_TABLES.map(([table]) => table),
  'sessions',
  'session_tokens',
  'one_time_tokens',
];

interface Tenant {
  id: string;
  store: string;
  ownerMembership: string;
  cashierMembership: string;
  cashier: string;
  ownerInvitation: string;
  staffInvitation: string;
}

let postgres: TestPostgres;
let pools: Record<AppRole, Pool>;
let tenantDb: TenantDb;
let platformDb: PlatformDb;

let firstRun: string[];
let secondRun: string[];

let operator: string;
/** Dueña de los dos negocios. */
let owner: string;
/** Su única membresía (en B) está desactivada. */
let former: string;
let A: Tenant;
let B: Tenant;

const hash = () => randomBytes(32);

async function id(tx: Tx, sql: string, params: unknown[]): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `${sql} RETURNING id`,
    params,
  );
  return rows[0]!.id;
}

const newUser = (email: string) =>
  tenantDb.runGlobal((tx) =>
    id(tx, 'INSERT INTO users (email, name) VALUES ($1, $2)', [
      email,
      'Persona',
    ]),
  );

/** Alta como la hace el operador: negocio e invitación de dueño juntos. */
async function createBusiness(name: string) {
  return platformDb.run(async (tx) => {
    const business = await id(
      tx,
      'INSERT INTO businesses (name, rut, created_by_user_id) VALUES ($1, $2, $3)',
      [name, '76123456-K', operator],
    );
    const invitation = await id(
      tx,
      `INSERT INTO invitations (business_id, email, roles, token_hash, expires_at,
         last_sent_at, invited_by_user_id, invited_by_name)
       VALUES ($1, 'new-owner@example.com', '{owner}', $2,
         now() + interval '24 hours', now(), $3, 'Plataforma')`,
      [business, hash(), operator],
    );
    return { business, invitation };
  });
}

async function createTenant(
  name: string,
  cashierEmail: string,
): Promise<Tenant> {
  const { business, invitation } = await createBusiness(name);
  const cashier = await newUser(cashierEmail);

  return tenantDb.run(business, async (tx) => {
    const store = await id(
      tx,
      "INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'Casa Matriz', 'casa matriz')",
      [business],
    );
    const member = (user: string, roles: string) =>
      id(
        tx,
        'INSERT INTO memberships (business_id, user_id, roles) VALUES ($1, $2, $3)',
        [business, user, roles],
      );
    const ownerMembership = await member(owner, '{owner}');
    const cashierMembership = await member(cashier, '{cashier}');
    const staffInvitation = await id(
      tx,
      `INSERT INTO invitations (business_id, email, roles, store_ids, token_hash,
         expires_at, last_sent_at, invited_by_user_id, invited_by_name)
       VALUES ($1, 'staff@example.com', '{cashier}', ARRAY[$2]::uuid[], $3,
         now() + interval '24 hours', now(), $4, 'Dueña')`,
      [business, store, hash(), owner],
    );
    await tx.query(
      `INSERT INTO member_pins (business_id, store_id, membership_id, pin_hash)
       VALUES ($1, $2, $3, 'argon2id-hash')`,
      [business, store, cashierMembership],
    );
    await tx.query(
      `INSERT INTO business_modules (business_id, module, enabled, updated_by_user_id)
       VALUES ($1, 'pos', true, $2)`,
      [business, owner],
    );
    return {
      id: business,
      store,
      ownerMembership,
      cashierMembership,
      cashier,
      ownerInvitation: invitation,
      staffInvitation,
    };
  });
}

beforeAll(async () => {
  postgres = await startPostgres();
  const migrate = () =>
    runMigrations({
      connectionString: postgres.url('erp_owner'),
      logger: captureLogger().logger,
    });
  firstRun = await migrate();
  secondRun = await migrate();

  pools = {
    erp_app: new Pool({ connectionString: postgres.url('erp_app'), max: 2 }),
    erp_platform: new Pool({
      connectionString: postgres.url('erp_platform'),
      max: 2,
    }),
  };
  tenantDb = new TenantDb(pools.erp_app);
  platformDb = new PlatformDb(pools.erp_platform);

  operator = await platformDb.run((tx) =>
    id(
      tx,
      "INSERT INTO users (email, name, is_platform_admin) VALUES ('operator@example.com', 'Operador', true)",
      [],
    ),
  );
  owner = await newUser('owner@example.com');
  former = await newUser('former@example.com');
  A = await createTenant('Negocio A', 'cashier-a@example.com');
  B = await createTenant('Negocio B', 'cashier-b@example.com');
  await tenantDb.run(B.id, (tx) =>
    tx.query(
      `INSERT INTO memberships (business_id, user_id, roles, active, deactivated_at)
       VALUES ($1, $2, '{stock}', false, now())`,
      [B.id, former],
    ),
  );
});

afterAll(async () => {
  await Promise.all(Object.values(pools ?? {}).map((pool) => pool.end()));
  await postgres?.container.stop();
});

interface Context {
  business?: string;
  user?: string;
}

/** Ejecuta `work` con el rol y el contexto indicados y deshace todo. */
async function rolledBack<T>(
  role: AppRole,
  context: Context,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pools[role].connect();
  try {
    await client.query('BEGIN');
    for (const [name, value] of [
      ['app.business_id', context.business],
      ['app.user_id', context.user],
    ]) {
      if (value) {
        await client.query('SELECT set_config($1, $2, true)', [name, value]);
      }
    }
    return await work(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const attempt = (
  role: AppRole,
  context: Context,
  sql: string,
  params: unknown[] = [],
) => rolledBack(role, context, (client) => client.query(sql, params));

/** Primera columna de todas las filas. */
const column = async (
  role: AppRole,
  context: Context,
  sql: string,
  params: unknown[] = [],
) =>
  (await attempt(role, context, sql, params)).rows.map(
    (row) => Object.values(row as Record<string, unknown>)[0],
  );

const affected = async (
  role: AppRole,
  context: Context,
  sql: string,
  params: unknown[] = [],
) => (await attempt(role, context, sql, params)).rowCount;

/** 42501 por falta de permiso (GRANT), no por una política. */
const permissionDenied = {
  code: DENIED,
  message: expect.stringContaining('permission denied'),
};
/** 42501 porque la fila nueva no cumple la política. */
const rlsViolation = {
  code: DENIED,
  message: expect.stringContaining('row-level security policy'),
};

describe('migrations 0002 to 0010', () => {
  it('apply on an empty database, and a second run does nothing', () => {
    expect(firstRun).toEqual(
      expect.arrayContaining([
        '0002_create_users.sql',
        '0003_create_businesses.sql',
        '0004_create_stores.sql',
        '0005_create_memberships.sql',
        '0006_create_invitations.sql',
        '0007_create_member_pins.sql',
        '0008_create_business_modules.sql',
        '0009_create_sessions.sql',
        '0010_create_one_time_tokens.sql',
      ]),
    );
    expect(secondRun).toEqual([]);
  });

  it('create the indexes of the design', async () => {
    const indexes = await postgres.as('postgres', async (client) => {
      const { rows } = await client.query<{ index: string }>(
        `SELECT indexname AS index FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = ANY ($1)`,
        [TABLES],
      );
      return rows.map((row) => row.index);
    });

    expect(indexes.filter((name) => !name.endsWith('_pkey')).sort()).toEqual([
      'invitations_business_id_created_at_idx',
      'invitations_business_id_id_key',
      'invitations_open_email_key',
      'invitations_token_hash_key',
      'member_pins_business_id_membership_id_idx',
      'memberships_business_id_id_key',
      'memberships_business_id_user_id_key',
      'memberships_user_id_active_idx',
      'one_time_tokens_token_hash_key',
      'one_time_tokens_user_id_purpose_unused_idx',
      'session_tokens_session_id_idx',
      'session_tokens_token_hash_key',
      'sessions_user_id_open_idx',
      'stores_business_id_id_key',
      'stores_business_id_name_key_key',
      'users_email_key',
    ]);
  });

  it('give new rows time-ordered ids and the default values', async () => {
    const { rows } = await attempt(
      'erp_app',
      { business: A.id },
      `INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'Anexo', 'anexo')
       RETURNING uuid_extract_version(id) AS version, address, timezone, active,
         revision, created_at = now() AND updated_at = now() AS stamped`,
      [A.id],
    );

    expect(rows).toEqual([
      {
        version: 7,
        address: null,
        timezone: 'America/Santiago',
        active: true,
        revision: 1,
        stamped: true,
      },
    ]);
  });
});

describe('privileges of the application roles (design, section 3)', () => {
  /** `*`: todas las columnas. */
  type Columns = '*' | readonly string[];
  interface Grant {
    select?: Columns;
    insert?: Columns;
    update?: Columns;
    delete?: boolean;
  }

  const READ_INSERT = { select: '*', insert: '*' } as const;
  const EXPECTED: Record<string, Partial<Record<AppRole, Grant>>> = {
    users: {
      erp_app: {
        select: '*',
        insert: [
          'email',
          'name',
          'password_hash',
          'password_changed_at',
          'email_verified_at',
        ],
        update: [
          'name',
          'password_hash',
          'password_changed_at',
          'email_verified_at',
          'updated_at',
        ],
      },
      erp_platform: {
        select: '*',
        insert: ['email', 'name', 'is_platform_admin'],
        update: ['is_platform_admin', 'active', 'updated_at'],
      },
    },
    businesses: {
      erp_app: {
        select: '*',
        update: ['name', 'rut', 'revision', 'updated_at'],
      },
      erp_platform: {
        select: '*',
        insert: ['name', 'rut', 'created_by_user_id'],
        update: ['status', 'status_changed_at', 'revision', 'updated_at'],
      },
    },
    stores: {
      erp_app: {
        ...READ_INSERT,
        update: [
          'name',
          'name_key',
          'address',
          'timezone',
          'active',
          'revision',
          'updated_at',
        ],
      },
    },
    memberships: {
      erp_app: {
        ...READ_INSERT,
        update: [
          'roles',
          'store_ids',
          'active',
          'deactivated_at',
          'revision',
          'updated_at',
        ],
      },
      erp_platform: { select: '*' },
    },
    invitations: {
      erp_app: {
        ...READ_INSERT,
        update: [
          'token_hash',
          'expires_at',
          'sent_count',
          'last_sent_at',
          'accepted_at',
          'accepted_user_id',
          'revoked_at',
          'revoked_by_user_id',
          'updated_at',
        ],
      },
      erp_platform: {
        ...READ_INSERT,
        update: [
          'token_hash',
          'expires_at',
          'sent_count',
          'last_sent_at',
          'updated_at',
        ],
      },
    },
    member_pins: {
      erp_app: { ...READ_INSERT, update: '*', delete: true },
    },
    business_modules: {
      erp_app: {
        ...READ_INSERT,
        update: ['enabled', 'updated_at', 'updated_by_user_id'],
      },
    },
    sessions: {
      erp_app: { ...READ_INSERT, update: '*', delete: true },
    },
    session_tokens: {
      erp_app: { ...READ_INSERT, update: ['used_at'], delete: true },
    },
    one_time_tokens: {
      erp_app: { ...READ_INSERT, update: ['used_at'], delete: true },
      erp_platform: { ...READ_INSERT, update: ['used_at'] },
    },
  };

  it.each(
    TABLES.flatMap((table) => ROLES_OF_APPS.map((r) => [r, table] as const)),
  )('%s has exactly its grants on %s', async (role, table) => {
    const actual = await postgres.as('postgres', async (client) => {
      const { rows } = await client.query<{
        name: string;
        select: boolean;
        insert: boolean;
        update: boolean;
        delete: boolean;
      }>(
        `SELECT a.attname AS name,
             has_column_privilege($1, a.attrelid, a.attnum, 'SELECT') AS select,
             has_column_privilege($1, a.attrelid, a.attnum, 'INSERT') AS insert,
             has_column_privilege($1, a.attrelid, a.attnum, 'UPDATE') AS update,
             has_table_privilege($1, a.attrelid, 'DELETE') AS delete
           FROM pg_attribute a
           WHERE a.attrelid = $2::regclass AND a.attnum > 0 AND NOT a.attisdropped
           ORDER BY a.attnum`,
        [role, `public.${table}`],
      );
      return rows;
    });
    const all = actual.map((c) => c.name);
    const expected = EXPECTED[table]?.[role] ?? {};

    for (const privilege of ['select', 'insert', 'update'] as const) {
      const columns = expected[privilege] ?? [];
      expect([
        privilege,
        actual
          .filter((c) => c[privilege])
          .map((c) => c.name)
          .sort(),
      ]).toEqual([privilege, [...(columns === '*' ? all : columns)].sort()]);
    }
    expect(actual[0]!.delete).toBe(expected.delete ?? false);
  });

  it('has exactly the policies of the design', async () => {
    const policies = await postgres.as('postgres', async (client) => {
      const { rows } = await client.query<{ policy: string }>(
        `SELECT format('%s.%s %s %s', tablename, policyname, cmd,
                       array_to_string(roles, ',')) AS policy
         FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY ($1)`,
        [TABLES],
      );
      return rows.map((row) => row.policy).sort();
    });

    expect(policies).toEqual([
      'business_modules.tenant_isolation ALL erp_app',
      'businesses.member_read SELECT erp_app',
      'businesses.platform_all ALL erp_platform',
      'businesses.tenant_isolation ALL erp_app',
      'invitations.platform_owner_invitations ALL erp_platform',
      'invitations.tenant_isolation ALL erp_app',
      'member_pins.tenant_isolation ALL erp_app',
      'memberships.own_memberships SELECT erp_app',
      'memberships.platform_owners SELECT erp_platform',
      'memberships.tenant_isolation ALL erp_app',
      'stores.tenant_isolation ALL erp_app',
    ]);
  });
});

describe('without context (erp_app)', () => {
  it.each(TENANT_TABLES)('%s shows zero rows', async (table) => {
    await expect(
      column('erp_app', {}, `SELECT 1 FROM ${table}`),
    ).resolves.toEqual([]);
  });

  it('cannot change or insert rows of a business', async () => {
    await expect(
      affected('erp_app', {}, 'UPDATE stores SET active = false'),
    ).resolves.toBe(0);
    await expect(
      affected('erp_app', {}, 'DELETE FROM member_pins'),
    ).resolves.toBe(0);
    await expect(
      attempt(
        'erp_app',
        {},
        "INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'x', 'x')",
        [A.id],
      ),
    ).rejects.toMatchObject(rlsViolation);
  });
});

describe("isolation in business A's context", () => {
  it.each(TENANT_TABLES)('%s shows only its own rows', async (table, key) => {
    const owners = `SELECT DISTINCT ${key} FROM ${table}`;

    await expect(
      column('erp_app', { business: A.id }, owners),
    ).resolves.toEqual([A.id]);
    await expect(
      column('erp_app', { business: B.id }, owners),
    ).resolves.toEqual([B.id]);
    await expect(
      column(
        'erp_app',
        { business: A.id },
        `SELECT 1 FROM ${table} WHERE ${key} = $1`,
        [B.id],
      ),
    ).resolves.toEqual([]);
  });

  it.each([
    ['businesses', 'UPDATE businesses SET name = $2 WHERE id = $1', 'x'],
    ['stores', 'UPDATE stores SET name = $2 WHERE business_id = $1', 'x'],
    [
      'memberships',
      'UPDATE memberships SET active = $2 WHERE business_id = $1',
      false,
    ],
    [
      'invitations',
      'UPDATE invitations SET sent_count = $2 WHERE business_id = $1',
      9,
    ],
    [
      'member_pins',
      'UPDATE member_pins SET failed_attempts = $2 WHERE business_id = $1',
      1,
    ],
    [
      'business_modules',
      'UPDATE business_modules SET enabled = $2 WHERE business_id = $1',
      false,
    ],
  ])("cannot update B's %s", async (_table, sql, value) => {
    await expect(
      affected('erp_app', { business: A.id }, sql, [B.id, value]),
    ).resolves.toBe(0);
    // La misma sentencia, en el contexto de B, sí encuentra sus filas.
    await expect(
      affected('erp_app', { business: B.id }, sql, [B.id, value]),
    ).resolves.toBeGreaterThan(0);
  });

  it("cannot delete B's PINs", async () => {
    await expect(
      affected(
        'erp_app',
        { business: A.id },
        'DELETE FROM member_pins WHERE business_id = $1',
        [B.id],
      ),
    ).resolves.toBe(0);
  });

  it.each([
    [
      'stores',
      () => ({
        sql: "INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'x', 'x')",
        params: [B.id],
      }),
    ],
    [
      'memberships',
      () => ({
        sql: "INSERT INTO memberships (business_id, user_id, roles) VALUES ($1, $2, '{owner}')",
        params: [B.id, operator],
      }),
    ],
    [
      'invitations',
      () => ({
        sql: `INSERT INTO invitations (business_id, email, roles, token_hash, expires_at,
                last_sent_at, invited_by_user_id, invited_by_name)
              VALUES ($1, 'x@example.com', '{owner}', $2, now(), now(), $3, 'x')`,
        params: [B.id, hash(), owner],
      }),
    ],
    [
      'member_pins',
      () => ({
        sql: "INSERT INTO member_pins (business_id, store_id, membership_id, pin_hash) VALUES ($1, $2, $3, 'x')",
        params: [B.id, B.store, B.ownerMembership],
      }),
    ],
    [
      'business_modules',
      () => ({
        sql: "INSERT INTO business_modules (business_id, module, enabled) VALUES ($1, 'agenda', true)",
        params: [B.id],
      }),
    ],
  ])('cannot insert into %s for B', async (_table, statement) => {
    const { sql, params } = statement();

    await expect(
      attempt('erp_app', { business: A.id }, sql, params),
    ).rejects.toMatchObject(rlsViolation);
  });

  it('cannot move a PIN to B, the only table where business_id is updatable', async () => {
    await expect(
      attempt(
        'erp_app',
        { business: A.id },
        'UPDATE member_pins SET business_id = $1, store_id = $2, membership_id = $3',
        [B.id, B.store, B.ownerMembership],
      ),
    ).rejects.toMatchObject(rlsViolation);
  });
});

describe('reading by person, before choosing a business', () => {
  const businessesOf = (user: string) =>
    column('erp_app', { user }, 'SELECT id FROM businesses ORDER BY id');
  const membershipsOf = (user: string) =>
    column(
      'erp_app',
      { user },
      'SELECT business_id FROM memberships ORDER BY business_id',
    );

  it('lists the memberships and businesses of the person only', async () => {
    const both = [A.id, B.id].sort();

    await expect(membershipsOf(owner)).resolves.toEqual(both);
    await expect(businessesOf(owner)).resolves.toEqual(both);
    await expect(membershipsOf(A.cashier)).resolves.toEqual([A.id]);
    await expect(businessesOf(A.cashier)).resolves.toEqual([A.id]);
    await expect(membershipsOf(NO_SUCH_ID)).resolves.toEqual([]);
    await expect(businessesOf(NO_SUCH_ID)).resolves.toEqual([]);
  });

  it('does not open a business through an inactive membership', async () => {
    await expect(membershipsOf(former)).resolves.toEqual([B.id]);
    await expect(businessesOf(former)).resolves.toEqual([]);
  });

  it.each(['stores', 'invitations', 'member_pins', 'business_modules'])(
    'shows no rows of %s',
    async (table) => {
      await expect(
        column('erp_app', { user: owner }, `SELECT 1 FROM ${table}`),
      ).resolves.toEqual([]);
    },
  );

  it('cannot write', async () => {
    const context = { user: owner };

    await expect(
      affected('erp_app', context, "UPDATE businesses SET name = 'x'"),
    ).resolves.toBe(0);
    await expect(
      affected('erp_app', context, "UPDATE memberships SET roles = '{owner}'"),
    ).resolves.toBe(0);
    await expect(
      attempt(
        'erp_app',
        context,
        "INSERT INTO memberships (business_id, user_id, roles) VALUES ($1, $2, '{owner}')",
        [A.id, former],
      ),
    ).rejects.toMatchObject(rlsViolation);
  });

  it('adds nothing when a business is also set', async () => {
    // El cajero de A, con el contexto de B: solo se ve B, ni su propia membresía.
    const context = { business: B.id, user: A.cashier };

    await expect(
      column(
        'erp_app',
        context,
        'SELECT DISTINCT business_id FROM memberships',
      ),
    ).resolves.toEqual([B.id]);
    await expect(
      column(
        'erp_app',
        context,
        'SELECT 1 FROM memberships WHERE user_id = $1',
        [A.cashier],
      ),
    ).resolves.toEqual([]);
    await expect(
      column('erp_app', context, 'SELECT id FROM businesses'),
    ).resolves.toEqual([B.id]);
  });
});

describe('erp_app cannot', () => {
  it.each([
    [
      'create a platform operator',
      "INSERT INTO users (email, name, is_platform_admin) VALUES ('x@example.com', 'x', true)",
    ],
    ['make someone an operator', 'UPDATE users SET is_platform_admin = true'],
    ['deactivate an account', 'UPDATE users SET active = false'],
    ["change an account's email", "UPDATE users SET email = 'x@example.com'"],
    ['delete accounts', 'DELETE FROM users'],
    ['create a business', "INSERT INTO businesses (name) VALUES ('x')"],
    ['change its status', "UPDATE businesses SET status = 'active'"],
    ['delete a business', 'DELETE FROM businesses'],
    ['delete stores', 'DELETE FROM stores'],
    ['delete memberships', 'DELETE FROM memberships'],
    ['delete invitations', 'DELETE FROM invitations'],
    ['delete module rows', 'DELETE FROM business_modules'],
    ['move a store', 'UPDATE stores SET business_id = business_id'],
    ['reassign a membership', 'UPDATE memberships SET user_id = user_id'],
    ["change an invitation's email", 'UPDATE invitations SET email = email'],
    ["change an invitation's roles", 'UPDATE invitations SET roles = roles'],
    [
      'replace a refresh token hash',
      'UPDATE session_tokens SET token_hash = token_hash',
    ],
    ['extend a one-time link', 'UPDATE one_time_tokens SET expires_at = now()'],
    ['truncate sessions', 'TRUNCATE sessions CASCADE'],
  ])('%s', async (_action, sql) => {
    await expect(
      attempt('erp_app', { business: A.id }, sql),
    ).rejects.toMatchObject(permissionDenied);
  });
});

describe('row locks with column-only UPDATE grants (erp_app)', () => {
  const LOCK = 'SELECT id FROM businesses WHERE id = $1 FOR NO KEY UPDATE';

  it('locks the business of the context, and the lock excludes others', async () => {
    await rolledBack('erp_app', { business: A.id }, async (first) => {
      expect((await first.query(LOCK, [A.id])).rowCount).toBe(1);
      await expect(
        attempt('erp_app', { business: A.id }, `${LOCK} NOWAIT`, [A.id]),
      ).rejects.toMatchObject({ code: LOCK_NOT_AVAILABLE });
    });
  });

  it("cannot lock B's row, nor lock without a business", async () => {
    await expect(
      affected('erp_app', { business: A.id }, LOCK, [B.id]),
    ).resolves.toBe(0);
    await expect(
      affected('erp_app', { user: owner }, LOCK, [A.id]),
    ).resolves.toBe(0);
  });

  it.each(['invitations', 'member_pins'])('locks rows of %s', async (table) => {
    await expect(
      affected(
        'erp_app',
        { business: A.id },
        `SELECT 1 FROM ${table} FOR UPDATE`,
      ),
    ).resolves.toBeGreaterThan(0);
  });
});

describe('erp_platform', () => {
  it('sees every business', async () => {
    await expect(
      column('erp_platform', {}, 'SELECT id FROM businesses ORDER BY id'),
    ).resolves.toEqual([A.id, B.id].sort());
  });

  it('sees only owner memberships', async () => {
    await expect(
      column('erp_platform', {}, 'SELECT id FROM memberships ORDER BY id'),
    ).resolves.toEqual([A.ownerMembership, B.ownerMembership].sort());
  });

  it('sees only owner invitations', async () => {
    await expect(
      column('erp_platform', {}, 'SELECT id FROM invitations ORDER BY id'),
    ).resolves.toEqual([A.ownerInvitation, B.ownerInvitation].sort());
  });

  const INVITE = `INSERT INTO invitations (business_id, email, roles, token_hash, expires_at,
      last_sent_at, invited_by_user_id, invited_by_name)
    VALUES ($1, 'x@example.com', $2, $3, now(), now(), $4, 'Plataforma')`;

  it.each(['{manager}', '{cashier,stock}'])(
    'cannot invite with the roles %s',
    async (roles) => {
      await expect(
        attempt('erp_platform', {}, INVITE, [A.id, roles, hash(), operator]),
      ).rejects.toMatchObject(rlsViolation);
    },
  );

  it('can invite an owner and resend only owner invitations', async () => {
    await expect(
      affected('erp_platform', {}, INVITE, [A.id, '{owner}', hash(), operator]),
    ).resolves.toBe(1);
    const resend = 'UPDATE invitations SET token_hash = $2 WHERE id = $1';
    await expect(
      affected('erp_platform', {}, resend, [A.ownerInvitation, hash()]),
    ).resolves.toBe(1);
    await expect(
      affected('erp_platform', {}, resend, [A.staffInvitation, hash()]),
    ).resolves.toBe(0);
  });

  it('suspends a business', async () => {
    await expect(
      affected(
        'erp_platform',
        {},
        "UPDATE businesses SET status = 'suspended', status_changed_at = now(), revision = revision + 1, updated_at = now() WHERE id = $1 AND status = 'active'",
        [A.id],
      ),
    ).resolves.toBe(1);
  });

  it('activates an operator with a one-time link', async () => {
    await expect(
      rolledBack('erp_platform', {}, async (client) => {
        await client.query(
          "INSERT INTO one_time_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, 'account_setup', $2, now())",
          [operator, hash()],
        );
        return (
          await client.query('UPDATE one_time_tokens SET used_at = now()')
        ).rowCount;
      }),
    ).resolves.toBe(1);
  });

  it.each([
    ['read stores', 'SELECT 1 FROM stores'],
    ['read PINs', 'SELECT 1 FROM member_pins'],
    ['read modules', 'SELECT 1 FROM business_modules'],
    ['read sessions', 'SELECT 1 FROM sessions'],
    ['read refresh tokens', 'SELECT 1 FROM session_tokens'],
    ['rename a business', "UPDATE businesses SET name = 'x'"],
    ['delete a business', 'DELETE FROM businesses'],
    ['change memberships', 'UPDATE memberships SET active = false'],
    ["change an invitation's roles", 'UPDATE invitations SET roles = roles'],
    ['revoke an invitation', 'UPDATE invitations SET revoked_at = now()'],
    ['set a password', "UPDATE users SET password_hash = 'x'"],
    ['delete accounts', 'DELETE FROM users'],
    ['delete one-time links', 'DELETE FROM one_time_tokens'],
  ])('cannot %s', async (_action, sql) => {
    await expect(attempt('erp_platform', {}, sql)).rejects.toMatchObject(
      permissionDenied,
    );
  });
});

/** Una sentencia que debe fallar por una restricción concreta. */
interface Violation {
  sql: string;
  params?: unknown[];
}

async function expectViolation(
  role: AppRole,
  context: Context,
  { sql, params }: Violation,
  code: string,
  constraint: string,
) {
  await expect(attempt(role, context, sql, params)).rejects.toMatchObject({
    code,
    constraint,
  });
}

describe('constraints', () => {
  describe('users', () => {
    const INSERT = 'INSERT INTO users (email, name) VALUES ($1, $2)';

    it.each([
      ['an upper-case email', 'Ana@example.com'],
      ['an untrimmed email', ' ana@example.com'],
      ['an email without @', 'ana.example.com'],
      ['an email that starts with @', '@example.com'],
      ['an email over 254 characters', `${'a'.repeat(243)}@example.com`],
    ])('rejects %s', async (_case, email) => {
      await expectViolation(
        'erp_app',
        {},
        { sql: INSERT, params: [email, 'Ana'] },
        CHECK,
        'users_email_normalized_check',
      );
    });

    it.each(['', 'a'.repeat(101)])('rejects the name "%s"', async (name) => {
      await expectViolation(
        'erp_app',
        {},
        { sql: INSERT, params: ['ana@example.com', name] },
        CHECK,
        'users_name_check',
      );
    });

    it('keeps emails unique', async () => {
      await expectViolation(
        'erp_app',
        {},
        { sql: INSERT, params: ['owner@example.com', 'Otra'] },
        UNIQUE,
        'users_email_key',
      );
    });
  });

  describe('businesses', () => {
    const INSERT = 'INSERT INTO businesses (name, rut) VALUES ($1, $2)';

    it.each([
      '12.345.678-9',
      '012345-6',
      '12345678-k',
      '123456789-0',
      '12345678',
      '',
    ])('rejects the RUT "%s"', async (rut) => {
      await expectViolation(
        'erp_platform',
        {},
        { sql: INSERT, params: ['Negocio', rut] },
        CHECK,
        'businesses_rut_check',
      );
    });

    it.each([null, '1-9', '12345678-K'])('accepts the RUT %s', async (rut) => {
      await expect(
        affected('erp_platform', {}, INSERT, ['Negocio', rut]),
      ).resolves.toBe(1);
    });

    it.each(['', 'a'.repeat(101)])('rejects the name "%s"', async (name) => {
      await expectViolation(
        'erp_platform',
        {},
        { sql: INSERT, params: [name, null] },
        CHECK,
        'businesses_name_check',
      );
    });

    it('rejects an unknown status', async () => {
      await expectViolation(
        'erp_platform',
        {},
        { sql: "UPDATE businesses SET status = 'deleted'" },
        CHECK,
        'businesses_status_check',
      );
    });
  });

  describe('stores', () => {
    const insert = (values: Record<string, unknown>) => {
      const row = {
        business_id: A.id,
        name: 'Anexo',
        name_key: 'anexo',
        address: null,
        timezone: 'America/Santiago',
        ...values,
      };
      const columns = Object.keys(row);
      return {
        sql: `INSERT INTO stores (${columns.join(', ')}) VALUES (${columns.map((_c, i) => `$${i + 1}`).join(', ')})`,
        params: Object.values(row),
      };
    };

    it.each([
      ['an empty name', { name: '' }, 'stores_name_check'],
      ['a long name', { name: 'a'.repeat(81) }, 'stores_name_check'],
      ['an empty name key', { name_key: '' }, 'stores_name_key_check'],
      ['a long address', { address: 'a'.repeat(201) }, 'stores_address_check'],
      [
        'a long timezone',
        { timezone: 'a'.repeat(65) },
        'stores_timezone_check',
      ],
    ])('rejects %s', async (_case, values, constraint) => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        insert(values),
        CHECK,
        constraint,
      );
    });

    it('keeps names unique in a business, also against inactive stores', async () => {
      await expect(
        rolledBack('erp_app', { business: A.id }, async (client) => {
          await client.query('UPDATE stores SET active = false');
          const { sql, params } = insert({ name_key: 'casa matriz' });
          return client.query(sql, params);
        }),
      ).rejects.toMatchObject({
        code: UNIQUE,
        constraint: 'stores_business_id_name_key_key',
      });
    });
  });

  describe('memberships', () => {
    const INSERT =
      'INSERT INTO memberships (business_id, user_id, roles, store_ids) VALUES ($1, $2, $3, $4)';
    const row = (user: string, roles: unknown, stores = '{}') => ({
      sql: INSERT,
      params: [A.id, user, roles, stores],
    });

    it.each([
      ['no roles', '{}'],
      ['an unknown role', '{admin}'],
      ['a null role', '{owner,NULL}'],
      ['more than six roles', '{owner,owner,owner,owner,owner,owner,owner}'],
    ])('rejects %s', async (_case, roles) => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        row(former, roles),
        CHECK,
        'memberships_roles_check',
      );
    });

    it('requires roles', async () => {
      await expect(
        attempt('erp_app', { business: A.id }, INSERT, [
          A.id,
          former,
          null,
          '{}',
        ]),
      ).rejects.toMatchObject({ code: NOT_NULL, column: 'roles' });
    });

    it('rejects a null store id', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        row(former, '{cashier}', '{NULL}'),
        CHECK,
        'memberships_store_ids_check',
      );
    });

    it('allows one membership per person and business', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        row(owner, '{cashier}'),
        UNIQUE,
        'memberships_business_id_user_id_key',
      );
    });

    it('requires an existing account', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        row(NO_SUCH_ID, '{cashier}'),
        FOREIGN_KEY,
        'memberships_user_id_fkey',
      );
    });
  });

  describe('invitations', () => {
    const INSERT = `INSERT INTO invitations (business_id, email, roles, token_hash, expires_at,
        last_sent_at, invited_by_user_id, invited_by_name)
      VALUES ($1, $2, '{cashier}', $3, now(), now(), $4, 'Dueña')`;
    const row = (email: string, tokenHash: Buffer = hash()) => ({
      sql: INSERT,
      params: [A.id, email, tokenHash, owner],
    });

    it('keeps one open invitation per email and business, even if expired', async () => {
      await expect(
        rolledBack('erp_app', { business: A.id }, async (client) => {
          await client.query(
            "UPDATE invitations SET expires_at = now() - interval '1 day'",
          );
          const { sql, params } = row('staff@example.com');
          return client.query(sql, params);
        }),
      ).rejects.toMatchObject({
        code: UNIQUE,
        constraint: 'invitations_open_email_key',
      });
    });

    it.each([
      ['revoked', 'revoked_at = now(), revoked_by_user_id = $2'],
      ['accepted', 'accepted_at = now(), accepted_user_id = $2'],
    ])('allows another once the first was %s', async (_state, change) => {
      await expect(
        rolledBack('erp_app', { business: A.id }, async (client) => {
          await client.query(`UPDATE invitations SET ${change} WHERE id = $1`, [
            A.staffInvitation,
            owner,
          ]);
          const { sql, params } = row('staff@example.com');
          return (await client.query(sql, params)).rowCount;
        }),
      ).resolves.toBe(1);
    });

    it.each([
      [
        'accepted without the account',
        'accepted_at = now()',
        'invitations_accepted_check',
      ],
      [
        'an account without acceptance',
        'accepted_user_id = invited_by_user_id',
        'invitations_accepted_check',
      ],
      [
        'accepted and revoked at once',
        'accepted_at = now(), accepted_user_id = invited_by_user_id, revoked_at = now()',
        'invitations_accepted_or_revoked_check',
      ],
    ])('cannot be %s', async (_case, change, constraint) => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        { sql: `UPDATE invitations SET ${change}` },
        CHECK,
        constraint,
      );
    });

    it('rejects an email that is not normalized', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        row('Staff2@example.com'),
        CHECK,
        'invitations_email_normalized_check',
      );
    });

    it('requires a SHA-256 hash', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        row('x@example.com', randomBytes(31)),
        CHECK,
        'invitations_token_hash_check',
      );
    });

    it('never repeats a token hash, also across businesses', async () => {
      const { rows } = await attempt(
        'erp_app',
        { business: B.id },
        'SELECT token_hash FROM invitations WHERE id = $1',
        [B.staffInvitation],
      );

      await expectViolation(
        'erp_app',
        { business: A.id },
        row('x@example.com', (rows[0] as { token_hash: Buffer }).token_hash),
        UNIQUE,
        'invitations_token_hash_key',
      );
    });
  });

  describe('member_pins', () => {
    const INSERT =
      "INSERT INTO member_pins (business_id, store_id, membership_id, pin_hash) VALUES ($1, $2, $3, 'x')";

    it("rejects B's store in a PIN of A", async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        { sql: INSERT, params: [A.id, B.store, A.ownerMembership] },
        FOREIGN_KEY,
        'member_pins_store_fkey',
      );
    });

    it("rejects B's member in a PIN of A", async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        { sql: INSERT, params: [A.id, A.store, B.ownerMembership] },
        FOREIGN_KEY,
        'member_pins_membership_fkey',
      );
    });

    it('allows one PIN per member and store', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        { sql: INSERT, params: [A.id, A.store, A.cashierMembership] },
        UNIQUE,
        'member_pins_pkey',
      );
    });

    it.each([-1, 6])('rejects %i failed attempts', async (attempts) => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        {
          sql: 'UPDATE member_pins SET failed_attempts = $1',
          params: [attempts],
        },
        CHECK,
        'member_pins_failed_attempts_check',
      );
    });
  });

  describe('business_modules', () => {
    const INSERT =
      'INSERT INTO business_modules (business_id, module, enabled) VALUES ($1, $2, true)';

    it('rejects an unknown module', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        { sql: INSERT, params: [A.id, 'crm'] },
        CHECK,
        'business_modules_module_check',
      );
    });

    it('has one row per module, switched with an upsert', async () => {
      await expectViolation(
        'erp_app',
        { business: A.id },
        { sql: INSERT, params: [A.id, 'pos'] },
        UNIQUE,
        'business_modules_pkey',
      );
      await expect(
        column(
          'erp_app',
          { business: A.id },
          `INSERT INTO business_modules (business_id, module, enabled, updated_by_user_id)
           VALUES ($1, 'pos', false, $2)
           ON CONFLICT (business_id, module) DO UPDATE
             SET enabled = excluded.enabled, updated_at = now(),
                 updated_by_user_id = excluded.updated_by_user_id
           RETURNING enabled`,
          [A.id, owner],
        ),
      ).resolves.toEqual([false]);
    });
  });

  describe('sessions and their tokens (global tables, no context)', () => {
    const SESSION = `INSERT INTO sessions (user_id, idle_expires_at, absolute_expires_at,
        acting_business_id, acting_store_id, acting_membership_id, acting_since)
      VALUES ($1, now(), now(), $2, $3, $4, $5) RETURNING id`;
    const acting = (
      business: string | null,
      store: string | null,
      membership: string | null,
      since: Date | null = new Date(),
    ) => ({
      sql: SESSION,
      params: [owner, business, store, membership, since],
    });

    // Las claves foráneas se comprueban sin aplicar la seguridad por filas.
    it('accepts an active cashier of a business, checked without context', async () => {
      const { sql, params } = acting(A.id, A.store, A.cashierMembership);

      await expect(affected('erp_app', {}, sql, params)).resolves.toBe(1);
    });

    it("rejects B's store for a cashier of A", async () => {
      await expectViolation(
        'erp_app',
        {},
        acting(A.id, B.store, A.cashierMembership),
        FOREIGN_KEY,
        'sessions_acting_store_fkey',
      );
    });

    it("rejects B's member as a cashier of A", async () => {
      await expectViolation(
        'erp_app',
        {},
        acting(A.id, A.store, B.cashierMembership),
        FOREIGN_KEY,
        'sessions_acting_membership_fkey',
      );
    });

    it.each([0, 1, 2, 3])(
      'rejects a cashier without the acting column %i',
      async (missing) => {
        const values: unknown[] = [
          A.id,
          A.store,
          A.cashierMembership,
          new Date(),
        ];
        values[missing] = null;

        await expectViolation(
          'erp_app',
          {},
          { sql: SESSION, params: [owner, ...values] },
          CHECK,
          'sessions_acting_check',
        );
      },
    );

    it('rejects an unknown revocation reason', async () => {
      await expect(
        rolledBack('erp_app', {}, async (client) => {
          const { sql, params } = acting(null, null, null, null);
          await client.query(sql, params);
          await client.query("UPDATE sessions SET revoked_reason = 'expired'");
        }),
      ).rejects.toMatchObject({
        code: CHECK,
        constraint: 'sessions_revoked_reason_check',
      });
    });

    const TOKEN =
      'INSERT INTO session_tokens (session_id, token_hash) VALUES ($1, $2)';

    /** Crea una sesión dentro de la transacción y devuelve su id. */
    const openSession = async (client: PoolClient) => {
      const { sql, params } = acting(null, null, null, null);
      const { rows } = await client.query<{ id: string }>(sql, params);
      return rows[0]!.id;
    };

    it.each([
      ['a repeated hash', UNIQUE, 'session_tokens_token_hash_key', 32],
      ['a short hash', CHECK, 'session_tokens_token_hash_check', 31],
    ])('rejects %s', async (_case, code, constraint, length) => {
      await expect(
        rolledBack('erp_app', {}, async (client) => {
          const session = await openSession(client);
          const token = randomBytes(length);
          await client.query(TOKEN, [session, token]);
          await client.query(TOKEN, [session, token]);
        }),
      ).rejects.toMatchObject({ code, constraint });
    });

    it('deletes the tokens together with their session', async () => {
      await expect(
        rolledBack('erp_app', {}, async (client) => {
          const session = await openSession(client);
          await client.query(TOKEN, [session, hash()]);
          await client.query('DELETE FROM sessions WHERE id = $1', [session]);
          return (
            await client.query(
              'SELECT 1 FROM session_tokens WHERE session_id = $1',
              [session],
            )
          ).rowCount;
        }),
      ).resolves.toBe(0);
    });
  });

  describe('one_time_tokens', () => {
    const INSERT =
      'INSERT INTO one_time_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, now())';

    it.each([
      ['an unknown purpose', 'invitation', 32, 'one_time_tokens_purpose_check'],
      [
        'a short hash',
        'password_reset',
        31,
        'one_time_tokens_token_hash_check',
      ],
    ])('rejects %s', async (_case, purpose, length, constraint) => {
      await expectViolation(
        'erp_app',
        {},
        { sql: INSERT, params: [owner, purpose, randomBytes(length)] },
        CHECK,
        constraint,
      );
    });

    it('never repeats a hash', async () => {
      await expect(
        rolledBack('erp_app', {}, async (client) => {
          const token = hash();
          await client.query(INSERT, [owner, 'password_reset', token]);
          await client.query(INSERT, [owner, 'password_reset', token]);
        }),
      ).rejects.toMatchObject({
        code: UNIQUE,
        constraint: 'one_time_tokens_token_hash_key',
      });
    });
  });
});
