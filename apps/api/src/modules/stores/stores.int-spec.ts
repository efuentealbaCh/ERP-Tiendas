import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Los locales (diseño de la fase 1, secciones 7.6 y 9.3, decisión D8), por HTTP
 * contra PostgreSQL y Valkey reales. Los dos negocios usan los mismos nombres.
 */
import {
  BusinessApi,
  NO_SUCH_ID,
  type TestBusiness,
} from '../../../test/support/business-api';
import { StoreRepository } from './store.repository';

let api: BusinessApi;
let A: TestBusiness;
let B: TestBusiness;

beforeAll(async () => {
  api = await BusinessApi.start();
  A = await api.createBusiness();
  B = await api.createBusiness();
});

afterAll(async () => {
  await api?.stop();
});

const path = (business: { id: string }, storeId?: string) =>
  `/businesses/${business.id}/stores${storeId ? `/${storeId}` : ''}`;

const names = (stores: { name: string }[]) => stores.map((store) => store.name);

const activeStores = async (businessId: string) =>
  api.sql('SELECT id FROM stores WHERE business_id = $1 AND active', [
    businessId,
  ]);

const lockBusiness = (businessId: string) => () =>
  api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [businessId]);

describe('isolation between businesses', () => {
  it.each<[string, () => string, unknown]>([
    ['GET', () => path(A), undefined],
    ['POST', () => path(A), { name: 'Intruso' }],
    ['PATCH', () => path(A, A.storeId), { active: false, revision: 1 }],
  ])(
    'answers 404 to the owner of another business on %s and changes nothing',
    async (method, url, body) => {
      const intruder = await api.signIn(B.owner);
      const before = await api.snapshot(A.id);

      const reply = await intruder.request(method, url(), body);

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
      expect(await api.snapshot(A.id)).toEqual(before);
    },
  );

  it('answers 404 to a store of another business under its own', async () => {
    const intruder = await api.signIn(B.owner);
    const before = [await api.snapshot(A.id), await api.snapshot(B.id)];

    const reply = await intruder.patch(path(B, A.storeId), {
      name: 'Tomado',
      revision: 1,
    });

    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    expect([await api.snapshot(A.id), await api.snapshot(B.id)]).toEqual(
      before,
    );
  });

  it('lists only the stores of the business', async () => {
    const owner = await api.signIn(B.owner);

    const reply = await owner.get(path(B));

    expect(reply.body.map((store: { id: string }) => store.id)).toEqual([
      B.storeId,
    ]);
  });

  // Como superusuario no hay RLS: lo que filtra es la consulta.
  it('filters by business in the repository too, without RLS', async () => {
    const repository = new StoreRepository();
    const tx = api.unguardedTx();
    const before = await api.snapshot(A.id);

    expect(await repository.find(tx, B.id, A.storeId)).toBeNull();
    expect((await repository.list(tx, B.id)).map((store) => store.id)).toEqual([
      B.storeId,
    ]);
    expect(await repository.countActive(tx, B.id)).toBe(1);
    await repository.update(tx, B.id, A.storeId, {
      name: 'Tomado',
      address: null,
      timezone: 'UTC',
      active: false,
      nameKey: 'tomado',
      revision: 1,
    });
    expect(await api.snapshot(A.id)).toEqual(before);
  });
});

describe('GET /businesses/:businessId/stores', () => {
  let business: TestBusiness;
  let north: string;

  beforeAll(async () => {
    business = await api.createBusiness();
    north = await api.createStore(business.id, 'Sucursal Norte');
    await api.createStore(business.id, 'Antiguo', false);
  });

  it('shows the owner every store, inactive ones too, by name', async () => {
    const owner = await api.signIn(business.owner);

    const reply = await owner.get(path(business));

    expect(reply.status).toBe(200);
    expect(names(reply.body)).toEqual([
      'Antiguo',
      'Casa Matriz',
      'Sucursal Norte',
    ]);
    expect(reply.body[1]).toEqual({
      id: business.storeId,
      name: 'Casa Matriz',
      address: null,
      timezone: 'America/Santiago',
      active: true,
      revision: 1,
    });
  });

  it('shows the rest only the active ones', async () => {
    const cashier = await api.createMember(business.id, ['cashier']);
    const client = await api.signIn(cashier);

    const reply = await client.get(path(business));

    expect(names(reply.body)).toEqual(['Casa Matriz', 'Sucursal Norte']);
  });

  it('shows a limited member only their stores', async () => {
    const manager = await api.createMember(business.id, ['manager'], [north]);
    const client = await api.signIn(manager);

    const reply = await client.get(path(business));

    expect(names(reply.body)).toEqual(['Sucursal Norte']);
  });

  it('shows an active cashier only the store of the device', async () => {
    const other = await api.createBusiness();
    await api.createStore(other.id, 'Sucursal Norte');
    const cashier = await api.createMember(other.id, ['cashier']);
    const device = await api.signIn(other.owner);
    await api.setActingCashier(
      other.owner.id,
      other.id,
      other.storeId,
      cashier.membershipId,
    );

    const reply = await device.get(path(other));

    expect(names(reply.body)).toEqual(['Casa Matriz']);
  });
});

