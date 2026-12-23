import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
/**
 * Stock, ventas, citas y clientes contra PostgreSQL real: cada consulta con sus
 * filtros, los días del local, y quién llega a cada una.
 */
import {
  BusinessApi,
  NO_SUCH_ID,
  type Browser,
  type TestBusiness,
} from './support/business-api';

let api: BusinessApi;
let business: TestBusiness;
let owner: Browser;
let rosa: string;

const insert = async (table: string, row: Record<string, unknown>) => {
  const columns = Object.keys(row);
  const rows = await api.sql<{ id: string }>(
    `INSERT INTO ${table} (business_id, ${columns.join(', ')})
     VALUES ($1, ${columns.map((_, index) => `$${index + 2}`).join(', ')})
     RETURNING *`,
    [business.id, ...Object.values(row)],
  );
  return rows[0]!.id;
};

async function product(
  name: string,
  quantity: number | null,
  fields: Record<string, unknown> = {},
) {
  const id = await insert('catalog_items', {
    kind: 'product',
    name,
    name_key: name.toLowerCase(),
    price: 1000,
    unit: 'unit',
    min_stock: 5,
    tracks_expiry: false,
    ...fields,
  });
  if (quantity !== null) {
    await insert('stock_levels', {
      store_id: business.storeId,
      item_id: id,
      quantity,
    });
  }
  return id;
}

const inStore = (suffix: string) =>
  `/businesses/${business.id}/stores/${business.storeId}/${suffix}`;
const names = (body: { items: { name: string }[] }) =>
  body.items.map((item) => item.name);

beforeAll(async () => {
  api = await BusinessApi.start();
  business = await api.createBusiness();
  await api.sql(
    `INSERT INTO business_modules (business_id, module, enabled)
     SELECT $1, m, true FROM unnest(ARRAY['inventory', 'pos', 'agenda']) m`,
    [business.id],
  );
  owner = await api.signIn(business.owner);
  rosa = await insert('customers', {
    name: 'Rosa',
    name_key: 'rosa',
    phone: '+56987654321',
    credit_limit: 50_000,
  });
});

afterAll(async () => {
  await api?.stop();
});

describe('GET …/inventory', () => {
  beforeAll(async () => {
    const milk = await product('Leche', 24, { cost: 700, sku: 'LAC-1' });
    await insert('item_barcodes', { item_id: milk, code: '7801234567894' });
    await product('Ñoquis', 5, { cost: 100 });
    await product('Queso', 1500, { unit: 'kg', min_stock: 500, cost: 6000 });
    await product('Oporto', -2, { cost: 900 });
    await product('Nuez', null);
    await product('Retirado', 1, { active: false });
  });

  it('lists active products in order, with their status', async () => {
    const { body } = await owner.get(inStore('inventory'));

    expect(
      body.items.map((row: { name: string; status: string }) => [
        row.name,
        row.status,
      ]),
    ).toEqual([
      ['Leche', 'ok'],
      ['Nuez', 'untracked'],
      ['Ñoquis', 'low'],
      ['Oporto', 'out'],
      ['Queso', 'ok'],
    ]);
    expect(body.items[0]).not.toHaveProperty('sortKey');
  });

  it.each([
    ['status=low', ['Ñoquis', 'Oporto']],
    ['status=out', ['Oporto']],
    ['q=lac-1', ['Leche']],
    ['q=7801234567894', ['Leche']],
    ['q=QUE', ['Queso']],
    ['q=nada', []],
    ['categoryId=none&status=untracked', ['Nuez']],
  ])('filters by %s', async (query, expected) => {
    expect(
      names((await owner.get(inStore(`inventory?${query}`))).body),
    ).toEqual(expected);
  });

  it('continues after the cursor', async () => {
    const first = (await owner.get(inStore('inventory?limit=3'))).body;
    const next = (
      await owner.get(inStore(`inventory?limit=3&cursor=${first.nextCursor}`))
    ).body;

    expect([...names(first), ...names(next)]).toEqual([
      'Leche',
      'Nuez',
      'Ñoquis',
      'Oporto',
      'Queso',
    ]);
    expect(next.nextCursor).toBeNull();
  });

  it('values the stock by weight and ignores negatives', async () => {
    // 24 × 700 + 5 × 100 + 1,5 kg × 6000.
    expect((await owner.get(inStore('inventory/summary'))).body).toEqual({
      products: 5,
      low: 2,
      out: 1,
      value: 26_300,
    });
  });
});

