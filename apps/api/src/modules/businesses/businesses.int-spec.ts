import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * El negocio y sus módulos (diseño de la fase 1, secciones 7.6, 8 y 9.3), por
 * HTTP contra PostgreSQL y Valkey reales. Los dos negocios usan los mismos
 * nombres.
 */
import {
  BusinessApi,
  NO_SUCH_ID,
  type TestBusiness,
} from '../../../test/support/business-api';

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

const path = (business: { id: string }, suffix = '') =>
  `/businesses/${business.id}${suffix}`;

const MODULES_OFF = { inventory: false, pos: false, agenda: false };

const revisionOf = async (businessId: string) =>
  (
    await api.sql<{ revision: number }>(
      'SELECT revision FROM businesses WHERE id = $1',
      [businessId],
    )
  )[0]!.revision;

describe('isolation between businesses', () => {
  it.each<[string, string, unknown]>([
    ['GET', '', undefined],
    ['PATCH', '', { name: 'Tomado', revision: 1 }],
    ['PUT', '/modules/pos', { enabled: true }],
  ])(
    'answers 404 to the owner of another business on %s %s and changes nothing',
    async (method, suffix, body) => {
      const intruder = await api.signIn(B.owner);
      const before = await api.snapshot(A.id);

      const reply = await intruder.request(method, path(A, suffix), body);

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
      expect(await api.snapshot(A.id)).toEqual(before);
    },
  );

  it.each([
    ['an id of nothing', NO_SUCH_ID],
    ['a text that is not an id', 'mi-negocio'],
    ['an injection attempt', "' OR 1=1 --"],
  ])('answers the same 404 to %s', async (_case, id) => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.get(`/businesses/${encodeURIComponent(id)}`);

    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });

  it('answers 404 to a member who was deactivated', async () => {
    const member = await api.createMember(A.id, ['manager']);
    const client = await api.signIn(member);
    await api.sql('UPDATE memberships SET active = false WHERE id = $1', [
      member.membershipId,
    ]);

    const reply = await client.get(path(A));

    expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });

  it('accepts the id in upper case', async () => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.get(`/businesses/${A.id.toUpperCase()}`);

    expect(reply.status).toBe(200);
    expect(reply.body.id).toBe(A.id);
  });
});

describe('GET /businesses/:businessId', () => {
  it('describes the business to any member', async () => {
    const business = await api.createBusiness('Botillería');
    const cashier = await api.createMember(business.id, ['cashier']);
    await api.sql(
      `INSERT INTO business_modules (business_id, module, enabled)
       VALUES ($1, 'pos', true), ($1, 'agenda', false)`,
      [business.id],
    );
    const client = await api.signIn(cashier);

    const reply = await client.get(path(business));

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      id: business.id,
      name: 'Botillería',
      rut: null,
      status: 'active',
      logo: null,
      modules: { ...MODULES_OFF, pos: true },
      revision: 1,
    });
    expect(reply.headers.get('cache-control')).toBe('no-store');
  });

  it('does not take the modules of another business', async () => {
    const one = await api.createBusiness();
    const other = await api.createBusiness();
    await api.sql(
      `INSERT INTO business_modules (business_id, module, enabled)
       VALUES ($1, 'inventory', true)`,
      [other.id],
    );
    const client = await api.signIn(one.owner);

    expect((await client.get(path(one))).body.modules).toEqual(MODULES_OFF);
  });
});

