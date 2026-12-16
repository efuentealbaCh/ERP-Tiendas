import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * PIN y cambio de cajero (diseño de la fase 1, secciones 7.4 y 9.3, decisiones
 * D5 y D6), por HTTP contra PostgreSQL y Valkey reales.
 */
import {
  BusinessApi,
  NO_SUCH_ID,
  PASSWORD,
  type TestBusiness,
} from '../../../test/support/business-api';
import { PinRepository } from './pin.repository';

const PIN = '2580';
const OWNER_PIN = '8642';
const WRONG = '1379';

const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const ISO_TIME_PATTERN = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;

/** Quita UUIDs y marcas de tiempo para que un PIN corto no coincida por azar. */
const withoutIdsAndTimes = (text: string) =>
  text.replace(UUID_PATTERN, '<uuid>').replace(ISO_TIME_PATTERN, '<time>');

let api: BusinessApi;
let A: TestBusiness;
let B: TestBusiness;

beforeAll(async () => {
  api = await BusinessApi.start();
  A = await api.createBusiness();
  B = await api.createBusiness();
  await api.createPin(A.id, A.storeId, A.owner.membershipId, PIN);
});

afterAll(async () => {
  await api?.stop();
});

const root = (business: { id: string }) => `/businesses/${business.id}`;
const at = (business: { id: string }, storeId: string) =>
  `${root(business)}/stores/${storeId}`;
const ownPin = (business: { id: string }, storeId: string) =>
  `${at(business, storeId)}/pin`;
const pinOf = (
  business: { id: string },
  storeId: string,
  membershipId: string,
) => `${at(business, storeId)}/members/${membershipId}/pin`;
const cashiers = (business: { id: string }, storeId: string) =>
  `${at(business, storeId)}/cashiers`;
const cashier = (business: { id: string }, storeId: string) =>
  `${at(business, storeId)}/cashier`;

const pinRow = async (membershipId: string, storeId: string) =>
  (
    await api.sql<{
      pin_hash: string;
      failed_attempts: number;
      locked: boolean;
    }>(
      `SELECT pin_hash, failed_attempts, locked_at IS NOT NULL AS locked
       FROM member_pins WHERE membership_id = $1 AND store_id = $2`,
      [membershipId, storeId],
    )
  )[0];

const sessionsOf = (userId: string) =>
  api.sql(
    `SELECT acting_business_id, acting_store_id, acting_membership_id
     FROM sessions WHERE user_id = $1`,
    [userId],
  );

const lockBusiness = (businessId: string) => () =>
  api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [businessId]);

const suspend = (businessId: string) =>
  api.sql(`UPDATE businesses SET status = 'suspended' WHERE id = $1`, [
    businessId,
  ]);

const deactivate = (membershipId: string) =>
  api.sql('UPDATE memberships SET active = false WHERE id = $1', [
    membershipId,
  ]);

/**
 * La caja: la dueña ingresó; hay una cajera con PIN en el local y la dueña
 * también tiene el suyo.
 */
async function register() {
  const business = await api.createBusiness();
  const { id, storeId, owner } = business;
  const north = await api.createStore(id, 'Sucursal Norte');
  const maria = await api.createMember(id, ['cashier'], [], 'María');
  await api.createPin(id, storeId, maria.membershipId, PIN);
  await api.createPin(id, north, maria.membershipId, PIN);
  await api.createPin(id, storeId, owner.membershipId, OWNER_PIN);
  const device = await api.signIn(owner);
  const enter = (membershipId = maria.membershipId, pin = PIN) =>
    device.post(cashier(business, storeId), { membershipId, pin });
  return { business, north, maria, device, enter };
}

