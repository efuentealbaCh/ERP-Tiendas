/**
 * El catálogo (diseño de la fase 2, secciones 5, 8, 9 y 11), por HTTP contra
 * PostgreSQL y Valkey reales. El aislamiento entre negocios de cada ruta está
 * en `test/isolation.int-spec.ts`; aquí, sus reglas propias.
 */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import {
  BusinessApi,
  type Browser,
  type Reply,
  type TestBusiness,
} from '../../../test/support/business-api';

let api: BusinessApi;

beforeAll(async () => {
  api = await BusinessApi.start();
});

afterAll(async () => {
  await api?.stop();
});

const catalog = (business: { id: string }) =>
  `/businesses/${business.id}/catalog`;
const storeCatalog = (business: TestBusiness, storeId = business.storeId) =>
  `/businesses/${business.id}/stores/${storeId}/catalog`;

const product = (changes: Record<string, unknown> = {}) => ({
  kind: 'product',
  name: 'Pan amasado',
  price: 1990,
  ...changes,
});

const service = (changes: Record<string, unknown> = {}) => ({
  kind: 'service',
  name: 'Manicure',
  price: 15000,
  durationMinutes: 45,
  ...changes,
});

const lockBusiness = (businessId: string) => () =>
  api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [businessId]);

async function created(reply: Promise<Reply>) {
  const { status, body } = await reply;
  if (status !== 201) {
    throw new Error(`Expected 201, got ${status}: ${JSON.stringify(body)}`);
  }
  return body;
}

/** Recorre todas las páginas del listado con `limit` filas cada una. */
async function allPages(client: Browser, path: string, limit: number) {
  const names: string[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: String(limit), active: 'all' });
    if (cursor) query.set('cursor', cursor);
    const reply = await client.get(`${path}?${query}`);
    expect(reply.status).toBe(200);
    names.push(...reply.body.items.map((item: { name: string }) => item.name));
    cursor = reply.body.nextCursor;
  } while (cursor);
  return names;
}

const priceHistoryOf = (businessId: string) =>
  api.sql(
    `SELECT kind, store_id, price, tax_rate, cost, actor_name
     FROM price_history WHERE business_id = $1 ORDER BY changed_at, id`,
    [businessId],
  );

