import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
/**
 * Tablas del catálogo y columnas nuevas de la fase 2 (migraciones 0013 a
 * 0019, sección 3 del diseño de la fase 2): permisos, políticas, aislamiento,
 * restricciones y el orden con ñ, como `erp_app` contra PostgreSQL real. Cada
 * intento corre en una transacción que se deshace.
 */
import { Pool, type PoolClient } from 'pg';
import { nameKey } from '@app/utils';
import { captureLogger } from '../../../test/support/capture-logger';
import {
  startPostgres,
  type TestPostgres,
} from '../../../test/support/containers';
import { runMigrations } from './migrator';
import { PlatformDb, TenantDb, type Tx } from './tenant-db';

const DENIED = '42501';
const FOREIGN_KEY = '23503';
const UNIQUE = '23505';
const CHECK = '23514';
const GENERATED = '428C9';

/** Una sentencia y sus parámetros. */
type Statement = readonly [sql: string, params: readonly unknown[]];

const CATALOG_TABLES = [
  'categories',
  'catalog_items',
  'item_barcodes',
  'store_prices',
  'price_history',
] as const;

interface Tenant {
  id: string;
  store: string;
  category: string;
  product: string;
  service: string;
}

let postgres: TestPostgres;
let pool: Pool;
let tenantDb: TenantDb;
let A: Tenant;
let B: Tenant;

async function one(tx: Tx, sql: string, params: unknown[]): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `${sql} RETURNING id`,
    params,
  );
  return rows[0]!.id;
}

const insertProduct = (name: string, category: string | null = null) => ({
  sql: `INSERT INTO catalog_items
          (business_id, kind, category_id, name, name_key, price, unit, min_stock, tracks_expiry)
        VALUES ($1, 'product', $2, $3, $4, 1190, 'unit', 0, false)`,
  params: [category, name, nameKey(name)],
});

async function createTenant(platformDb: PlatformDb, name: string) {
  const business = await platformDb.run((tx) =>
    one(tx, 'INSERT INTO businesses (name) VALUES ($1)', [name]),
  );
  return tenantDb.run(business, async (tx): Promise<Tenant> => {
    const store = await one(
      tx,
      "INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'Casa Matriz', 'casa matriz')",
      [business],
    );
    const category = await one(
      tx,
      "INSERT INTO categories (business_id, name, name_key) VALUES ($1, 'Lácteos', 'lacteos')",
      [business],
    );
    const leche = insertProduct('Leche', category);
    const product = await one(tx, leche.sql, [business, ...leche.params]);
    const service = await one(
      tx,
      `INSERT INTO catalog_items (business_id, kind, name, name_key, price,
         duration_minutes, buffer_before_minutes, buffer_after_minutes, requires_deposit)
       VALUES ($1, 'service', 'Manicure', 'manicure', NULL, 60, 0, 0, false)`,
      [business],
    );
    await tx.query(
      "INSERT INTO item_barcodes (business_id, code, item_id) VALUES ($1, '7801234567890', $2)",
      [business, product],
    );
    await tx.query(
      'INSERT INTO store_prices (business_id, store_id, item_id, price) VALUES ($1, $2, $3, 990)',
      [business, store, product],
    );
    await tx.query(
      `INSERT INTO price_history (business_id, item_id, kind, price, tax_rate, actor_name)
       VALUES ($1, $2, 'catalog', 1190, 19, 'Dueña')`,
      [business, product],
    );
    return { id: business, store, category, product, service };
  });
}

beforeAll(async () => {
  postgres = await startPostgres();
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  pool = new Pool({ connectionString: postgres.url('erp_app'), max: 2 });
  const platformPool = new Pool({
    connectionString: postgres.url('erp_platform'),
    max: 1,
  });
  tenantDb = new TenantDb(pool);
  const platformDb = new PlatformDb(platformPool);
  try {
    A = await createTenant(platformDb, 'Negocio A');
    B = await createTenant(platformDb, 'Negocio B');
  } finally {
    await platformPool.end();
  }
});