describe('isolation between businesses', () => {
  it.each<[string, string, () => string, unknown]>([
    [
      'PUT',
      'pin',
      () => ownPin(A, A.storeId),
      { pin: PIN, currentPassword: PASSWORD },
    ],
    [
      'DELETE',
      'member pin',
      () => pinOf(A, A.storeId, A.owner.membershipId),
      undefined,
    ],
    ['GET', 'cashiers', () => cashiers(A, A.storeId), undefined],
    [
      'POST',
      'cashier',
      () => cashier(A, A.storeId),
      { membershipId: NO_SUCH_ID, pin: PIN },
    ],
  ])(
    'answers 404 to the owner of another business on %s %s',
    async (method, _name, url, body) => {
      const intruder = await api.signIn(B.owner);
      const before = await api.snapshot(A.id);

      const reply = await intruder.request(method, url(), body);

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
      expect(await api.snapshot(A.id)).toEqual(before);
    },
  );

  it.each<[string, () => string, unknown]>([
    [
      'PUT',
      () => ownPin(B, A.storeId),
      { pin: PIN, currentPassword: PASSWORD },
    ],
    ['DELETE', () => pinOf(B, A.storeId, A.owner.membershipId), undefined],
    ['GET', () => cashiers(B, A.storeId), undefined],
    [
      'POST',
      () => cashier(B, A.storeId),
      { membershipId: NO_SUCH_ID, pin: PIN },
    ],
  ])(
    'answers 404 to a store of another business under its own on %s',
    async (method, url, body) => {
      const intruder = await api.signIn(B.owner);
      const before = [await api.snapshot(A.id), await api.snapshot(B.id)];

      const reply = await intruder.request(method, url(), body);

      expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
      expect([await api.snapshot(A.id), await api.snapshot(B.id)]).toEqual(
        before,
      );
    },
  );

  it.each<[string, () => string, () => unknown]>([
    [
      'DELETE',
      () => pinOf(B, B.storeId, A.owner.membershipId),
      () => undefined,
    ],
    [
      'POST',
      () => cashier(B, B.storeId),
      () => ({ membershipId: A.owner.membershipId, pin: PIN }),
    ],
  ])(
    'answers 404 to a member of another business under its own on %s',
    async (method, url, body) => {
      const intruder = await api.signIn(B.owner);
      const before = [await api.snapshot(A.id), await api.snapshot(B.id)];

      const reply = await intruder.request(method, url(), body());

      expect(reply.body).toMatchObject({ code: 'MEMBER_NOT_FOUND' });
      expect([await api.snapshot(A.id), await api.snapshot(B.id)]).toEqual(
        before,
      );
    },
  );

  // Como superusuario no hay RLS: lo que filtra es la consulta.
  it('filters by business in the repository too, without RLS', async () => {
    const repository = new PinRepository();
    const tx = api.unguardedTx();
    const key = {
      businessId: B.id,
      storeId: A.storeId,
      membershipId: A.owner.membershipId,
    };
    const before = await api.snapshot(A.id);

    expect(await repository.lock(tx, key)).toBeNull();
    expect(await repository.listByBusiness(tx, B.id)).toEqual([]);
    expect(await repository.listCandidates(tx, B.id, A.storeId)).toEqual([
      expect.objectContaining({ membershipId: B.owner.membershipId }),
    ]);
    await repository.setAttempts(tx, key, 5, true);
    expect(await repository.delete(tx, key)).toBe(false);
    expect(await api.snapshot(A.id)).toEqual(before);
  });
});