describe('who changes the catalog', () => {
  it.each(['cashier', 'stock', 'reception', 'professional'])(
    'refuses a %s with 403',
    async (role) => {
      const business = await api.createBusiness();
      const member = await api.createMember(business.id, [role]);
      const client = await api.signIn(member);

      for (const [path, body] of [
        [`${catalog(business)}/categories`, { name: 'Bebidas' }],
        [`${catalog(business)}/items`, product()],
      ] as const) {
        const reply = await client.post(path, body);
        expect(reply.status).toBe(403);
        expect(reply.body.code).toBe('FORBIDDEN_ROLE');
      }
    },
  );

  it('lets a manager of every store change it, but not one limited to some (D3)', async () => {
    const business = await api.createBusiness();
    const full = await api.createMember(business.id, ['manager']);
    const limited = await api.createMember(
      business.id,
      ['manager'],
      [business.storeId],
    );

    const byFull = await (
      await api.signIn(full)
    ).post(`${catalog(business)}/items`, product());
    const byLimited = await (
      await api.signIn(limited)
    ).post(`${catalog(business)}/items`, product({ name: 'Hallulla' }));

    expect(byFull.status).toBe(201);
    expect(byLimited.status).toBe(403);
    expect(byLimited.body.code).toBe('FORBIDDEN_ROLE');
  });

  it('lets an owner change it with their PIN on another person’s device, and records them (D4)', async () => {
    const business = await api.createBusiness();
    const device = await api.createMember(business.id, ['cashier'], [], 'Caja');
    const client = await api.signIn(device);
    await api.setActingCashier(
      device.id,
      business.id,
      business.storeId,
      business.owner.membershipId,
    );

    const item = await created(
      client.post(`${catalog(business)}/items`, product()),
    );
    const edited = await client.patch(`${catalog(business)}/items/${item.id}`, {
      price: 2190,
      revision: 1,
    });

    expect(edited.status).toBe(200);
    const entries = await api.auditOf(business.id);
    expect(entries.map((entry) => entry.action)).toEqual([
      'catalog_item.created',
      'catalog_item.price_changed',
    ]);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        actor_user_id: business.owner.id,
        actor_name: 'Dueña',
        acting_store_id: business.storeId,
        store_id: null,
      });
    }
  });

  it('decides with the PIN’s roles, not with the account on the device (D4)', async () => {
    const business = await api.createBusiness();
    const limited = await api.createMember(
      business.id,
      ['manager'],
      [business.storeId],
    );
    const cashier = await api.createMember(business.id, ['cashier']);
    const owner = await api.signIn(business.owner);

    for (const member of [limited, cashier]) {
      await api.setActingCashier(
        business.owner.id,
        business.id,
        business.storeId,
        member.membershipId,
      );
      const reply = await owner.post(`${catalog(business)}/items`, product());
      expect(reply.status).toBe(403);
      expect(reply.body.code).toBe('FORBIDDEN_ROLE');
    }
    expect(await api.auditOf(business.id)).toEqual([]);
  });

  it('keeps a suspended business read-only', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    await created(owner.post(`${catalog(business)}/items`, product()));
    await api.sql("UPDATE businesses SET status = 'suspended' WHERE id = $1", [
      business.id,
    ]);

    const write = await owner.post(`${catalog(business)}/categories`, {
      name: 'Bebidas',
    });
    const read = await owner.get(`${catalog(business)}/items`);

    expect(write.status).toBe(403);
    expect(write.body.code).toBe('BUSINESS_SUSPENDED');
    expect(read.status).toBe(200);
    expect(read.body.items).toHaveLength(1);
  });

  it('sends cost only to roles that may see it (R9)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, product({ cost: 1200 })),
    );
    const cashier = await api.signIn(
      await api.createMember(business.id, ['cashier']),
    );
    const stock = await api.signIn(
      await api.createMember(business.id, ['stock']),
    );

    const forCashier = await cashier.get(
      `${catalog(business)}/items/${item.id}`,
    );
    const listed = await cashier.get(`${catalog(business)}/items`);
    const forStock = await stock.get(`${catalog(business)}/items/${item.id}`);

    expect(item.cost).toBe(1200);
    expect(forCashier.status).toBe(200);
    expect('cost' in forCashier.body).toBe(false);
    expect('cost' in listed.body.items[0]).toBe(false);
    expect(forStock.body.cost).toBe(1200);
  });
});

