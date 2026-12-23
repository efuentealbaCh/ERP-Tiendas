import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Aislamiento de todas las rutas de negocio, por HTTP contra PostgreSQL y
 * Valkey reales. Las reglas propias de cada ruta se prueban en su módulo.
 */
import {
  BusinessApi,
  PASSWORD,
  type Reply,
  type TestBusiness,
} from './support/business-api';
import { startGarage, type TestGarage } from './support/containers';
import {
  CASHIER_PIN,
  FIXED_PARAMS,
  FOREIGN_PARAMS,
  ISOLATION_CASES,
  SHARED_BARCODE,
  type Ids,
} from './support/business-route-cases';

let api: BusinessApi;
// Las rutas de imagen necesitan dónde guardar para que su control funcione.
let garage: TestGarage;

beforeAll(async () => {
  garage = await startGarage();
  api = await BusinessApi.start(garage.env);
}, 120_000);

afterAll(async () => {
  await api?.stop();
  await garage?.container.stop();
});

interface World {
  readonly business: TestBusiness;
  readonly ids: Ids;
}

/**
 * Un negocio con una cajera con PIN, una invitación pendiente y un producto en
 * una categoría, con el mismo código de barras que el del otro negocio.
 */
async function createWorld(): Promise<World> {
  const business = await api.createBusiness();
  const { id, storeId } = business;
  const cashier = await api.createMember(id, ['cashier'], [], 'Cajera');
  await api.createPin(id, storeId, cashier.membershipId, CASHIER_PIN);
  const owner = await api.signIn(business.owner);
  const invited = await owner.post(`/businesses/${id}/invitations`, {
    email: `pendiente-${id}@ejemplo.cl`,
    roles: ['stock'],
    storeIds: [],
  });
  if (invited.status !== 201) {
    throw new Error(`The invitation failed with ${invited.status}`);
  }
  const category = await owner.post(`/businesses/${id}/catalog/categories`, {
    name: 'Panadería',
  });
  const item = await owner.post(`/businesses/${id}/catalog/items`, {
    kind: 'product',
    name: 'Marraqueta',
    price: 2490,
    categoryId: category.body.id,
    barcodes: [SHARED_BARCODE],
  });
  if (item.status !== 201) {
    throw new Error(`The product failed with ${item.status}`);
  }
  // Todavía no hay rutas que los creen.
  await api.sql(
    `INSERT INTO business_modules (business_id, module, enabled)
     SELECT $1, m, true FROM unnest(ARRAY['inventory', 'pos', 'agenda']) m`,
    [id],
  );
  const [customer] = await api.sql<{ id: string }>(
    `INSERT INTO customers (business_id, name, name_key)
     VALUES ($1, 'Rosa', 'rosa') RETURNING id`,
    [id],
  );
  return {
    business,
    ids: {
      storeId,
      membershipId: cashier.membershipId,
      invitationId: invited.body.invitation.id as string,
      categoryId: category.body.id as string,
      itemId: item.body.id as string,
      customerId: customer!.id,
    },
  };
}

const foreignParamsOf = (path: string) =>
  (Object.keys(FOREIGN_PARAMS) as (keyof Ids)[]).filter((param) =>
    path.includes(`:${param}`),
  );

const fill = (path: string, businessId: string, ids: Ids) => {
  const values: Record<string, string> = {
    ...FIXED_PARAMS,
    ...ids,
    businessId,
  };
  return path.replace(/:(\w+)/g, (_match, param: string) => values[param]!);
};

describe.each(Object.entries(ISOLATION_CASES))('%s', (key, isolation) => {
  const [method, path] = key.split(' ') as [string, string];

  it('answers 404 to another business and changes nothing', async () => {
    const victim = await createWorld();
    const attacker = await createWorld();
    const intruder = await api.signIn(attacker.business.owner);
    const snapshots = async () => [
      await api.snapshot(victim.business.id),
      await api.snapshot(attacker.business.id),
    ];
    const send = (businessId: string, ids: Ids, body: unknown) => {
      const query = isolation.query
        ? `?${new URLSearchParams(isolation.query(ids))}`
        : '';
      return intruder.request(
        method,
        fill(path, businessId, ids) + query,
        body,
      );
    };
    const bodyOf = (ids: Ids) => isolation.body?.(ids, PASSWORD);
    const expectNotFound = (reply: Reply, code: string) => {
      expect(reply.body).toMatchObject({ code });
      expect(reply.status).toBe(404);
    };
    const before = await snapshots();

    // La ruta del otro negocio, con todos sus ids.
    expectNotFound(
      await send(victim.business.id, victim.ids, bodyOf(victim.ids)),
      'BUSINESS_NOT_FOUND',
    );
    // Cada id ajeno de la ruta, bajo el negocio propio.
    for (const param of foreignParamsOf(path)) {
      const ids = { ...attacker.ids, [param]: victim.ids[param] };
      expectNotFound(
        await send(attacker.business.id, ids, bodyOf(attacker.ids)),
        FOREIGN_PARAMS[param],
      );
    }
    // Y el que viaja en el cuerpo.
    if (isolation.foreignInBody) {
      const { code, body } = isolation.foreignInBody;
      expectNotFound(
        await send(attacker.business.id, attacker.ids, body(victim.ids)),
        code,
      );
    }
    expect(await snapshots()).toEqual(before);

    // Control: lo mismo con ids propios funciona y no trae nada del otro.
    const own = await send(
      attacker.business.id,
      attacker.ids,
      bodyOf(attacker.ids),
    );

    expect([200, 201, 204]).toContain(own.status);
    const answered = JSON.stringify(own.body);
    for (const theirs of [victim.business.id, ...Object.values(victim.ids)]) {
      expect(answered).not.toContain(theirs);
    }
    expect(await api.snapshot(victim.business.id)).toEqual(before[0]!);
  });
});
