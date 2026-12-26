import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
/**
 * El inicio de un local contra PostgreSQL real: los días son los del local, las
 * anuladas y los borradores no suman y cada quien ve lo de su rol, sus locales y
 * los módulos encendidos.
 */
import {
  BusinessApi,
  type TestBusiness,
} from '../../../test/support/business-api';
import { DashboardRepository } from './dashboard.repository';

let api: BusinessApi;
let business: TestBusiness;
let product: string;
let supplier: string;
let customer: string;

const insert = async (sql: string, params: unknown[]) =>
  (await api.sql<{ id: string }>(`${sql} RETURNING id`, params))[0]!.id;

async function sale(
  soldAt: string,
  total: number,
  { status = 'completed', storeId = business.storeId } = {},
) {
  const id = await insert(
    `INSERT INTO sales (business_id, store_id, sold_at, status, net, tax, total)
     VALUES ($1, $2, $3, $4, $5, 0, $5)`,
    [business.id, storeId, soldAt, status, total],
  );
  await api.sql(
    `INSERT INTO sale_lines (business_id, sale_id, item_id, name, unit, quantity,
       unit_price, tax_rate, total)
     VALUES ($1, $2, $3, 'Pan', 'unit', 2, $4, 0, $4)`,
    [business.id, id, product, total],
  );
}

const receipt = (confirmedAt: string | null, total: number) =>
  insert(
    `INSERT INTO stock_receipts (business_id, store_id, supplier_id, confirmed_at, net, tax, total)
     VALUES ($1, $2, $3, $4, $5, 0, $5)`,
    [business.id, business.storeId, supplier, confirmedAt, total],
  );

const setModules = (...enabled: string[]) =>
  api.sql(
    `INSERT INTO business_modules (business_id, module, enabled)
     SELECT $1, m, m = ANY ($2) FROM unnest(ARRAY['inventory', 'pos', 'agenda']) m
     ON CONFLICT (business_id, module) DO UPDATE SET enabled = excluded.enabled`,
    [business.id, enabled],
  );

const path = (suffix = '', storeId = business.storeId) =>
  `/businesses/${business.id}/stores/${storeId}/dashboard${suffix}`;

beforeAll(async () => {
  api = await BusinessApi.start();
  business = await api.createBusiness();
  product = await insert(
    `INSERT INTO catalog_items (business_id, kind, name, name_key, price, unit, min_stock, tracks_expiry)
     VALUES ($1, 'product', 'Pan', 'pan', 100, 'unit', 5, false)`,
    [business.id],
  );
  supplier = await insert(
    "INSERT INTO suppliers (business_id, name, name_key) VALUES ($1, 'Molino', 'molino')",
    [business.id],
  );
  customer = await insert(
    "INSERT INTO customers (business_id, name, name_key) VALUES ($1, 'Rosa', 'rosa')",
    [business.id],
  );
});

afterAll(async () => {
  await api?.stop();
});

describe('DashboardRepository', () => {
  const repository = new DashboardRepository();
  // Miércoles 10 de junio de 2026, 12:00 en Santiago (UTC-4).
  const moment = () => ({
    businessId: business.id,
    storeId: business.storeId,
    now: new Date('2026-06-10T16:00:00Z'),
  });

  beforeAll(async () => {
    // Hoy; las 00:30 locales ya son el 10 aunque el día empezó 04:00 UTC.
    await sale('2026-06-10T04:30:00Z', 1000);
    // El 9 a las 23:30 locales, que en UTC es el 10.
    await sale('2026-06-10T03:30:00Z', 200);
    // El primer día del período de 7 y el último del anterior.
    await sale('2026-06-04T04:00:00Z', 30);
    await sale('2026-06-03T15:00:00Z', 7);
    // El día 3 después de las 12:00: el período anterior todavía no llega ahí.
    await sale('2026-06-03T17:00:00Z', 5000);
    await sale('2026-06-10T15:00:00Z', 90_000, { status: 'voided' });
    await sale('2026-06-10T17:00:00Z', 90_000);
    await sale('2026-06-10T15:00:00Z', 90_000, {
      storeId: await api.createStore(business.id, 'Sucursal'),
    });
    await receipt('2026-06-08T14:00:00Z', 600);
    await receipt('2026-06-02T14:00:00Z', 400);
    await receipt(null, 90_000);
  });

  it('compares with the previous period up to this same time', async () => {
    const tx = api.unguardedTx();

    expect(await repository.salesTotals(tx, moment(), 7)).toEqual({
      total: 1230,
      previousTotal: 7,
      count: 3,
    });
    expect(await repository.purchaseTotals(tx, moment(), 7)).toEqual({
      total: 600,
      previousTotal: 400,
      count: 1,
    });
  });

  it('compares today with the same weekday, up to this same time', async () => {
    expect(await repository.salesToday(api.unguardedTx(), moment())).toEqual({
      total: 1000,
      previousTotal: 7,
      count: 1,
    });
  });

  it('gives each day of the store its amounts, empty days included', async () => {
    const buckets = await repository.buckets(api.unguardedTx(), moment(), 7, 1);

    expect(
      buckets.map((day) => [day.from, day.to, day.sales, day.purchases]),
    ).toEqual([
      ['2026-06-04', '2026-06-04', 30, 0],
      ['2026-06-05', '2026-06-05', 0, 0],
      ['2026-06-06', '2026-06-06', 0, 0],
      ['2026-06-07', '2026-06-07', 0, 0],
      ['2026-06-08', '2026-06-08', 0, 600],
      ['2026-06-09', '2026-06-09', 200, 0],
      ['2026-06-10', '2026-06-10', 1000, 0],
    ]);
  });

  it('compares each day with the same weekday, today up to this time', async () => {
    const at = { ...moment(), now: new Date('2026-06-11T16:00:00Z') };
    const buckets = await repository.buckets(api.unguardedTx(), at, 7, 1);

    // El 10 se compara con el 3 completo; el 11, con el 4 hasta las 12:00.
    expect(buckets.slice(-2).map((day) => day.previousSales)).toEqual([
      5007, 30,
    ]);
    const today = await repository.buckets(api.unguardedTx(), moment(), 7, 1);
    expect(today.at(-1)!.previousSales).toBe(7);
  });

  it('groups by weeks that end today', async () => {
    const buckets = await repository.buckets(
      api.unguardedTx(),
      moment(),
      91,
      7,
    );

    expect(buckets).toHaveLength(13);
    expect(buckets.slice(-2)).toEqual([
      {
        from: '2026-05-28',
        to: '2026-06-03',
        sales: 5007,
        salesCount: 2,
        previousSales: 0,
        purchases: 400,
        purchasesCount: 1,
      },
      {
        from: '2026-06-04',
        to: '2026-06-10',
        sales: 1230,
        salesCount: 3,
        // Sin la venta del día 3 posterior a esta hora.
        previousSales: 7,
        purchases: 600,
        purchasesCount: 1,
      },
    ]);
  });

  it('ranks items by amount', async () => {
    expect(await repository.topItems(api.unguardedTx(), moment(), 7)).toEqual([
      { itemId: product, name: 'Pan', unit: 'unit', quantity: 6, total: 1230 },
    ]);
  });
});