describe('categories', () => {
  it('creates, lists in order with ñ and counts their items (D10)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    for (const name of ['Ofertas', 'Ñoños', 'Nueces', 'Abarrotes']) {
      await created(owner.post(`${catalog(business)}/categories`, { name }));
    }
    const list = await owner.get(`${catalog(business)}/categories`);
    const nuts = list.body.find((c: { name: string }) => c.name === 'Nueces');
    await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ categoryId: nuts.id }),
      ),
    );

    const again = await owner.get(`${catalog(business)}/categories`);

    expect(again.body.map((c: { name: string }) => c.name)).toEqual([
      'Abarrotes',
      'Nueces',
      'Ñoños',
      'Ofertas',
    ]);
    expect(again.body[1]).toEqual({
      id: nuts.id,
      name: 'Nueces',
      active: true,
      revision: 1,
      itemCount: 1,
    });
  });

  it('refuses a repeated name, whatever its case, accents or spaces', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    await created(
      owner.post(`${catalog(business)}/categories`, { name: 'Lácteos' }),
    );

    const reply = await owner.post(`${catalog(business)}/categories`, {
      name: '  LACTEOS ',
    });

    expect(reply.status).toBe(409);
    expect(reply.body.code).toBe('CATEGORY_NAME_TAKEN');
  });

  it('deactivates a category, keeps its items and closes it to new ones (D13)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const category = await created(
      owner.post(`${catalog(business)}/categories`, { name: 'Bebidas' }),
    );
    const item = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Bebida', categoryId: category.id }),
      ),
    );

    const off = await owner.patch(
      `${catalog(business)}/categories/${category.id}`,
      { active: false, revision: 1 },
    );
    const kept = await owner.get(`${catalog(business)}/items/${item.id}`);
    const another = await owner.post(
      `${catalog(business)}/items`,
      product({ name: 'Jugo', categoryId: category.id }),
    );

    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({
      active: false,
      revision: 2,
      itemCount: 1,
    });
    expect(kept.body).toMatchObject({ categoryId: category.id, active: true });
    expect(another.status).toBe(409);
    expect(another.body.code).toBe('CATEGORY_INACTIVE');
    const [, , deactivated] = await api.auditOf(business.id);
    expect(deactivated).toMatchObject({
      action: 'category.deactivated',
      entity: 'category',
      entity_id: category.id,
      before: { active: true },
      after: { active: false },
    });
  });

  it('answers an old revision with 409 and a call without changes with the same revision', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const category = await created(
      owner.post(`${catalog(business)}/categories`, { name: 'Bebidas' }),
    );
    const path = `${catalog(business)}/categories/${category.id}`;
    await owner.patch(path, { name: 'Jugos', revision: 1 });

    const stale = await owner.patch(path, { name: 'Aguas', revision: 1 });
    const same = await owner.patch(path, { name: 'Jugos', revision: 2 });

    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      code: 'CATEGORY_CHANGED',
      details: { currentRevision: 2 },
    });
    expect(same.status).toBe(200);
    expect(same.body.revision).toBe(2);
    expect(await api.auditOf(business.id)).toHaveLength(2);
  });
});