describe('PUT …/stores/:storeId/pin', () => {
  it('stores an argon2id hash of the own PIN and audits it', async () => {
    const business = await api.createBusiness();
    const member = await api.createMember(business.id, ['cashier'], [], 'Ana');
    const client = await api.signIn(member);

    const reply = await client.put(ownPin(business, business.storeId), {
      pin: '482916',
      currentPassword: PASSWORD,
    });

    expect(reply.status).toBe(204);
    const row = await pinRow(member.membershipId, business.storeId);
    expect(row).toMatchObject({ failed_attempts: 0, locked: false });
    expect(row!.pin_hash).toMatch(/^\$argon2id\$/);
    const audit = await api.auditOf(business.id);
    expect(audit).toEqual([
      expect.objectContaining({
        store_id: business.storeId,
        actor_user_id: member.id,
        actor_name: 'Ana',
        action: 'member_pin.set',
        entity: 'member_pin',
        entity_id: member.membershipId,
        before: null,
        after: {
          membershipId: member.membershipId,
          storeId: business.storeId,
        },
      }),
    ]);
    const written = withoutIdsAndTimes(
      JSON.stringify(audit) + api.log.output(),
    );
    expect(written).not.toContain('482916');
    expect(written).not.toContain('argon2');
    expect(written).not.toContain(PASSWORD);
  });

  it('replaces a locked PIN and starts counting again', async () => {
    const business = await api.createBusiness();
    const { owner, storeId } = business;
    await api.createPin(business.id, storeId, owner.membershipId, PIN);
    await api.sql(
      `UPDATE member_pins SET failed_attempts = 5, locked_at = now()
       WHERE membership_id = $1`,
      [owner.membershipId],
    );
    const client = await api.signIn(owner);

    const set = await client.put(ownPin(business, storeId), {
      pin: OWNER_PIN,
      currentPassword: PASSWORD,
    });
    const row = await pinRow(owner.membershipId, storeId);
    const entered = await client.post(cashier(business, storeId), {
      membershipId: owner.membershipId,
      pin: OWNER_PIN,
    });

    expect(set.status).toBe(204);
    expect(row).toMatchObject({ failed_attempts: 0, locked: false });
    expect(entered.status).toBe(200);
  });

  it('needs the password of the account', async () => {
    const business = await api.createBusiness();
    const client = await api.signIn(business.owner);

    const reply = await client.put(ownPin(business, business.storeId), {
      pin: PIN,
      currentPassword: 'otra clave que no es',
    });

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'CURRENT_PASSWORD_INVALID' });
    expect(await api.snapshot(business.id)).toMatchObject({
      pins: [],
      audit: [],
    });
  });

  it('does not accept a password that changed while it was checked', async () => {
    const business = await api.createBusiness();
    const client = await api.signIn(business.owner);

    const [reply] = await api.whileBlocked(
      async () => {
        await lockBusiness(business.id)();
        await api.sql(
          `UPDATE accounts SET password = 'changed'
           WHERE user_id = $1 AND provider_id = 'credential'`,
          [business.owner.id],
        );
      },
      () => [
        client.put(ownPin(business, business.storeId), {
          pin: PIN,
          currentPassword: PASSWORD,
        }),
      ],
    );

    expect(reply!.body).toMatchObject({ code: 'CURRENT_PASSWORD_INVALID' });
    expect(
      await pinRow(business.owner.membershipId, business.storeId),
    ).toBeUndefined();
  });

  it.each([
    ['12', 'format'],
    ['12a4', 'format'],
    ['1111', 'trivial'],
    ['1234', 'trivial'],
    ['654321', 'trivial'],
  ])('rejects the PIN %s as %s', async (pin, reason) => {
    const business = await api.createBusiness();
    const client = await api.signIn(business.owner);

    const reply = await client.put(ownPin(business, business.storeId), {
      pin,
      currentPassword: PASSWORD,
    });

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'WEAK_PIN',
      details: { reason },
    });
    expect(await api.snapshot(business.id)).toMatchObject({ pins: [] });
  });

  it('only works in a store of the member', async () => {
    const business = await api.createBusiness();
    const north = await api.createStore(business.id, 'Sucursal Norte');
    const member = await api.createMember(business.id, ['cashier'], [north]);
    const client = await api.signIn(member);

    const reply = await client.put(ownPin(business, business.storeId), {
      pin: PIN,
      currentPassword: PASSWORD,
    });

    expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
  });

  it('is closed to an active cashier, even for their own PIN', async () => {
    const { business, device, enter } = await register();
    await enter();
    const before = await api.snapshot(business.id);

    const reply = await device.put(ownPin(business, business.storeId), {
      pin: '9753',
      currentPassword: PASSWORD,
    });

    expect(reply.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('allows 5 attempts per person every 15 minutes', async () => {
    const business = await api.createBusiness();
    const member = await api.createMember(business.id, ['cashier']);
    const client = await api.signIn(member);
    const attempt = () =>
      client.put(ownPin(business, business.storeId), {
        pin: PIN,
        currentPassword: 'otra clave que no es',
      });
    for (let i = 0; i < 5; i += 1) expect((await attempt()).status).toBe(403);

    const reply = await attempt();

    expect(reply.status).toBe(429);
    expect(reply.headers.get('retry-after')).not.toBeNull();
  });
});

describe('DELETE …/members/:membershipId/pin', () => {
  it('removes the PIN of another person and audits it once', async () => {
    const { business, maria, device } = await register();
    const url = pinOf(business, business.storeId, maria.membershipId);

    const first = await device.delete(url);
    const again = await device.delete(url);

    expect([first.status, again.status]).toEqual([204, 204]);
    expect(await pinRow(maria.membershipId, business.storeId)).toBeUndefined();
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        store_id: business.storeId,
        actor_user_id: business.owner.id,
        action: 'member_pin.reset',
        entity: 'member_pin',
        entity_id: maria.membershipId,
        after: {
          membershipId: maria.membershipId,
          storeId: business.storeId,
        },
      }),
    ]);
  });

  it.each([
    ['an admin on an owner', 'manager'],
    ['a cashier', 'cashier'],
  ])('refuses %s', async (_case, role) => {
    const { business } = await register();
    const member = await api.createMember(business.id, [role]);
    const client = await api.signIn(member);
    const before = await api.snapshot(business.id);

    const reply = await client.delete(
      pinOf(business, business.storeId, business.owner.membershipId),
    );

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('lets a limited admin reset in their store only', async () => {
    const { business, north, maria } = await register();
    const admin = await api.createMember(business.id, ['manager'], [north]);
    const client = await api.signIn(admin);

    const own = await client.delete(pinOf(business, north, maria.membershipId));
    const other = await client.delete(
      pinOf(business, business.storeId, maria.membershipId),
    );

    expect(own.status).toBe(204);
    expect(other.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
  });

  it('hides from a limited admin who does not reach their stores', async () => {
    const { business, north } = await register();
    const admin = await api.createMember(business.id, ['manager'], [north]);
    const outsider = await api.createMember(
      business.id,
      ['cashier'],
      [business.storeId],
    );
    const client = await api.signIn(admin);

    const reply = await client.delete(
      pinOf(business, north, outsider.membershipId),
    );

    expect(reply.body).toMatchObject({ code: 'MEMBER_NOT_FOUND' });
  });

  it('answers MEMBER_NOT_FOUND to an id that is not one', async () => {
    const owner = await api.signIn(A.owner);

    const reply = await owner.delete(pinOf(A, A.storeId, 'nadie'));

    expect(reply.body).toMatchObject({ code: 'MEMBER_NOT_FOUND' });
  });
});

describe('GET …/stores/:storeId/cashiers', () => {
  it('lists who can enter in that store, with the state of their PIN', async () => {
    const { business, north, maria, device } = await register();
    const { id, storeId, owner } = business;
    const locked = await api.createMember(id, ['cashier'], [], 'Bloqueado');
    await api.createPin(id, storeId, locked.membershipId, PIN);
    await api.sql(
      `UPDATE member_pins SET failed_attempts = 5, locked_at = now()
       WHERE membership_id = $1`,
      [locked.membershipId],
    );
    const noPin = await api.createMember(id, ['stock'], [storeId], 'Nuevo');
    await api.createMember(id, ['cashier'], [north], 'De otro local');
    const gone = await api.createMember(id, ['cashier'], [], 'Se fue');
    await deactivate(gone.membershipId);
    const off = await api.createMember(id, ['cashier'], [], 'Sin cuenta');
    await api.sql('UPDATE users SET active = false WHERE id = $1', [off.id]);

    const reply = await device.get(cashiers(business, storeId));

    const candidate = (
      membershipId: string,
      name: string,
      hasPin: boolean,
      isLocked = false,
    ) => ({ membershipId, name, hasPin, locked: isLocked });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual([
      candidate(locked.membershipId, 'Bloqueado', true, true),
      candidate(owner.membershipId, 'Dueña', true),
      candidate(maria.membershipId, 'María', true),
      candidate(noPin.membershipId, 'Nuevo', false),
    ]);
  });
});

describe('POST …/stores/:storeId/cashier', () => {
  it('turns the whole session into the cashier', async () => {
    const { business, maria, device, enter } = await register();

    const reply = await enter();

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      businessId: business.id,
      storeId: business.storeId,
      membershipId: maria.membershipId,
      name: 'María',
      roles: ['cashier'],
      since: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
      storeIds: [],
      valid: true,
    });
    const members = await device.get(`${root(business)}/members`);
    expect(members.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
  });

  it('gives the permissions back only with the PIN of the owner', async () => {
    const { business, device, enter } = await register();
    await enter();

    const back = await enter(business.owner.membershipId, OWNER_PIN);
    const stores = await device.get(`${root(business)}/stores`);

    expect(back.body).toMatchObject({ name: 'Dueña', roles: ['owner'] });
    expect(stores.status).toBe(200);
  });

  it.each<[string, (membershipId: string) => unknown]>([
    ['without a membership', () => ({ pin: PIN })],
    ['without a PIN', (membershipId) => ({ membershipId })],
    ['with a number as PIN', (membershipId) => ({ membershipId, pin: 2580 })],
    [
      'with a huge PIN',
      (membershipId) => ({ membershipId, pin: '1'.repeat(500) }),
    ],
  ])('rejects a body %s', async (_case, body) => {
    const { business, maria, device } = await register();

    const reply = await device.post(
      cashier(business, business.storeId),
      body(maria.membershipId),
    );

    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('answers PIN_NOT_SET to a member without a PIN in the store', async () => {
    const { business, enter } = await register();
    const member = await api.createMember(business.id, ['cashier']);

    const reply = await enter(member.membershipId);

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'PIN_NOT_SET' });
  });

  it.each<[string, string]>([
    ['deactivated', 'UPDATE memberships SET active = false WHERE id = $1'],
    [
      'of another store',
      'UPDATE memberships SET store_ids = ARRAY[uuidv7()] WHERE id = $1',
    ],
    [
      'with the account deactivated',
      `UPDATE users SET active = false
       WHERE id = (SELECT user_id FROM memberships WHERE id = $1)`,
    ],
  ])('answers MEMBER_NOT_FOUND to a member %s', async (_case, change) => {
    const { business, maria, enter } = await register();
    await api.sql(change, [maria.membershipId]);

    const reply = await enter();

    expect(reply.body).toMatchObject({ code: 'MEMBER_NOT_FOUND' });
    expect(await sessionsOf(business.owner.id)).toEqual([
      expect.objectContaining({ acting_membership_id: null }),
    ]);
  });

  it('counts the failures and forgets them after the right PIN', async () => {
    const { business, maria, enter } = await register();

    const first = await enter(maria.membershipId, WRONG);
    const second = await enter(maria.membershipId, 'nada');
    const counted = await pinRow(maria.membershipId, business.storeId);
    const session = await sessionsOf(business.owner.id);
    await enter();

    expect(first.status).toBe(403);
    expect(first.body).toMatchObject({
      code: 'INVALID_PIN',
      details: { attemptsLeft: 4 },
    });
    expect(second.body).toMatchObject({ details: { attemptsLeft: 3 } });
    expect(counted).toMatchObject({ failed_attempts: 2, locked: false });
    expect(session).toEqual([
      expect.objectContaining({ acting_membership_id: null }),
    ]);
    expect(await pinRow(maria.membershipId, business.storeId)).toMatchObject({
      failed_attempts: 0,
    });
  });

  it('locks on the fifth failure, signed by who opened the session', async () => {
    const { business, maria, enter } = await register();
    // Con otra cajera activa, quien firma sigue siendo quien abrió la sesión.
    await enter();
    const owner = business.owner.membershipId;
    const codes = [];
    for (let i = 0; i < 5; i += 1) {
      codes.push((await enter(owner, WRONG)).body.code);
    }
    const right = await enter(owner, OWNER_PIN);

    expect(codes).toEqual([
      'INVALID_PIN',
      'INVALID_PIN',
      'INVALID_PIN',
      'INVALID_PIN',
      'PIN_LOCKED',
    ]);
    expect(right.status).toBe(423);
    expect(right.body).toMatchObject({
      code: 'PIN_LOCKED',
      details: { lockedUntil: null },
    });
    expect(await pinRow(owner, business.storeId)).toMatchObject({
      failed_attempts: 5,
      locked: true,
    });
    const audit = await api.auditOf(business.id);
    expect(audit).toEqual([
      expect.objectContaining({
        store_id: business.storeId,
        actor_user_id: business.owner.id,
        actor_name: 'Dueña',
        // Firma la cuenta, no la cajera activa: no es un cambio «con PIN».
        acting_store_id: null,
        action: 'member_pin.locked',
        entity_id: owner,
        after: { locked: true },
      }),
    ]);
    const written = withoutIdsAndTimes(
      JSON.stringify(audit) + api.log.output(),
    );
    expect(written).not.toContain(OWNER_PIN);
    expect(written).not.toContain(WRONG);
    expect(written).not.toContain('argon2');
    // El bloqueo es de esa persona: las demás siguen entrando.
    expect((await enter(maria.membershipId)).status).toBe(200);
  });

  it('locks at the fifth failure also when they arrive at the same time', async () => {
    const { business, maria, enter } = await register();

    const replies = await api.whileBlocked(lockBusiness(business.id), () =>
      Array.from({ length: 8 }, () => enter(maria.membershipId, WRONG)),
    );

    expect(replies.map((reply) => reply.body.code).sort()).toEqual([
      ...Array<string>(4).fill('INVALID_PIN'),
      ...Array<string>(4).fill('PIN_LOCKED'),
    ]);
    expect(
      replies
        .filter((reply) => reply.body.code === 'INVALID_PIN')
        .map((reply) => reply.body.details.attemptsLeft)
        .sort(),
    ).toEqual([1, 2, 3, 4]);
    expect(await pinRow(maria.membershipId, business.storeId)).toMatchObject({
      failed_attempts: 5,
      locked: true,
    });
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it('does not move a session already tied to another store', async () => {
    const { business, north, maria, enter } = await register();

    // Otro cambio de la misma sesión gana mientras este todavía no escribe.
    const [reply] = await api.whileBlocked(
      () =>
        api.setActingCashier(
          business.owner.id,
          business.id,
          north,
          maria.membershipId,
        ),
      () => [enter()],
    );

    expect(reply!.status).toBe(404);
    expect(reply!.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    expect(await sessionsOf(business.owner.id)).toEqual([
      expect.objectContaining({ acting_store_id: north }),
    ]);
  });

  it('allows 20 attempts per session every 15 minutes', async () => {
    const { enter } = await register();
    for (let i = 0; i < 20; i += 1) expect((await enter()).status).toBe(200);

    expect((await enter()).status).toBe(429);
  });

  it('works while the business is suspended, which stays read only', async () => {
    const { business, maria, device, enter } = await register();
    await suspend(business.id);

    const reset = await device.delete(
      pinOf(business, business.storeId, maria.membershipId),
    );
    const set = await device.put(ownPin(business, business.storeId), {
      pin: '9753',
      currentPassword: PASSWORD,
    });
    const entered = await enter();

    expect(reset.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    expect(set.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    expect(entered.status).toBe(200);
  });
});

describe('a cashier that stopped being valid', () => {
  async function entered() {
    const setup = await register();
    await setup.enter();
    return setup;
  }

  async function invalidated() {
    const setup = await entered();
    await deactivate(setup.maria.membershipId);
    return setup;
  }

  it('closes the rest of the business', async () => {
    const { business, device } = await invalidated();

    const reply = await device.get(`${root(business)}/stores`);

    expect(reply.body).toMatchObject({ code: 'CASHIER_SWITCH_REQUIRED' });
  });

  it('still lets someone else enter in the store of the device', async () => {
    const { business, device, enter } = await invalidated();

    const list = await device.get(cashiers(business, business.storeId));
    const back = await enter(business.owner.membershipId, OWNER_PIN);

    expect(list.status).toBe(200);
    expect(back.status).toBe(200);
    expect((await device.get(`${root(business)}/stores`)).status).toBe(200);
  });

  it.each([
    ['a valid', entered],
    ['an invalid', invalidated],
  ])('never reaches another store, with %s cashier', async (_case, setUp) => {
    const { business, north, maria, device } = await setUp();

    const list = await device.get(cashiers(business, north));
    const moved = await device.post(cashier(business, north), {
      membershipId: maria.membershipId,
      pin: PIN,
    });

    expect(list.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    expect(moved.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
  });

  it('leaves only signing out if the store of the device closes', async () => {
    const { business, device, enter } = await entered();
    await api.sql('UPDATE stores SET active = false WHERE id = $1', [
      business.storeId,
    ]);

    const list = await device.get(cashiers(business, business.storeId));
    const back = await enter(business.owner.membershipId, OWNER_PIN);
    const out = await device.request('POST', '/auth/sign-out');

    expect(list.body).toMatchObject({ code: 'STORE_INACTIVE' });
    expect(back.body).toMatchObject({ code: 'STORE_INACTIVE' });
    expect(out.status).toBe(200);
  });

  it('stays out after being deactivated, even if reactivated', async () => {
    const { business, maria, device, enter } = await entered();
    const socia = await api.createMember(business.id, ['owner'], [], 'Socia');
    const partner = await api.signIn(socia);
    const url = `${root(business)}/members/${maria.membershipId}`;

    await partner.patch(url, { active: false, revision: 1 });
    const off = await device.get(`${root(business)}/stores`);
    await partner.patch(url, { active: true, revision: 2 });
    const back = await device.get(`${root(business)}/stores`);
    const me = await device.get('/auth/me');
    await enter();

    expect(off.body).toMatchObject({ code: 'CASHIER_SWITCH_REQUIRED' });
    expect(back.body).toMatchObject({ code: 'CASHIER_SWITCH_REQUIRED' });
    expect(me.body.acting).toMatchObject({ valid: false, roles: [] });
    expect((await device.get(`${root(business)}/stores`)).status).toBe(200);
  });

  it('closes the business if who opened the session is no longer a member', async () => {
    const { business, device, enter } = await entered();
    await deactivate(business.owner.membershipId);
    const before = await api.snapshot(business.id);

    const replies = [
      await device.get(`${root(business)}/stores`),
      await device.get(cashiers(business, business.storeId)),
      await enter(),
    ];
    const me = await device.get('/auth/me');

    for (const reply of replies) {
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
    }
    expect(me.body).toMatchObject({
      memberships: [],
      acting: { valid: false, roles: [], name: '' },
    });
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});

describe('a PIN that changes while its cashier is in', () => {
  it.each<
    [string, (setup: Awaited<ReturnType<typeof register>>) => Promise<unknown>]
  >([
    [
      'its owner sets another one',
      async ({ business, maria }) => {
        const own = await api.signIn(maria);
        return own.put(ownPin(business, business.storeId), {
          pin: '4913',
          currentPassword: PASSWORD,
        });
      },
    ],
    [
      'someone resets it',
      async ({ business, maria }) => {
        // Desde otra sesión: la de la dueña es la propia caja.
        const socia = await api.createMember(business.id, ['owner']);
        const owner = await api.signIn(socia);
        return owner.delete(
          pinOf(business, business.storeId, maria.membershipId),
        );
      },
    ],
  ])('closes that cashier when %s', async (_case, change) => {
    const setup = await register();
    const { business, device, enter } = setup;
    await enter();

    expect(await change(setup)).toMatchObject({ status: 204 });

    const reply = await device.get(root(business));
    expect(reply.body).toMatchObject({ code: 'CASHIER_SWITCH_REQUIRED' });
  });

  it('keeps a cashier of another store', async () => {
    const { business, north, maria, device, enter } = await register();
    await enter();
    const socia = await api.createMember(business.id, ['owner']);
    const owner = await api.signIn(socia);

    expect(
      await owner.delete(pinOf(business, north, maria.membershipId)),
    ).toMatchObject({ status: 204 });

    expect((await device.get(root(business))).status).toBe(200);
  });
});

describe('who opened the session without access to the store', () => {
  it('cannot list nor enter as a cashier there', async () => {
    const business = await api.createBusiness();
    const { id, storeId } = business;
    const north = await api.createStore(id, 'Sucursal Norte');
    const opener = await api.createMember(id, ['cashier'], [storeId], 'Olga');
    const maria = await api.createMember(id, ['cashier'], [], 'María');
    await api.createPin(id, storeId, maria.membershipId, PIN);
    const device = await api.signIn(opener);
    const body = { membershipId: maria.membershipId, pin: PIN };
    expect((await device.post(cashier(business, storeId), body)).status).toBe(
      200,
    );

    await api.sql('UPDATE memberships SET store_ids = $2 WHERE id = $1', [
      opener.membershipId,
      [north],
    ]);

    for (const reply of [
      await device.get(cashiers(business, storeId)),
      await device.post(cashier(business, storeId), body),
    ]) {
      expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    }
  });
});

describe('GET /auth/me with an active cashier', () => {
  it('describes the cashier and nothing else of the account', async () => {
    const { business, maria, device, enter } = await register();
    await api.sql(
      `INSERT INTO memberships (business_id, user_id, roles)
       VALUES ($1, $2, ARRAY['owner'])`,
      [B.id, business.owner.id],
    );
    await api.sql('UPDATE users SET is_platform_admin = true WHERE id = $1', [
      business.owner.id,
    ]);
    const reply = await enter();

    const me = await device.get('/auth/me');

    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      user: {
        id: business.owner.id,
        name: 'Dueña',
        email: business.owner.email,
        isPlatformAdmin: false,
      },
      memberships: [
        {
          membershipId: maria.membershipId,
          businessId: business.id,
          businessName: 'Almacén',
          businessStatus: 'active',
          roles: ['cashier'],
          storeIds: [business.storeId],
        },
      ],
      acting: reply.body,
    });
  });

  it('lists the stores of the cashier’s membership, not only the device’s', async () => {
    const { business, north, device } = await register();
    const limited = await api.createMember(
      business.id,
      ['manager'],
      [north, business.storeId],
    );
    await api.createPin(
      business.id,
      business.storeId,
      limited.membershipId,
      PIN,
    );

    const reply = await device.post(cashier(business, business.storeId), {
      membershipId: limited.membershipId,
      pin: PIN,
    });
    const me = await device.get('/auth/me');

    const stores = [north, business.storeId].sort();
    expect([...reply.body.storeIds].sort()).toEqual(stores);
    expect([...me.body.acting.storeIds].sort()).toEqual(stores);
    expect(me.body.memberships[0].storeIds).toEqual([business.storeId]);
  });

  it('says the cashier is not valid, without permissions', async () => {
    const { maria, device, enter } = await register();
    await enter();
    await deactivate(maria.membershipId);

    const me = await device.get('/auth/me');

    expect(me.body).toMatchObject({
      memberships: [],
      acting: { name: 'María', roles: [], valid: false },
    });
  });
});

describe('managing the business needs the account, not a PIN (D5)', () => {
  const invitationsOf = (business: { id: string }) =>
    `${root(business)}/invitations`;
  const memberOf = (business: { id: string }, membershipId: string) =>
    `${root(business)}/members/${membershipId}`;

  const accountRequired = {
    status: 403,
    body: { code: 'ACCOUNT_REQUIRED' },
  };

  it('does not let who knows the PIN of the owner create an owner account', async () => {
    const { business } = await register();
    const { id, storeId, owner } = business;
    const lucia = await api.createMember(id, ['cashier'], [storeId], 'Lucía');
    // Lucía ingresa con su propia cuenta y pone el PIN de la dueña.
    const own = await api.signIn(lucia);
    const entered = await own.post(cashier(business, storeId), {
      membershipId: owner.membershipId,
      pin: OWNER_PIN,
    });
    expect(entered.body).toMatchObject({ roles: ['owner'] });
    const before = await api.snapshot(id);
    const email = `segunda.${lucia.email}`;

    const invited = await own.post(invitationsOf(business), {
      email,
      roles: ['owner'],
      storeIds: [storeId],
    });
    const promoted = await own.patch(memberOf(business, lucia.membershipId), {
      roles: ['owner'],
      revision: 1,
    });

    expect(invited).toMatchObject(accountRequired);
    expect(promoted).toMatchObject(accountRequired);
    expect(await api.emailsTo(email)).toEqual([]);
    expect(await api.snapshot(id)).toEqual(before);
  });

  /** La dueña dejó una invitación pendiente y después entró con su PIN. */
  async function ownerAsCashier() {
    const { business, maria, device, enter } = await register();
    const email = `pendiente.${maria.email}`;
    const sent = await device.post(invitationsOf(business), {
      email,
      roles: ['cashier'],
      storeIds: [business.storeId],
    });
    expect(sent.status).toBe(201);
    // Solo del local del dispositivo: está al alcance de quien entre en él.
    const pedro = await api.createMember(
      business.id,
      ['cashier'],
      [business.storeId],
      'Pedro',
    );
    await enter(business.owner.membershipId, OWNER_PIN);
    return {
      business,
      maria,
      pedro,
      device,
      email,
      invitationId: sent.body.invitation.id as string,
    };
  }

  type Setup = Awaited<ReturnType<typeof ownerAsCashier>>;

  type Body = (setup: Setup) => unknown;
  // Cada fila declara su cuerpo: con una columna menos, jest tomaría `done`.
  const noBody: Body = () => undefined;

  it.each<[string, string, (setup: Setup) => string, Body]>([
    [
      'invite',
      'POST',
      ({ business }) => invitationsOf(business),
      ({ business }) => ({
        email: 'otra@ejemplo.cl',
        roles: ['cashier'],
        storeIds: [business.storeId],
      }),
    ],
    [
      'resend an invitation',
      'POST',
      ({ business, invitationId }) =>
        `${invitationsOf(business)}/${invitationId}/resend`,
      noBody,
    ],
    [
      'revoke an invitation',
      'POST',
      ({ business, invitationId }) =>
        `${invitationsOf(business)}/${invitationId}/revoke`,
      noBody,
    ],
    [
      'change a member',
      'PATCH',
      ({ business, pedro }) => memberOf(business, pedro.membershipId),
      () => ({ active: false, revision: 1 }),
    ],
    [
      'reset a PIN',
      'DELETE',
      ({ business, maria }) =>
        pinOf(business, business.storeId, maria.membershipId),
      noBody,
    ],
    [
      'edit the business',
      'PATCH',
      ({ business }) => root(business),
      () => ({ name: 'Otro nombre', revision: 1 }),
    ],
    [
      'switch a module',
      'PUT',
      ({ business }) => `${root(business)}/modules/pos`,
      () => ({ enabled: true }),
    ],
    [
      'create a store',
      'POST',
      ({ business }) => `${root(business)}/stores`,
      () => ({ name: 'Sucursal Sur' }),
    ],
    [
      'edit a store',
      'PATCH',
      ({ business }) => at(business, business.storeId),
      () => ({ active: false, revision: 1 }),
    ],
  ])(
    'does not let an owner who entered with a PIN %s',
    async (_name, method, url, body) => {
      const setup = await ownerAsCashier();
      const { business, device, email } = setup;
      const before = await api.snapshot(business.id);
      const emails = await api.emailsTo(email);

      const reply = await device.request(method, url(setup), body(setup));

      expect(reply).toMatchObject(accountRequired);
      expect(await api.snapshot(business.id)).toEqual(before);
      expect(await api.emailsTo(email)).toHaveLength(emails.length);
    },
  );

  it('still lets an owner who entered with a PIN consult', async () => {
    const { business, device } = await ownerAsCashier();

    for (const path of ['', '/stores']) {
      const reply = await device.get(`${root(business)}${path}`);

      expect([path, reply.status]).toEqual([path, 200]);
    }
  });

  it('does not let an owner who entered with a PIN read the people', async () => {
    const { business, device } = await ownerAsCashier();

    for (const path of ['/members', '/invitations', '/audit']) {
      const reply = await device.get(`${root(business)}${path}`);

      expect([path, reply.status, reply.body.code]).toEqual([
        path,
        403,
        'ACCOUNT_REQUIRED',
      ]);
    }
  });
});