describe('POST /businesses/:businessId/stores', () => {
  it('creates a store with the defaults and audits it in that store', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.post(path(business), {
      name: '  Sucursal   Sur ',
    });

    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      id: expect.any(String),
      name: 'Sucursal Sur',
      address: null,
      timezone: 'America/Santiago',
      active: true,
      revision: 1,
    });
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        store_id: reply.body.id,
        entity_id: reply.body.id,
        action: 'store.created',
        entity: 'store',
        actor_user_id: business.owner.id,
        before: null,
        after: {
          name: 'Sucursal Sur',
          address: null,
          timezone: 'America/Santiago',
          active: true,
        },
      }),
    ]);
  });

  it('saves the address and the time zone', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.post(path(business), {
      name: 'Isla',
      address: ' Calle 1 \n 234 ',
      timezone: 'pacific/easter',
    });

    expect(reply.body).toMatchObject({
      address: 'Calle 1 234',
      timezone: 'Pacific/Easter',
    });
  });

  it.each(['casa matriz', '  CASA   MATRÍZ '])(
    'answers STORE_NAME_TAKEN to "%s"',
    async (name) => {
      const owner = await api.signIn(A.owner);
      const before = await api.snapshot(A.id);

      const reply = await owner.post(path(A), { name });

      expect(reply.status).toBe(409);
      expect(reply.body).toMatchObject({ code: 'STORE_NAME_TAKEN' });
      expect(await api.snapshot(A.id)).toEqual(before);
    },
  );

  it('keeps the name of an inactive store taken', async () => {
    const business = await api.createBusiness();
    await api.createStore(business.id, 'Antiguo', false);
    const owner = await api.signIn(business.owner);

    const reply = await owner.post(path(business), { name: 'Antiguo' });

    expect(reply.body).toMatchObject({ code: 'STORE_NAME_TAKEN' });
  });

  it('creates only one of two simultaneous stores with the same name', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const replies = await api.whileBlocked(lockBusiness(business.id), () => [
      owner.post(path(business), { name: 'Repetido' }),
      owner.post(path(business), { name: 'repetido' }),
    ]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it.each([
    'Santiago',
    'America/Nowhere',
    '+03:00',
    'GMT-3',
    '',
    'America/Santiago ; DROP TABLE stores',
  ])('answers INVALID_TIMEZONE to "%s"', async (timezone) => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.post(path(A), { name: 'Nuevo', timezone });

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'INVALID_TIMEZONE' });
  });

  it.each<[string, unknown]>([
    ['no name', {}],
    ['a blank name', { name: ' ​ ' }],
    ['a name too long', { name: 'a'.repeat(81) }],
    ['an address too long', { name: 'x', address: 'a'.repeat(201) }],
    ['a null time zone', { name: 'x', timezone: null }],
    ['a chosen business', { name: 'x', businessId: NO_SUCH_ID }],
    ['an inactive store', { name: 'x', active: false }],
  ])('rejects %s', async (_case, body) => {
    const owner = await api.signIn(A.owner);
    const before = await api.snapshot(A.id);

    const reply = await owner.post(path(A), body);

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await api.snapshot(A.id)).toEqual(before);
  });

  it('is forbidden to a manager (D8)', async () => {
    const manager = await api.createMember(A.id, ['manager']);
    const client = await api.signIn(manager);

    const reply = await client.post(path(A), { name: 'Otro' });

    expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });

  it('is rejected while the business is suspended', async () => {
    const business = await api.createBusiness();
    await api.sql("UPDATE businesses SET status = 'suspended' WHERE id = $1", [
      business.id,
    ]);
    const owner = await api.signIn(business.owner);

    const created = await owner.post(path(business), { name: 'Otro' });
    const edited = await owner.patch(path(business, business.storeId), {
      name: 'Otro',
      revision: 1,
    });

    expect(created.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    expect(edited.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    expect((await owner.get(path(business))).status).toBe(200);
  });
});