describe('creating and editing items', () => {
  it('creates a product with its defaults, its price history and its audit entry', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const item = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ sku: ' pan-01 ', cost: 900, barcodes: ['7801234567894'] }),
      ),
    );

    expect(item).toEqual({
      id: expect.any(String),
      kind: 'product',
      name: 'Pan amasado',
      categoryId: null,
      price: 1990,
      taxRate: 19,
      currency: 'CLP',
      active: true,
      photo: null,
      revision: 1,
      sku: 'PAN-01',
      unit: 'unit',
      minStock: 0,
      tracksExpiry: false,
      barcodes: ['7801234567894'],
      cost: 900,
    });
    expect(await priceHistoryOf(business.id)).toEqual([
      {
        kind: 'catalog',
        store_id: null,
        price: 1990,
        tax_rate: 19,
        cost: 900,
        actor_name: 'Dueña',
      },
    ]);
    const [entry] = await api.auditOf(business.id);
    expect(entry).toMatchObject({
      action: 'catalog_item.created',
      entity: 'catalog_item',
      entity_id: item.id,
      store_id: null,
      acting_store_id: null,
      before: null,
      after: {
        kind: 'product',
        name: 'Pan amasado',
        price: 1990,
        cost: 900,
        sku: 'PAN-01',
        barcodes: ['7801234567894'],
        hasPhoto: false,
      },
    });
  });

  it('creates a service priced on request, but not a product without a price', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const quoted = await owner.post(
      `${catalog(business)}/items`,
      service({ name: 'Tatuaje', price: null }),
    );
    const unpriced = await owner.post(
      `${catalog(business)}/items`,
      product({ price: null }),
    );
    const withCodes = await owner.post(
      `${catalog(business)}/items`,
      service({ barcodes: ['7801234567894'] }),
    );
    const unknown = await owner.post(
      `${catalog(business)}/items`,
      product({ restrictedSale: true }),
    );

    expect(quoted.status).toBe(201);
    expect(quoted.body).toMatchObject({
      kind: 'service',
      price: null,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      requiresDeposit: false,
    });
    expect('barcodes' in quoted.body).toBe(false);
    for (const reply of [unpriced, withCodes, unknown]) {
      expect(reply.status).toBe(400);
      expect(reply.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('refuses repeated names per category and kind, keeping ñ apart from n (D7)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const bakery = await created(
      owner.post(`${catalog(business)}/categories`, { name: 'Panadería' }),
    );
    const items = `${catalog(business)}/items`;
    await created(owner.post(items, product({ name: 'Pan Amasado' })));
    await created(owner.post(items, product({ name: 'Peña' })));

    const statuses = async (bodies: object[]) =>
      Promise.all(
        bodies.map(async (body) => (await owner.post(items, body)).status),
      );

    expect(
      await statuses([
        product({ name: ' pan  amasado ' }),
        product({ name: 'Pán amasado' }),
      ]),
    ).toEqual([409, 409]);
    expect(
      await statuses([
        product({ name: 'Pena' }),
        product({ name: 'Pan Amasado', categoryId: bakery.id }),
        service({ name: 'Pan Amasado' }),
      ]),
    ).toEqual([201, 201, 201]);
    const repeated = await owner.post(items, service({ name: 'pan amasado' }));
    expect(repeated.body.code).toBe('SERVICE_NAME_TAKEN');
  });

  it('refuses another item’s sku, naming it', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const first = await created(
      owner.post(`${catalog(business)}/items`, product({ sku: 'ABC-1' })),
    );
    const second = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Hallulla', sku: 'XYZ' }),
      ),
    );

    const reply = await owner.patch(`${catalog(business)}/items/${second.id}`, {
      sku: 'abc-1',
      revision: 1,
    });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'SKU_TAKEN',
      details: { itemId: first.id },
    });
  });

  it('writes price history only when price, tax or cost change, with one audit entry each (D22)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, product({ cost: 900 })),
    );
    const path = `${catalog(business)}/items/${item.id}`;

    const renamed = await owner.patch(path, {
      name: 'Pan de campo',
      revision: 1,
    });
    const repriced = await owner.patch(path, { cost: null, revision: 2 });
    const exempt = await owner.patch(path, { taxRate: 0, revision: 3 });
    const off = await owner.patch(path, {
      active: false,
      price: 2500,
      revision: 4,
    });

    expect(
      [renamed, repriced, exempt, off].map((reply) => reply.status),
    ).toEqual([200, 200, 200, 200]);
    expect(off.body).toMatchObject({ active: false, price: 2500, revision: 5 });
    expect(await priceHistoryOf(business.id)).toEqual([
      expect.objectContaining({ price: 1990, tax_rate: 19, cost: 900 }),
      expect.objectContaining({ price: 1990, tax_rate: 19, cost: null }),
      expect.objectContaining({ price: 1990, tax_rate: 0, cost: null }),
      expect.objectContaining({ price: 2500, tax_rate: 0, cost: null }),
    ]);
    const entries = await api.auditOf(business.id);
    expect(
      entries.map((entry) => [entry.action, entry.before, entry.after]),
    ).toEqual([
      ['catalog_item.created', null, expect.any(Object)],
      [
        'catalog_item.updated',
        { name: 'Pan amasado' },
        { name: 'Pan de campo' },
      ],
      ['catalog_item.price_changed', { cost: 900 }, { cost: null }],
      ['catalog_item.price_changed', { taxRate: 19 }, { taxRate: 0 }],
      [
        'catalog_item.deactivated',
        { active: true, price: 1990 },
        { active: false, price: 2500 },
      ],
    ]);
  });

  it('answers an old revision with 409, and a call without changes without a new revision or entry', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ barcodes: ['7801234567894'] }),
      ),
    );
    const path = `${catalog(business)}/items/${item.id}`;
    await owner.patch(path, { price: 2000, revision: 1 });

    const stale = await owner.patch(path, { price: 2100, revision: 1 });
    const same = await owner.patch(path, {
      name: 'Pan amasado',
      price: 2000,
      barcodes: ['7801234567894'],
      revision: 2,
    });

    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      code: 'ITEM_CHANGED',
      details: { currentRevision: 2 },
    });
    expect(same.status).toBe(200);
    expect(same.body.revision).toBe(2);
    expect(await api.auditOf(business.id)).toHaveLength(2);
  });

  it('refuses a body that does not fit the saved kind', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, service()),
    );

    const reply = await owner.patch(`${catalog(business)}/items/${item.id}`, {
      sku: 'SRV',
      revision: 1,
    });

    expect(reply.status).toBe(400);
    expect(reply.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('barcodes', () => {
  it('creates nothing when one of the codes belongs to another product', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const other = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Otro', barcodes: ['7802820005455'] }),
      ),
    );

    const reply = await owner.post(
      `${catalog(business)}/items`,
      product({ barcodes: ['7801234567894', '96385074', '7802820005455'] }),
    );

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'BARCODE_TAKEN',
      details: { barcode: '7802820005455', index: 2, itemId: other.id },
    });
    const [counts] = await api.sql<{ items: number; codes: number }>(
      `SELECT (SELECT count(*)::int FROM catalog_items WHERE business_id = $1) AS items,
              (SELECT count(*)::int FROM item_barcodes WHERE business_id = $1) AS codes`,
      [business.id],
    );
    expect(counts).toEqual({ items: 1, codes: 1 });
  });

  it('treats a UPC-A and its EAN-13 as the same code (R11)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const both = await owner.post(
      `${catalog(business)}/items`,
      product({ barcodes: ['036000291452', '0036000291452'] }),
    );
    await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ barcodes: ['0036000291452'] }),
      ),
    );

    const again = await owner.post(
      `${catalog(business)}/items`,
      product({ name: 'Otro', barcodes: ['036000291452'] }),
    );

    expect(both.status).toBe(400);
    expect(both.body.details.fields).toEqual([
      { path: 'barcodes.1', message: expect.any(String) },
    ]);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('BARCODE_TAKEN');
  });

  it('treats a UPC-E that is also a valid EAN-8 and its UPC-A as the same code (R11)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    // 01234565 passes the EAN-8 check and is the UPC-E of 012345000065.
    const first = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ barcodes: ['01234565'] }),
      ),
    );

    const again = await owner.post(
      `${catalog(business)}/items`,
      product({ name: 'Otro', barcodes: ['012345000065'] }),
    );
    const found = await owner.get(`${catalog(business)}/items?q=012345000065`);

    expect(again.status).toBe(409);
    expect(again.body.code).toBe('BARCODE_TAKEN');
    expect(found.body.items.map((item: { id: string }) => item.id)).toEqual([
      first.id,
    ]);
  });

  it('frees a code removed from a product', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const first = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ barcodes: ['7801234567894', '96385074'] }),
      ),
    );

    const removed = await owner.patch(
      `${catalog(business)}/items/${first.id}`,
      {
        barcodes: ['96385074'],
        revision: 1,
      },
    );
    const reused = await owner.post(
      `${catalog(business)}/items`,
      product({ name: 'Otro', barcodes: ['7801234567894'] }),
    );

    expect(removed.body).toMatchObject({ barcodes: ['96385074'], revision: 2 });
    expect(reused.status).toBe(201);
    const [, changed] = await api.auditOf(business.id);
    expect(changed).toMatchObject({
      action: 'catalog_item.updated',
      before: { barcodes: ['7801234567894', '96385074'] },
      after: { barcodes: ['96385074'] },
    });
  });
});