afterAll(async () => {
  await pool?.end();
  await postgres?.container.stop();
});

/** Ejecuta `work` como `erp_app` en el contexto de `business` y lo deshace. */
async function rolledBack<T>(
  business: string | null,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (business) {
      await client.query("SELECT set_config('app.business_id', $1, true)", [
        business,
      ]);
    }
    return await work(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const attempt = (
  business: string | null,
  sql: string,
  params: readonly unknown[] = [],
) => rolledBack(business, (client) => client.query(sql, [...params]));

const rejects = (
  business: string | null,
  sql: string,
  params: readonly unknown[],
  code: string,
  constraint?: string,
) =>
  expect(attempt(business, sql, params)).rejects.toMatchObject(
    constraint ? { code, constraint } : { code },
  );

describe('privileges (design, sections 3.2 to 3.8)', () => {
  type Columns = '*' | readonly string[];
  const EXPECTED: Record<
    (typeof CATALOG_TABLES)[number],
    { insert: Columns; update: readonly string[]; delete: boolean }
  > = {
    categories: {
      insert: '*',
      update: ['name', 'name_key', 'active', 'revision', 'updated_at'],
      delete: false,
    },
    catalog_items: {
      insert: [
        'business_id',
        'kind',
        'category_id',
        'name',
        'name_key',
        'price',
        'tax_rate',
        'sku',
        'unit',
        'min_stock',
        'cost',
        'tracks_expiry',
        'duration_minutes',
        'buffer_before_minutes',
        'buffer_after_minutes',
        'requires_deposit',
        'photo_key',
      ],
      update: [
        'category_id',
        'name',
        'name_key',
        'price',
        'tax_rate',
        'active',
        'sku',
        'unit',
        'min_stock',
        'cost',
        'tracks_expiry',
        'duration_minutes',
        'buffer_before_minutes',
        'buffer_after_minutes',
        'requires_deposit',
        'photo_key',
        'revision',
        'updated_at',
      ],
      delete: false,
    },
    item_barcodes: { insert: '*', update: [], delete: true },
    store_prices: {
      insert: ['business_id', 'store_id', 'item_id', 'price'],
      update: ['price', 'updated_at'],
      delete: true,
    },
    price_history: { insert: '*', update: [], delete: false },
  };

  it.each([...CATALOG_TABLES])(
    'erp_app has exactly its grants on %s',
    async (table) => {
      const columns = await postgres.as('postgres', async (client) => {
        const { rows } = await client.query<{
          name: string;
          select: boolean;
          insert: boolean;
          update: boolean;
          delete: boolean;
          platform: boolean;
        }>(
          `SELECT a.attname AS name,
             has_column_privilege('erp_app', a.attrelid, a.attnum, 'SELECT') AS select,
             has_column_privilege('erp_app', a.attrelid, a.attnum, 'INSERT') AS insert,
             has_column_privilege('erp_app', a.attrelid, a.attnum, 'UPDATE') AS update,
             has_table_privilege('erp_app', a.attrelid, 'DELETE') AS delete,
             has_column_privilege('erp_platform', a.attrelid, a.attnum,
               'SELECT, INSERT, UPDATE') AS platform
           FROM pg_attribute a
           WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped`,
          [`public.${table}`],
        );
        return rows;
      });
      const expected = EXPECTED[table];
      const names = (pick: (column: (typeof columns)[number]) => boolean) =>
        columns
          .filter(pick)
          .map((column) => column.name)
          .sort();
      const all = columns.map((column) => column.name);

      expect(names((column) => column.select)).toEqual([...all].sort());
      expect(names((column) => column.insert)).toEqual(
        [...(expected.insert === '*' ? all : expected.insert)].sort(),
      );
      expect(names((column) => column.update)).toEqual(
        [...expected.update].sort(),
      );
      expect(columns[0]!.delete).toBe(expected.delete);
      expect(names((column) => column.platform)).toEqual([]);
    },
  );

  it('erp_app cannot set restricted_sale, nor change the kind', async () => {
    await rejects(
      A.id,
      `INSERT INTO catalog_items (business_id, kind, name, name_key, price, unit,
         min_stock, tracks_expiry, restricted_sale)
       VALUES ($1, 'product', 'Pisco', 'pisco', 5990, 'unit', 0, false, true)`,
      [A.id],
      DENIED,
    );
    await rejects(
      A.id,
      'UPDATE catalog_items SET restricted_sale = true',
      [],
      DENIED,
    );
    await rejects(
      A.id,
      "UPDATE catalog_items SET kind = 'service'",
      [],
      DENIED,
    );
  });

  it('erp_app can only change the logo of businesses among the new columns', async () => {
    const { rowCount } = await attempt(
      A.id,
      'UPDATE businesses SET logo_key = $2 WHERE id = $1',
      [A.id, `businesses/${A.id}/logo/${'a'.repeat(22)}`],
    );
    expect(rowCount).toBe(1);
  });

  it('every new table has the tenant policy, enabled and forced', async () => {
    const tables = await postgres.as('postgres', async (client) => {
      const { rows } = await client.query<{ table: string; policy: string }>(
        `SELECT c.relname AS table,
                format('%s %s %s %s', c.relrowsecurity, c.relforcerowsecurity,
                       p.policyname, array_to_string(p.roles, ',')) AS policy
           FROM pg_class c JOIN pg_policies p ON p.tablename = c.relname
          WHERE c.relname = ANY ($1)`,
        [CATALOG_TABLES],
      );
      return rows;
    });

    expect(tables.sort((a, b) => a.table.localeCompare(b.table))).toEqual(
      [...CATALOG_TABLES].sort().map((table) => ({
        table,
        policy: 't t tenant_isolation erp_app',
      })),
    );
  });
});

describe('isolation', () => {
  it.each([...CATALOG_TABLES])(
    '%s shows zero rows without context',
    async (table) => {
      const { rows } = await attempt(null, `SELECT 1 FROM ${table}`);
      expect(rows).toEqual([]);
    },
  );

  it.each([...CATALOG_TABLES])(
    "%s shows only the business's own rows",
    async (table) => {
      const owners = `SELECT DISTINCT business_id FROM ${table}`;
      expect((await attempt(A.id, owners)).rows).toEqual([
        { business_id: A.id },
      ]);
      expect((await attempt(B.id, owners)).rows).toEqual([
        { business_id: B.id },
      ]);
    },
  );

  it.each([
    [
      'categories',
      'UPDATE categories SET active = false WHERE business_id = $1',
    ],
    [
      'catalog_items',
      'UPDATE catalog_items SET price = 1 WHERE business_id = $1',
    ],
    ['item_barcodes', 'DELETE FROM item_barcodes WHERE business_id = $1'],
    ['store_prices', 'DELETE FROM store_prices WHERE business_id = $1'],
  ])("cannot change B's %s", async (_table, sql) => {
    expect((await attempt(A.id, sql, [B.id])).rowCount).toBe(0);
    expect((await attempt(B.id, sql, [B.id])).rowCount).toBeGreaterThan(0);
  });

  it.each([
    [
      'categories',
      () => [
        "INSERT INTO categories (business_id, name, name_key) VALUES ($1, 'x', 'x')",
        [B.id],
      ],
    ],
    [
      'item_barcodes',
      () => [
        "INSERT INTO item_barcodes (business_id, code, item_id) VALUES ($1, '96385074', $2)",
        [B.id, B.product],
      ],
    ],
    [
      'store_prices',
      () => [
        'INSERT INTO store_prices (business_id, store_id, item_id, price) VALUES ($1, $2, $3, 1)',
        [B.id, B.store, B.service],
      ],
    ],
    [
      'price_history',
      () => [
        "INSERT INTO price_history (business_id, item_id, kind, tax_rate, actor_name) VALUES ($1, $2, 'catalog', 19, 'x')",
        [B.id, B.product],
      ],
    ],
  ] satisfies [string, () => Statement][])(
    'cannot insert into %s for B',
    async (_table, statement) => {
      const [sql, params] = statement();
      await expect(attempt(A.id, sql, params)).rejects.toMatchObject({
        code: DENIED,
        message: expect.stringContaining('row-level security policy'),
      });
    },
  );

  it.each([
    [
      'an item of a category of B',
      () => [
        insertProduct('Queso', B.category).sql,
        [A.id, ...insertProduct('Queso', B.category).params],
      ],
      'catalog_items_category_fkey',
    ],
    [
      'a barcode of an item of B',
      () => [
        "INSERT INTO item_barcodes (business_id, code, item_id) VALUES ($1, '96385074', $2)",
        [A.id, B.product],
      ],
      'item_barcodes_item_fkey',
    ],
    [
      'a price of a store of B',
      () => [
        'INSERT INTO store_prices (business_id, store_id, item_id, price) VALUES ($1, $2, $3, 1)',
        [A.id, B.store, A.product],
      ],
      'store_prices_store_fkey',
    ],
    [
      'a price of an item of B',
      () => [
        'INSERT INTO store_prices (business_id, store_id, item_id, price) VALUES ($1, $2, $3, 1)',
        [A.id, A.store, B.product],
      ],
      'store_prices_item_fkey',
    ],
    [
      'history of an item of B',
      () => [
        "INSERT INTO price_history (business_id, item_id, kind, tax_rate, actor_name) VALUES ($1, $2, 'catalog', 19, 'x')",
        [A.id, B.product],
      ],
      'price_history_item_fkey',
    ],
    [
      'history of a store of B',
      () => [
        "INSERT INTO price_history (business_id, item_id, store_id, kind, price, actor_name) VALUES ($1, $2, $3, 'store_set', 1, 'x')",
        [A.id, A.product, B.store],
      ],
      'price_history_store_fkey',
    ],
  ] satisfies [string, () => Statement, string][])(
    'a row of A cannot point to %s',
    async (_case, statement, constraint) => {
      const [sql, params] = statement();
      await rejects(A.id, sql, params, FOREIGN_KEY, constraint);
    },
  );
});

describe('constraints', () => {
  const product = (name: string, category: string | null = null) => {
    const { sql, params } = insertProduct(name, category);
    return [sql, [A.id, ...params]] satisfies Statement;
  };

  it('keeps names unique per kind and category, items without one as a group (D7)', async () => {
    await rejects(
      A.id,
      ...product('Leche', A.category),
      UNIQUE,
      'catalog_items_name_key',
    );
    await rolledBack(A.id, async (client) => {
      const [sql, params] = product('Pan');
      await client.query(sql, [...params]);
      await expect(client.query(sql, [...params])).rejects.toMatchObject({
        code: UNIQUE,
        constraint: 'catalog_items_name_key',
      });
    });
    // Otra categoría, o sin categoría, admite el mismo nombre.
    expect((await attempt(A.id, ...product('Leche'))).rowCount).toBe(1);
  });

  it('a product and a service may share a name', async () => {
    const { rowCount } = await attempt(
      A.id,
      `INSERT INTO catalog_items (business_id, kind, name, name_key, price, unit,
         min_stock, tracks_expiry)
       VALUES ($1, 'product', 'Manicure', 'manicure', 1000, 'unit', 0, false)`,
      [A.id],
    );
    expect(rowCount).toBe(1);
  });

  it('keeps categories, sku and barcodes unique per business', async () => {
    await rejects(
      A.id,
      "INSERT INTO categories (business_id, name, name_key) VALUES ($1, 'LACTEOS', 'lacteos')",
      [A.id],
      UNIQUE,
      'categories_business_id_name_key_key',
    );
    await rolledBack(A.id, async (client) => {
      await client.query(
        "UPDATE catalog_items SET sku = 'LEC-1' WHERE id = $1",
        [A.product],
      );
      const [sql, params] = product('Yogur');
      const { rows } = await client.query<{ id: string }>(
        `${sql} RETURNING id`,
        [...params],
      );
      await expect(
        client.query("UPDATE catalog_items SET sku = 'LEC-1' WHERE id = $1", [
          rows[0]!.id,
        ]),
      ).rejects.toMatchObject({
        code: UNIQUE,
        constraint: 'catalog_items_business_id_sku_key',
      });
    });
    await rejects(
      A.id,
      "INSERT INTO item_barcodes (business_id, code, item_id) VALUES ($1, '7801234567890', $2)",
      [A.id, A.product],
      UNIQUE,
      'item_barcodes_pkey',
    );
    // El mismo código en otro negocio es otro producto.
    expect(
      (
        await attempt(
          B.id,
          "SELECT 1 FROM item_barcodes WHERE code = '7801234567890'",
        )
      ).rowCount,
    ).toBe(1);
  });

  it.each([
    [
      'a service field on a product',
      'UPDATE catalog_items SET duration_minutes = 30 WHERE id = $1',
      'product',
    ],
    [
      'a product without unit',
      'UPDATE catalog_items SET unit = NULL WHERE id = $1',
      'product',
    ],
    [
      'a product without price',
      'UPDATE catalog_items SET price = NULL WHERE id = $1',
      'product',
    ],
    [
      'a product field on a service',
      'UPDATE catalog_items SET min_stock = 0 WHERE id = $1',
      'service',
    ],
    [
      'a service with sku',
      "UPDATE catalog_items SET sku = 'X' WHERE id = $1",
      'service',
    ],
  ] as const)('rejects %s', async (_case, sql, kind) => {
    await rejects(
      A.id,
      sql,
      [kind === 'product' ? A.product : A.service],
      CHECK,
      'catalog_items_kind_fields_check',
    );
  });

  it.each([
    ['price', 'price = 1000000000', 'catalog_items_price_check'],
    ['tax rate', 'tax_rate = 10', 'catalog_items_tax_rate_check'],
    ['sku', "sku = 'lec'", 'catalog_items_sku_check'],
    ['unit', "unit = 'caja'", 'catalog_items_unit_check'],
    ['minimum stock', 'min_stock = -1', 'catalog_items_min_stock_check'],
    ['cost', 'cost = -1', 'catalog_items_cost_check'],
    ['name', "name = ''", 'catalog_items_name_check'],
  ])('rejects an invalid %s', async (_case, assignment, constraint) => {
    await rejects(
      A.id,
      `UPDATE catalog_items SET ${assignment} WHERE id = $1`,
      [A.product],
      CHECK,
      constraint,
    );
  });

  it('keeps barcodes as 8 or 13 digits', async () => {
    for (const code of ['036000291452', '12345', 'ABCDEFGH']) {
      await rejects(
        A.id,
        'INSERT INTO item_barcodes (business_id, code, item_id) VALUES ($1, $2, $3)',
        [A.id, code, A.product],
        CHECK,
        'item_barcodes_code_check',
      );
    }
  });

  it("accepts only photo and logo keys under the business's own prefix", async () => {
    const key = (business: string, folder: string) =>
      `businesses/${business}/${folder}/${'A'.repeat(21)}_`;
    expect(
      (
        await attempt(
          A.id,
          'UPDATE catalog_items SET photo_key = $2 WHERE id = $1',
          [A.product, key(A.id, 'catalog')],
        )
      ).rowCount,
    ).toBe(1);
    for (const photo of [
      key(B.id, 'catalog'),
      key(A.id, 'logo'),
      `${key(A.id, 'catalog')}/x`,
    ]) {
      await rejects(
        A.id,
        'UPDATE catalog_items SET photo_key = $2 WHERE id = $1',
        [A.product, photo],
        CHECK,
        'catalog_items_photo_key_check',
      );
    }
    for (const logo of [key(B.id, 'logo'), key(A.id, 'catalog')]) {
      await rejects(
        A.id,
        'UPDATE businesses SET logo_key = $2 WHERE id = $1',
        [A.id, logo],
        CHECK,
        'businesses_logo_key_check',
      );
    }
  });

  it.each([
    ['catalog with a store', 'catalog', true, 1, 19],
    ['catalog without tax rate', 'catalog', false, 1, null],
    ['store_set without price', 'store_set', true, null, null],
    ['store_set with tax rate', 'store_set', true, 1, 19],
    ['store_removed with price', 'store_removed', true, 1, null],
  ] as const)(
    'price_history rejects %s',
    async (_case, kind, withStore, price, taxRate) => {
      await rejects(
        A.id,
        `INSERT INTO price_history (business_id, item_id, kind, store_id, price, tax_rate, actor_name)
         VALUES ($1, $2, $3, $4, $5, $6, 'x')`,
        [A.id, A.product, kind, withStore ? A.store : null, price, taxRate],
        CHECK,
        'price_history_kind_fields_check',
      );
    },
  );

  it('price_history is insert-only for erp_app', async () => {
    await rejects(A.id, 'UPDATE price_history SET price = 1', [], DENIED);
    await rejects(A.id, 'DELETE FROM price_history', [], DENIED);
  });

  it('sort_key is generated and cannot be written', async () => {
    await rejects(A.id, "UPDATE categories SET sort_key = 'x'", [], GENERATED);
  });

  it('acting_store_id belongs to a store of the business and only to members', async () => {
    const insert = (actor: string, store: string) =>
      attempt(
        A.id,
        `INSERT INTO audit_log (business_id, acting_store_id, actor_kind, actor_name, action, entity)
         VALUES ($1, $2, $3, 'Cajera', 'category.created', 'category')`,
        [A.id, store, actor],
      );
    expect((await insert('member', A.store)).rowCount).toBe(1);
    await expect(insert('member', B.store)).rejects.toMatchObject({
      code: FOREIGN_KEY,
      constraint: 'audit_log_acting_store_fkey',
    });
    await expect(insert('system', A.store)).rejects.toMatchObject({
      code: CHECK,
      constraint: 'audit_log_acting_store_check',
    });
  });
});

describe('alphabetical order (D10)', () => {
  const NAMES = [
    'Ñandú',
    'Nube',
    'Oso',
    'nata',
    'Ña',
    'Niño',
    'Nino',
    'Zapallo',
    'Arroz',
  ];

  it('puts ñ after n and before o, with the index order', async () => {
    const ordered = await rolledBack(A.id, async (client) => {
      for (const name of NAMES) {
        await client.query(
          'INSERT INTO categories (business_id, name, name_key) VALUES ($1, $2, $3)',
          [A.id, name, nameKey(name)],
        );
      }
      await client.query('SET LOCAL enable_seqscan = off');
      const plan = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN SELECT name FROM categories WHERE business_id = $1
         ORDER BY sort_key, id`,
        [A.id],
      );
      expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
        'categories_business_sort_idx',
      );
      const { rows } = await client.query<{ name: string }>(
        'SELECT name FROM categories WHERE business_id = $1 ORDER BY sort_key, id',
        [A.id],
      );
      return rows.map((row) => row.name);
    });

    expect(ordered).toEqual([
      'Arroz',
      'Lácteos',
      'nata',
      'Nino',
      'Niño',
      'Nube',
      'Ña',
      'Ñandú',
      'Oso',
      'Zapallo',
    ]);
  });
});