describe('PATCH /businesses/:businessId', () => {
  it('cleans and saves the changes and audits them', async () => {
    const business = await api.createBusiness('Antes');
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business), {
      name: '  Almacén ​  Nuevo ',
      rut: '12.345.678-5',
      revision: 1,
    });

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      name: 'Almacén Nuevo',
      rut: '12345678-5',
      revision: 2,
    });
    const [entry, ...others] = await api.auditOf(business.id);
    expect(others).toEqual([]);
    expect(entry).toEqual({
      store_id: null,
      acting_store_id: null,
      actor_kind: 'member',
      actor_user_id: business.owner.id,
      actor_name: 'Dueña',
      action: 'business.updated',
      entity: 'business',
      entity_id: business.id,
      before: { name: 'Antes', rut: null },
      after: { name: 'Almacén Nuevo', rut: '12345678-5' },
      reason: null,
      request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it('removes the RUT with null and keeps the name', async () => {
    const business = await api.createBusiness('Con RUT');
    await api.sql("UPDATE businesses SET rut = '12345678-5' WHERE id = $1", [
      business.id,
    ]);
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business), {
      rut: null,
      revision: 1,
    });

    expect(reply.body).toMatchObject({ name: 'Con RUT', rut: null });
  });

  it('neither bumps the revision nor audits when nothing changes', async () => {
    const business = await api.createBusiness('Igual');
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business), {
      name: ' Igual ',
      revision: 1,
    });

    expect(reply.status).toBe(200);
    expect(reply.body.revision).toBe(1);
    expect(await api.auditOf(business.id)).toEqual([]);
  });

  it('answers BUSINESS_CHANGED with the current revision to a stale one', async () => {
    const owner = await api.signIn(A.owner);
    const current = await revisionOf(A.id);
    const before = await api.snapshot(A.id);

    const reply = await owner.patch(path(A), {
      name: 'Otro',
      revision: current + 1,
    });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'BUSINESS_CHANGED',
      details: { currentRevision: current },
    });
    expect(await api.snapshot(A.id)).toEqual(before);
  });

  it('lets only one of two simultaneous changes win', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const replies = await api.whileBlocked(
      () =>
        api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]),
      () => [
        owner.patch(path(business), { name: 'Uno', revision: 1 }),
        owner.patch(path(business), { name: 'Dos', revision: 1 }),
      ],
    );

    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(await revisionOf(business.id)).toBe(2);
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it.each<[string, unknown, string]>([
    ['a wrong check digit', { rut: '12345678-9', revision: 1 }, 'INVALID_RUT'],
    ['an empty RUT', { rut: '', revision: 1 }, 'INVALID_RUT'],
    ['an empty name', { name: ' ​ ', revision: 1 }, 'VALIDATION_FAILED'],
    ['a null name', { name: null, revision: 1 }, 'VALIDATION_FAILED'],
    [
      'a name too long',
      { name: 'a'.repeat(101), revision: 1 },
      'VALIDATION_FAILED',
    ],
    ['no revision', { name: 'Nuevo' }, 'VALIDATION_FAILED'],
    ['a text revision', { revision: '1' }, 'VALIDATION_FAILED'],
    ['the status', { status: 'active', revision: 1 }, 'VALIDATION_FAILED'],
    ['the id', { id: NO_SUCH_ID, revision: 1 }, 'VALIDATION_FAILED'],
  ])('rejects %s and changes nothing', async (_case, body, code) => {
    const owner = await api.signIn(A.owner);
    const before = await api.snapshot(A.id);

    const reply = await owner.patch(path(A), body);

    expect(reply.status).toBe(400);
    expect(reply.body.code).toBe(code);
    expect(await api.snapshot(A.id)).toEqual(before);
  });

  it.each(['manager', 'cashier', 'stock', 'reception', 'professional'])(
    'is forbidden to the role %s',
    async (role) => {
      const member = await api.createMember(A.id, [role]);
      const client = await api.signIn(member);
      const before = await api.snapshot(A.id);

      const reply = await client.patch(path(A), { name: 'No', revision: 1 });

      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      expect(await api.snapshot(A.id)).toEqual(before);
    },
  );
});

describe('PUT /businesses/:businessId/modules/:module', () => {
  it('turns a module on and off, auditing each change once', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const set = (enabled: boolean) =>
      owner.put(path(business, '/modules/agenda'), { enabled });

    const on = await set(true);
    await set(true);
    const whileOn = await owner.get(path(business));
    const off = await set(false);

    expect(on.status).toBe(200);
    expect(on.body).toEqual({ module: 'agenda', enabled: true });
    expect(off.body).toEqual({ module: 'agenda', enabled: false });
    expect(whileOn.body.modules).toEqual({ ...MODULES_OFF, agenda: true });
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        action: 'module.enabled',
        entity: 'business_module',
        entity_id: null,
        store_id: null,
        actor_user_id: business.owner.id,
        before: null,
        after: { module: 'agenda', enabled: true },
      }),
      expect.objectContaining({
        action: 'module.disabled',
        after: { module: 'agenda', enabled: false },
      }),
    ]);
    expect(
      await api.sql(
        `SELECT enabled, updated_by_user_id FROM business_modules
         WHERE business_id = $1`,
        [business.id],
      ),
    ).toEqual([{ enabled: false, updated_by_user_id: business.owner.id }]);
  });

  it('does nothing when turning off a module that was never on', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.put(path(business, '/modules/pos'), {
      enabled: false,
    });

    expect(reply.body).toEqual({ module: 'pos', enabled: false });
    expect(await api.auditOf(business.id)).toEqual([]);
  });

  it('audits once when two requests turn it on at the same time', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const set = () =>
      owner.put(path(business, '/modules/pos'), { enabled: true });

    const replies = await api.whileBlocked(
      () =>
        api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]),
      () => [set(), set()],
    );

    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it.each(['billing', 'POS', 'toString'])(
    'answers 404 to the unknown module %s',
    async (module) => {
      const owner = await api.signIn(A.owner);

      const reply = await owner.put(path(A, `/modules/${module}`), {
        enabled: true,
      });

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'NOT_FOUND' });
    },
  );

  it.each<[string, unknown]>([
    ['a text', { enabled: 'true' }],
    ['nothing', {}],
    ['another field', { enabled: true, module: 'agenda' }],
  ])('rejects %s', async (_case, body) => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.put(path(A, '/modules/pos'), body);

    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('is forbidden to a manager', async () => {
    const manager = await api.createMember(A.id, ['manager']);
    const client = await api.signIn(manager);

    const reply = await client.put(path(A, '/modules/pos'), { enabled: true });

    expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });
});