describe('the list', () => {
  it('orders by name with ñ between n and o and pages without gaps (D10)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const other = await created(
      owner.post(`${catalog(business)}/categories`, { name: 'Otra' }),
    );
    const names = ['Zapallo', 'Ñoqui', 'Oca', 'Nube', 'Ñandú', 'N', 'Pena'];
    for (const name of names) {
      await created(
        owner.post(`${catalog(business)}/items`, product({ name })),
      );
    }
    await created(
      owner.post(`${catalog(business)}/items`, service({ name: 'Peña' })),
    );
    await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Pena', categoryId: other.id }),
      ),
    );

    const expected = [
      'N',
      'Nube',
      'Ñandú',
      'Ñoqui',
      'Oca',
      'Pena',
      'Pena',
      'Peña',
      'Zapallo',
    ];
    for (const limit of [1, 2, 4, 100]) {
      expect(
        await allPages(owner, `${catalog(business)}/items`, limit),
      ).toEqual(expected);
    }
  });

  it('searches by name, sku or code, with % _ and \\ as plain characters (R12)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    for (const body of [
      product({ name: 'Descuento 50%' }),
      product({ name: 'Descuento 500' }),
      product({ name: 'Pan_integral', sku: 'PI-7' }),
      product({ name: 'Pan integral' }),
      product({ name: 'Barra \\ doble' }),
      product({ name: 'Leche', barcodes: ['0036000291452'] }),
    ]) {
      await created(owner.post(`${catalog(business)}/items`, body));
    }
    const search = async (query: Record<string, string>) => {
      const reply = await owner.get(
        `${catalog(business)}/items?${new URLSearchParams(query)}`,
      );
      expect(reply.status).toBe(200);
      return reply.body.items.map((item: { name: string }) => item.name);
    };

    expect(await search({ q: '50%' })).toEqual(['Descuento 50%']);
    expect(await search({ q: '_' })).toEqual(['Pan_integral']);
    expect(await search({ q: '\\' })).toEqual(['Barra \\ doble']);
    expect(await search({ q: 'pi-7' })).toEqual(['Pan_integral']);
    expect(await search({ q: 'PAN INTEGRAL' })).toEqual(['Pan integral']);
    expect(await search({ q: '036000291452' })).toEqual(['Leche']);
    expect(await search({ barcode: '036000291452' })).toEqual(['Leche']);
    expect(await search({ barcode: '1234' })).toEqual([]);
  });

  it('filters by kind, category, none and state', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const drinks = await created(
      owner.post(`${catalog(business)}/categories`, { name: 'Bebidas' }),
    );
    const juice = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Jugo', categoryId: drinks.id }),
      ),
    );
    await created(owner.post(`${catalog(business)}/items`, product()));
    await created(owner.post(`${catalog(business)}/items`, service()));
    await owner.patch(`${catalog(business)}/items/${juice.id}`, {
      active: false,
      revision: 1,
    });
    const names = async (query: Record<string, string>) =>
      (
        await owner.get(
          `${catalog(business)}/items?${new URLSearchParams(query)}`,
        )
      ).body.items.map((item: { name: string }) => item.name);

    expect(await names({})).toEqual(['Manicure', 'Pan amasado']);
    expect(await names({ active: 'false' })).toEqual(['Jugo']);
    expect(await names({ active: 'all', categoryId: drinks.id })).toEqual([
      'Jugo',
    ]);
    expect(await names({ categoryId: 'none', kind: 'product' })).toEqual([
      'Pan amasado',
    ]);
    expect(await names({ kind: 'service' })).toEqual(['Manicure']);
  });

  it('refuses a long search, a big page and a cursor it did not make (R12)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const queries: Record<string, string>[] = [
      { q: 'a'.repeat(101) },
      { limit: '101' },
      { cursor: 'no-es-un-cursor' },
      { cursor: Buffer.from('["x","1"]').toString('base64url') },
    ];
    for (const query of queries) {
      const reply = await owner.get(
        `${catalog(business)}/items?${new URLSearchParams(query)}`,
      );
      expect(reply.status).toBe(400);
      expect(reply.body.code).toBe('VALIDATION_FAILED');
    }
  });
});