describe('GET …/sales', () => {
  beforeAll(async () => {
    const bread = await product('Pan', 50);
    const sale = async (sold_at: string, total: number, extra = {}) => {
      const sale_id = await insert('sales', {
        store_id: business.storeId,
        sold_at,
        net: total,
        tax: 0,
        total,
        ...extra,
      });
      await insert('sale_lines', {
        sale_id,
        item_id: bread,
        name: 'Pan',
        unit: 'unit',
        quantity: 2,
        unit_price: total / 2,
        tax_rate: 0,
        total,
      });
    };
    // El 9 de junio va de 04:00 a 04:00 UTC en Santiago.
    await sale('2026-06-09T04:00:00Z', 100, { customer_id: rosa });
    await sale('2026-06-10T03:59:00Z', 200);
    await sale('2026-06-09T15:00:00Z', 5000, { status: 'voided' });
    await sale('2026-06-10T04:00:00Z', 9000);
  });

  it('gives the day of the store, newest first, and never sums voided ones', async () => {
    const { body } = await owner.get(inStore('sales?date=2026-06-09&limit=2'));

    expect(body).toMatchObject({
      date: '2026-06-09',
      count: 2,
      total: 300,
      voided: 1,
      items: [
        { total: 200, status: 'completed', customerName: null },
        { total: 5000, status: 'voided' },
      ],
    });
    const next = (
      await owner.get(
        inStore(`sales?date=2026-06-09&limit=2&cursor=${body.nextCursor}`),
      )
    ).body;
    expect(next).toMatchObject({
      nextCursor: null,
      items: [
        {
          total: 100,
          customerName: 'Rosa',
          lines: [{ name: 'Pan', quantity: 2, unitPrice: 50, total: 100 }],
        },
      ],
    });
  });

  it('rejects days that have not happened', async () => {
    const reply = await owner.get(inStore('sales?date=2999-01-01'));
    expect([reply.status, reply.body.code]).toEqual([400, 'FUTURE_DATE']);
  });
});

describe('GET …/appointments', () => {
  it('gives the appointments that start on those days of the store', async () => {
    const haircut = await insert('catalog_items', {
      kind: 'service',
      name: 'Corte',
      name_key: 'corte',
      price: 9000,
      duration_minutes: 60,
      buffer_before_minutes: 0,
      buffer_after_minutes: 0,
      requires_deposit: false,
    });
    for (const day of ['09T03:30', '09T15:00', '10T02:00', '10T15:00']) {
      const starts_at = `2026-06-${day}:00Z`;
      await insert('appointments', {
        store_id: business.storeId,
        item_id: haircut,
        customer_id: rosa,
        starts_at,
        ends_at: new Date(Date.parse(starts_at) + 3_600_000),
      });
    }

    const { body } = await owner.get(
      inStore('appointments?from=2026-06-09&days=1'),
    );

    expect(body).toHaveLength(2);
    expect(body[0]).toMatchObject({
      startsAt: '2026-06-09T15:00:00.000Z',
      service: { name: 'Corte', price: 9000 },
      customer: { name: 'Rosa', phone: '+56987654321' },
    });
    expect(
      (await owner.get(inStore('appointments?from=2026-06-09&days=8'))).status,
    ).toBe(400);
  });
});

describe('GET …/customers', () => {
  const path = (suffix = '') => `/businesses/${business.id}/customers${suffix}`;

  beforeAll(async () => {
    await insert('customers', { name: 'Ana', name_key: 'ana' });
    const charge = (kind: string, amount: number) =>
      insert('customer_account_movements', { customer_id: rosa, kind, amount });
    await charge('charge', 12_000);
    await charge('payment', 5000);
  });

  it.each([
    ['', ['Ana', 'Rosa']],
    ['?q=ros', ['Rosa']],
    ['?q=9 8765 4321', ['Rosa']],
    ['?filter=credit', ['Rosa']],
    ['?filter=debt&q=ana', []],
  ])('lists %s', async (query, expected) => {
    expect(names((await owner.get(path(query))).body)).toEqual(expected);
  });

  it('computes the balance from the ledger', async () => {
    const { body } = await owner.get(path(`/${rosa}`));

    expect(body).toMatchObject({ balance: 7000, creditLimit: 50_000 });
    expect(body.movements).toHaveLength(2);
    expect((await owner.get(path('/summary'))).body).toEqual({
      customers: 2,
      debtors: 1,
      owed: 7000,
    });
    expect((await owner.get(path(`/${NO_SUCH_ID}`))).status).toBe(404);
    expect((await owner.get(path('/otro'))).status).toBe(404);
  });
});

describe('who reaches each list', () => {
  it.each([
    ['cashier', [403, 200, 403, 200]],
    ['stock', [200, 403, 403, 403]],
    ['reception', [403, 403, 200, 200]],
    // Solo vería la suya, y las citas todavía no tienen profesional.
    ['professional', [403, 403, 403, 403]],
  ])('%s', async (role, statuses) => {
    const member = await api.signIn(
      await api.createMember(business.id, [role]),
    );
    const replies = await Promise.all(
      [
        inStore('inventory'),
        inStore('sales'),
        inStore('appointments?from=2026-06-09&days=1'),
        `/businesses/${business.id}/customers`,
      ].map((path) => member.get(path)),
    );
    expect(replies.map((reply) => reply.status)).toEqual(statuses);
  });

  it('hides the business from other tenants', async () => {
    const stranger = await api.signIn((await api.createBusiness()).owner);
    for (const path of [
      inStore('inventory'),
      inStore('sales'),
      inStore('appointments?from=2026-06-09&days=1'),
      `/businesses/${business.id}/customers/${rosa}`,
    ]) {
      expect((await stranger.get(path)).status).toBe(404);
    }
  });
});
