import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
/**
 * Tablas del inicio (migraciones 0020 a 0024): la api solo las lee y cada
 * negocio ve solo lo suyo, contra PostgreSQL real.
 */
import { captureLogger } from '../../../test/support/capture-logger';
import {
  startPostgres,
  type TestPostgres,
} from '../../../test/support/containers';
import { runMigrations } from './migrator';

const TABLES = [
  'appointments',
  'customer_account_movements',
  'customers',
  'sale_lines',
  'sales',
  'stock_levels',
  'stock_receipt_lines',
  'stock_receipts',
  'suppliers',
];

let postgres: TestPostgres;
let own: string;

/** Un negocio con una fila en cada tabla, escrita como superusuario. */
const createTenant = (name: string) =>
  postgres.as('postgres', async (client) => {
    const insert = async (table: string, row: Record<string, unknown>) => {
      const columns = Object.keys(row);
      const { rows } = await client.query<{ row: { id: string } }>(
        `INSERT INTO ${table} (${columns.join(', ')})
         VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})
         RETURNING to_jsonb(${table}) AS row`,
        Object.values(row),
      );
      return rows[0]!.row.id;
    };
    const amounts = { net: 100, tax: 0, total: 100 };

    const business_id = await insert('businesses', { name });
    const store_id = await insert('stores', {
      business_id,
      name: 'Casa Matriz',
      name_key: 'casa matriz',
    });
    const item_id = await insert('catalog_items', {
      business_id,
      kind: 'product',
      name: 'Pan',
      name_key: 'pan',
      price: 100,
      unit: 'unit',
      min_stock: 0,
      tracks_expiry: false,
    });
    const customer_id = await insert('customers', {
      business_id,
      name: 'Rosa',
      name_key: 'rosa',
    });
    await insert('customer_account_movements', {
      business_id,
      customer_id,
      kind: 'charge',
      amount: 100,
    });
    const sale_id = await insert('sales', {
      business_id,
      store_id,
      ...amounts,
    });
    await insert('sale_lines', {
      business_id,
      sale_id,
      item_id,
      name: 'Pan',
      unit: 'unit',
      quantity: 1,
      unit_price: 100,
      tax_rate: 0,
      total: 100,
    });
    const supplier_id = await insert('suppliers', {
      business_id,
      name: 'Molino',
      name_key: 'molino',
    });
    const receipt_id = await insert('stock_receipts', {
      business_id,
      store_id,
      supplier_id,
      ...amounts,
    });
    await insert('stock_receipt_lines', {
      business_id,
      receipt_id,
      item_id,
      quantity: 1,
      unit_cost: 100,
    });
    await insert('stock_levels', {
      business_id,
      store_id,
      item_id,
      quantity: 1,
    });
    await insert('appointments', {
      business_id,
      store_id,
      item_id,
      customer_id,
      starts_at: '2026-06-10T15:00:00Z',
      ends_at: '2026-06-10T16:00:00Z',
    });
    return business_id;
  });

beforeAll(async () => {
  postgres = await startPostgres();
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  own = await createTenant('Negocio A');
  await createTenant('Negocio B');
});

afterAll(async () => {
  await postgres?.container.stop();
});

describe('activity tables', () => {
  it('erp_app can only read them and erp_platform has no access', async () => {
    const { rows } = await postgres.as('postgres', (client) =>
      client.query(
        `SELECT table_name, grantee, string_agg(privilege_type, ',') AS privileges
           FROM information_schema.role_table_grants
          WHERE table_name = ANY ($1) AND grantee IN ('erp_app', 'erp_platform')
          GROUP BY 1, 2`,
        [TABLES],
      ),
    );
    expect(
      rows.sort((a, b) => a.table_name.localeCompare(b.table_name)),
    ).toEqual(
      TABLES.map((table_name) => ({
        table_name,
        grantee: 'erp_app',
        privileges: 'SELECT',
      })).sort((a, b) => a.table_name.localeCompare(b.table_name)),
    );
  });

  it.each(TABLES)('%s shows only the rows of the business', async (table) => {
    const owners = `SELECT business_id FROM ${table}`;
    await postgres.as('erp_app', async (client) => {
      expect((await client.query(owners)).rows).toEqual([]);
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.business_id', $1, true)", [
        own,
      ]);
      expect((await client.query(owners)).rows).toEqual([{ business_id: own }]);
      await client.query('ROLLBACK');
    });
  });
});