describe('store prices', () => {
  it('sets a store price without a new revision, and removes it (D22)', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, product()),
    );
    const price = `${storeCatalog(business)}/items/${item.id}/price`;

    const set = await owner.put(price, { price: 1790 });
    const same = await owner.put(price, { price: 1790 });
    const inStore = await owner.get(`${storeCatalog(business)}/items`);
    const general = await owner.get(`${catalog(business)}/items`);
    const detail = await owner.get(`${catalog(business)}/items/${item.id}`);
    const removed = await owner.delete(price);
    const again = await owner.delete(price);
    const back = await owner.get(`${storeCatalog(business)}/items`);

    expect(set.status).toBe(200);
    expect(set.body).toEqual({
      storeId: business.storeId,
      itemId: item.id,
      price: 1790,
      currency: 'CLP',
    });
    expect(same.status).toBe(200);
    expect(inStore.body.items[0]).toMatchObject({
      price: 1990,
      effectivePrice: 1790,
      priceSource: 'store',
      revision: 1,
    });
    expect(general.body.items[0]).toMatchObject({
      effectivePrice: 1990,
      priceSource: 'catalog',
    });
    expect(detail.body.storePrices).toEqual([set.body]);
    expect([removed.status, again.status]).toEqual([204, 204]);
    expect(back.body.items[0]).toMatchObject({
      effectivePrice: 1990,
      priceSource: 'catalog',
    });
    expect((await priceHistoryOf(business.id)).slice(1)).toEqual([
      expect.objectContaining({
        kind: 'store_set',
        store_id: business.storeId,
        price: 1790,
      }),
      expect.objectContaining({
        kind: 'store_removed',
        store_id: business.storeId,
        price: null,
      }),
    ]);
    const entries = (await api.auditOf(business.id)).slice(1);
    expect(entries).toMatchObject([
      {
        action: 'store_price.set',
        entity: 'store_price',
        entity_id: item.id,
        store_id: business.storeId,
        before: null,
        after: { itemId: item.id, price: 1790 },
      },
      {
        action: 'store_price.removed',
        store_id: business.storeId,
        before: { itemId: item.id, price: 1790 },
        after: null,
      },
    ]);
  });

  it('lets a manager limited to a store price only that store (R2)', async () => {
    const business = await api.createBusiness();
    const north = await api.createStore(business.id, 'Norte');
    const closed = await api.createStore(business.id, 'Cerrado', false);
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, product()),
    );
    await owner.put(`${storeCatalog(business, north)}/items/${item.id}/price`, {
      price: 2000,
    });
    const limited = await api.signIn(
      await api.createMember(business.id, ['manager'], [business.storeId]),
    );
    const priceAt = (storeId: string) =>
      limited.put(`${storeCatalog(business, storeId)}/items/${item.id}/price`, {
        price: 1500,
      });

    const own = await priceAt(business.storeId);
    const other = await priceAt(north);
    const detail = await limited.get(`${catalog(business)}/items/${item.id}`);
    await api.sql(
      `UPDATE memberships SET store_ids = $2 WHERE business_id = $1
         AND roles = '{manager}'`,
      [business.id, [business.storeId, closed]],
    );
    const inactive = await priceAt(closed);

    expect(own.status).toBe(200);
    expect(other.status).toBe(404);
    expect(other.body.code).toBe('STORE_NOT_FOUND');
    expect(detail.body.storePrices).toEqual([own.body]);
    expect(inactive.status).toBe(409);
    expect(inactive.body.code).toBe('STORE_INACTIVE');
  });

  it('lets a manager with their PIN price only the device’s store (D4)', async () => {
    const business = await api.createBusiness();
    const north = await api.createStore(business.id, 'Norte');
    const manager = await api.createMember(business.id, ['manager']);
    const device = await api.createMember(business.id, ['cashier'], [], 'Caja');
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, product()),
    );
    const client = await api.signIn(device);
    await api.setActingCashier(
      device.id,
      business.id,
      business.storeId,
      manager.membershipId,
    );
    const priceAt = (storeId: string) =>
      client.put(`${storeCatalog(business, storeId)}/items/${item.id}/price`, {
        price: 1500,
      });

    const here = await priceAt(business.storeId);
    const there = await priceAt(north);

    expect(here.status).toBe(200);
    expect(there.status).toBe(404);
    expect(there.body.code).toBe('STORE_NOT_FOUND');
    const [, entry] = await api.auditOf(business.id);
    expect(entry).toMatchObject({
      action: 'store_price.set',
      actor_user_id: manager.id,
      acting_store_id: business.storeId,
    });
  });
});