describe('PATCH /businesses/:businessId/stores/:storeId', () => {
  it('edits a store and audits only what changed', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, business.storeId), {
      name: 'Centro',
      address: 'Calle 1',
      timezone: 'America/Santiago',
      revision: 1,
    });

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      name: 'Centro',
      address: 'Calle 1',
      revision: 2,
    });
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        store_id: business.storeId,
        entity_id: business.storeId,
        action: 'store.updated',
        before: { name: 'Casa Matriz', address: null },
        after: { name: 'Centro', address: 'Calle 1' },
      }),
    ]);
  });

  it('lets the store change how its own name is written', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, business.storeId), {
      name: 'CASA MATRIZ',
      revision: 1,
    });

    expect(reply.body.name).toBe('CASA MATRIZ');
  });

  it('removes the address with null or blank text', async () => {
    const business = await api.createBusiness();
    await api.sql("UPDATE stores SET address = 'Calle 1' WHERE id = $1", [
      business.storeId,
    ]);
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, business.storeId), {
      address: '   ',
      revision: 1,
    });

    expect(reply.body.address).toBeNull();
  });

  it('neither bumps the revision nor audits when nothing changes', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, business.storeId), {
      name: 'Casa Matriz',
      active: true,
      revision: 1,
    });

    expect(reply.body.revision).toBe(1);
    expect(await api.auditOf(business.id)).toEqual([]);
  });

  it('deactivates and reactivates, editing the inactive store too', async () => {
    const business = await api.createBusiness();
    const extra = await api.createStore(business.id, 'Extra');
    const owner = await api.signIn(business.owner);
    const patch = (body: object) => owner.patch(path(business, extra), body);

    const off = await patch({ active: false, revision: 1 });
    const renamed = await patch({ name: 'Bodega', revision: 2 });
    const on = await patch({ active: true, revision: 3 });

    expect([off.status, renamed.status, on.status]).toEqual([200, 200, 200]);
    expect(on.body).toMatchObject({ active: true, revision: 4 });
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        action: 'store.deactivated',
        before: { active: true },
        after: { active: false },
      }),
      expect.objectContaining({ action: 'store.updated' }),
      expect.objectContaining({ action: 'store.reactivated' }),
    ]);
  });

  it('answers LAST_STORE when deactivating the only active store', async () => {
    const business = await api.createBusiness();
    await api.createStore(business.id, 'Antiguo', false);
    const owner = await api.signIn(business.owner);
    const before = await api.snapshot(business.id);

    const reply = await owner.patch(path(business, business.storeId), {
      active: false,
      revision: 1,
    });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'LAST_STORE' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('never deactivates the last two stores at the same time', async () => {
    const business = await api.createBusiness();
    const extra = await api.createStore(business.id, 'Extra');
    const owner = await api.signIn(business.owner);
    const off = (store: string) =>
      owner.patch(path(business, store), { active: false, revision: 1 });

    const replies = await api.whileBlocked(lockBusiness(business.id), () => [
      off(business.storeId),
      off(extra),
    ]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(replies.find((reply) => reply.status === 409)!.body).toMatchObject({
      code: 'LAST_STORE',
    });
    expect(await activeStores(business.id)).toHaveLength(1);
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it('answers STORE_CHANGED with the current revision to a stale one', async () => {
    const owner = await api.signIn(A.owner);
    const before = await api.snapshot(A.id);

    const reply = await owner.patch(path(A, A.storeId), {
      name: 'Otro',
      revision: 7,
    });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'STORE_CHANGED',
      details: { currentRevision: 1 },
    });
    expect(await api.snapshot(A.id)).toEqual(before);
  });

  it('answers STORE_NAME_TAKEN when taking the name of another', async () => {
    const business = await api.createBusiness();
    const extra = await api.createStore(business.id, 'Extra');
    const owner = await api.signIn(business.owner);
    const before = await api.snapshot(business.id);

    const reply = await owner.patch(path(business, extra), {
      name: 'casa  matriz',
      revision: 1,
    });

    expect(reply.body).toMatchObject({ code: 'STORE_NAME_TAKEN' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it.each<[string, unknown, string]>([
    [
      'a bad time zone',
      { timezone: 'Mars/Base', revision: 1 },
      'INVALID_TIMEZONE',
    ],
    ['a null name', { name: null, revision: 1 }, 'VALIDATION_FAILED'],
    ['a null active', { active: null, revision: 1 }, 'VALIDATION_FAILED'],
    ['no revision', { name: 'x' }, 'VALIDATION_FAILED'],
    ['another id', { id: NO_SUCH_ID, revision: 1 }, 'VALIDATION_FAILED'],
  ])('rejects %s', async (_case, body, code) => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.patch(path(A, A.storeId), body);

    expect(reply.status).toBe(400);
    expect(reply.body.code).toBe(code);
  });

  it('answers STORE_NOT_FOUND to a store that does not exist', async () => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.patch(path(A, NO_SUCH_ID), { revision: 1 });

    expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
  });

  it('is forbidden to a manager of that store (D8)', async () => {
    const manager = await api.createMember(A.id, ['manager'], [A.storeId]);
    const client = await api.signIn(manager);

    const reply = await client.patch(path(A, A.storeId), {
      name: 'Otro',
      revision: 1,
    });

    expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });
});