describe('GET …/dashboard', () => {
  beforeAll(async () => {
    await api.sql(
      'INSERT INTO stock_levels (business_id, store_id, item_id, quantity) VALUES ($1, $2, $3, 5)',
      [business.id, business.storeId, product],
    );
    await api.sql(
      `INSERT INTO customer_account_movements (business_id, customer_id, kind, amount)
       VALUES ($1, $2, 'charge', 5000), ($1, $2, 'payment', 2000)`,
      [business.id, customer],
    );
    await api.sql(
      `INSERT INTO appointments (business_id, store_id, item_id, customer_id, starts_at, ends_at, status)
       SELECT $1, $2, $3, $4, now(), now() + interval '30 minutes', s
       FROM unnest(ARRAY['booked', 'completed', 'cancelled', 'no_show']) s`,
      [business.id, business.storeId, product, customer],
    );
  });

  it.each([
    ['owner', { lowStock: 1, appointmentsToday: 2, creditOwed: 3000 }],
    ['cashier', { lowStock: null, appointmentsToday: null, creditOwed: 3000 }],
    [
      'stock',
      {
        salesToday: null,
        lowStock: 1,
        appointmentsToday: null,
        creditOwed: null,
      },
    ],
    [
      'professional',
      {
        salesToday: null,
        lowStock: null,
        appointmentsToday: null,
        creditOwed: null,
      },
    ],
  ])('shows %s only their figures', async (role, figures) => {
    await setModules('inventory', 'pos', 'agenda');
    const member = await api.signIn(
      await api.createMember(business.id, [role]),
    );

    const reply = await member.get(path());

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject(figures);
  });

  it('hides the figures of a module that is off', async () => {
    await setModules('agenda');
    const owner = await api.signIn(business.owner);

    expect((await owner.get(path())).body).toMatchObject({
      salesToday: null,
      lowStock: null,
      appointmentsToday: 2,
    });
  });
});

describe('GET …/dashboard/trade', () => {
  it('is for owners and managers of the store', async () => {
    const cashier = await api.signIn(
      await api.createMember(business.id, ['cashier']),
    );
    const other = await api.createStore(business.id, 'Otro local');
    const manager = await api.signIn(
      await api.createMember(business.id, ['manager'], [other]),
    );

    expect((await cashier.get(path('/trade?days=7'))).status).toBe(403);
    expect((await manager.get(path('/trade?days=7'))).status).toBe(404);
    expect((await manager.get(path('/trade?days=7', other))).status).toBe(200);
  });

  it('accepts only its periods', async () => {
    const owner = await api.signIn(business.owner);

    expect((await owner.get(path('/trade?days=8'))).status).toBe(400);
    expect((await owner.get(path('/trade'))).status).toBe(400);
    expect((await owner.get(path('/trade?days=7&by=month'))).status).toBe(400);
  });

  it('groups by day or by week, whatever the period', async () => {
    const owner = await api.signIn(business.owner);
    const count = async (query: string) =>
      (await owner.get(path(`/trade?${query}`))).body.buckets.length;

    expect(await count('days=91')).toBe(13);
    expect(await count('days=91&by=day')).toBe(91);
    expect(await count('days=28')).toBe(28);
    expect(await count('days=28&by=week')).toBe(4);
  });

  it('sends nothing of a module that is off', async () => {
    const owner = await api.signIn(business.owner);
    await receipt(new Date(Date.now() - 1000).toISOString(), 700);
    await sale(new Date(Date.now() - 1000).toISOString(), 900);

    await setModules('pos');
    const { body } = await owner.get(path('/trade?days=7'));
    expect(body.purchases).toBeNull();
    expect(body.sales).toMatchObject({ total: 900, count: 1 });
    expect(body.buckets.at(-1)).toMatchObject({
      sales: 900,
      purchases: 0,
      purchasesCount: 0,
    });

    await setModules('inventory');
    const { body: stockOnly } = await owner.get(path('/trade?days=7'));
    expect(stockOnly).toMatchObject({
      sales: null,
      purchases: { total: 700 },
      topItems: [],
    });
    expect(stockOnly.buckets.at(-1)).toMatchObject({
      sales: 0,
      salesCount: 0,
      previousSales: 0,
      purchases: 700,
    });
  });
});