describe('lookup by code', () => {
  it('finds a product by any form of its code, by sku, and its store price', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const milk = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Leche', barcodes: ['0036000291452'], sku: 'LE-1' }),
      ),
    );
    const weighed = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'Queso', barcodes: ['2000000000008'] }),
      ),
    );
    await owner.put(`${storeCatalog(business)}/items/${milk.id}/price`, {
      price: 990,
    });
    const lookup = (code: string) =>
      owner.get(
        `${storeCatalog(business)}/lookup?${new URLSearchParams({ code })}`,
      );

    const replies = await Promise.all(
      ['036000291452', '0036000291452', ' le-1 '].map(lookup),
    );
    const cheese = await lookup('2000000000008');

    for (const reply of replies) {
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({
        item: { id: milk.id, kind: 'product' },
        price: 990,
        priceSource: 'store',
      });
    }
    expect(cheese.body).toMatchObject({
      item: { id: weighed.id },
      price: 1990,
      priceSource: 'catalog',
    });
  });

  it('answers 404 to an invalid, unknown or foreign code, and returns an inactive product', async () => {
    const business = await api.createBusiness();
    const other = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const theirs = await api.signIn(other.owner);
    await created(
      theirs.post(
        `${catalog(other)}/items`,
        product({ barcodes: ['96385074'] }),
      ),
    );
    const item = await created(
      owner.post(
        `${catalog(business)}/items`,
        product({ barcodes: ['7801234567894'] }),
      ),
    );
    await owner.patch(`${catalog(business)}/items/${item.id}`, {
      active: false,
      revision: 1,
    });
    const lookup = (code: string) =>
      owner.get(
        `${storeCatalog(business)}/lookup?${new URLSearchParams({ code })}`,
      );

    for (const code of ['7801234567890', '7802820005455', '96385074']) {
      const reply = await lookup(code);
      expect(reply.status).toBe(404);
      expect(reply.body.code).toBe('ITEM_NOT_FOUND');
    }
    const inactive = await lookup('7801234567894');
    expect(inactive.status).toBe(200);
    expect(inactive.body.item.active).toBe(false);
  });
});