describe('a suspended business is read-only', () => {
  let suspended: TestBusiness;

  beforeAll(async () => {
    suspended = await api.createBusiness();
    await api.sql("UPDATE businesses SET status = 'suspended' WHERE id = $1", [
      suspended.id,
    ]);
  });

  it('can still be read', async () => {
    const owner = await api.signIn(suspended.owner);

    const reply = await owner.get(path(suspended));

    expect(reply.status).toBe(200);
    expect(reply.body.status).toBe('suspended');
  });

  it.each<[string, string, unknown]>([
    ['PATCH', '', { name: 'Otro', revision: 1 }],
    ['PUT', '/modules/pos', { enabled: true }],
  ])('rejects %s %s', async (method, suffix, body) => {
    const owner = await api.signIn(suspended.owner);
    const before = await api.snapshot(suspended.id);

    const reply = await owner.request(method, path(suspended, suffix), body);

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    expect(await api.snapshot(suspended.id)).toEqual(before);
  });

  it('hides itself from non-members before saying it is suspended', async () => {
    const intruder = await api.signIn(B.owner);

    const reply = await intruder.patch(path(suspended), { revision: 1 });

    expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });
});

describe('a write checks again inside its own transaction', () => {
  it.each<[string, string, string]>([
    [
      'the business is suspended',
      "UPDATE businesses SET status = 'suspended' WHERE id = $1",
      'BUSINESS_SUSPENDED',
    ],
    [
      'the person stops being the owner',
      "UPDATE memberships SET roles = ARRAY['cashier'] WHERE business_id = $1",
      'FORBIDDEN_ROLE',
    ],
    [
      'the person is deactivated',
      'UPDATE memberships SET active = false WHERE business_id = $1',
      'BUSINESS_NOT_FOUND',
    ],
  ])('and saves nothing if meanwhile %s', async (_case, change, code) => {
    const business = await api.createBusiness('Sin cambios');
    const owner = await api.signIn(business.owner);

    const [reply] = await api.whileBlocked(
      async () => {
        await api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]);
        await api.sql(change, [business.id]);
      },
      () => [owner.patch(path(business), { name: 'Cambiado', revision: 1 })],
    );

    expect(reply!.body).toMatchObject({ code });
    expect((await api.snapshot(business.id)).business).toEqual([
      expect.objectContaining({ name: 'Sin cambios' }),
    ]);
    expect(await api.auditOf(business.id)).toEqual([]);
  });
});

describe('with an active cashier the whole session is the cashier', () => {
  /** La dueña ingresó y después un cajero puso su PIN en `storeId`. */
  async function shared(roles: string[]) {
    const business = await api.createBusiness();
    const cashier = await api.createMember(business.id, roles, [], 'Caja');
    const device = await api.signIn(business.owner);
    await api.setActingCashier(
      business.owner.id,
      business.id,
      business.storeId,
      cashier.membershipId,
    );
    return { business, cashier, device };
  }

  it('does not keep the permissions of who signed in', async () => {
    const { business, device } = await shared(['cashier']);

    const read = await device.get(path(business));
    const members = await device.get(`${path(business)}/members`);

    expect(read.status).toBe(200);
    expect(members.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
  });

  it('cannot change the business, even if the cashier is an owner', async () => {
    const { business, device } = await shared(['owner']);
    const before = await api.snapshot(business.id);

    const reply = await device.patch(path(business), {
      name: 'Nuevo',
      revision: 1,
    });

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('answers 404 to another business of who signed in', async () => {
    const { business, device } = await shared(['cashier']);
    const other = await api.createBusiness();
    await api.sql(
      `INSERT INTO memberships (business_id, user_id, roles)
       VALUES ($1, $2, ARRAY['owner'])`,
      [other.id, business.owner.id],
    );

    const reply = await device.get(path(other));

    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });

  it.each<[string, string]>([
    ['is deactivated', 'UPDATE memberships SET active = false WHERE id = $1'],
    [
      'loses access to the store',
      'UPDATE memberships SET store_ids = ARRAY[uuidv7()] WHERE id = $1',
    ],
    [
      'has the account deactivated',
      `UPDATE users SET active = false
       WHERE id = (SELECT user_id FROM memberships WHERE id = $1)`,
    ],
  ])(
    'asks for a PIN, without going back to the owner, if the cashier %s',
    async (_case, change) => {
      const { business, cashier, device } = await shared(['cashier']);
      await api.sql(change, [cashier.membershipId]);

      const reply = await device.get(path(business));

      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'CASHIER_SWITCH_REQUIRED' });
    },
  );

  it('asks for a PIN if the store of the cashier is inactive', async () => {
    const { business, device } = await shared(['owner']);
    await api.sql('UPDATE stores SET active = false WHERE id = $1', [
      business.storeId,
    ]);

    const reply = await device.get(path(business));

    expect(reply.body).toMatchObject({ code: 'CASHIER_SWITCH_REQUIRED' });
  });
});