describe('concurrent changes (9.6)', () => {
  it('creates one of two products with the same name', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const replies = await api.whileBlocked(lockBusiness(business.id), () => [
      owner.post(`${catalog(business)}/items`, product()),
      owner.post(
        `${catalog(business)}/items`,
        product({ name: 'pan amasado' }),
      ),
    ]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it('gives a code to only one of two products', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const one = await created(
      owner.post(`${catalog(business)}/items`, product()),
    );
    const two = await created(
      owner.post(`${catalog(business)}/items`, product({ name: 'Hallulla' })),
    );
    const add = (id: string) =>
      owner.patch(`${catalog(business)}/items/${id}`, {
        barcodes: ['7801234567894'],
        revision: 1,
      });

    const replies = await api.whileBlocked(lockBusiness(business.id), () => [
      add(one.id),
      add(two.id),
    ]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    const codes = await api.sql(
      'SELECT item_id FROM item_barcodes WHERE business_id = $1',
      [business.id],
    );
    expect(codes).toHaveLength(1);
  });

  it('applies one of two edits with the same revision', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const item = await created(
      owner.post(`${catalog(business)}/items`, product()),
    );
    const edit = (price: number) =>
      owner.patch(`${catalog(business)}/items/${item.id}`, {
        price,
        revision: 1,
      });

    const replies = await api.whileBlocked(lockBusiness(business.id), () => [
      edit(2000),
      edit(2100),
    ]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(replies.find((reply) => reply.status === 409)!.body.code).toBe(
      'ITEM_CHANGED',
    );
  });
});
