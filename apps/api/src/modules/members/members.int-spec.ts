import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Miembros y roles (diseño de la fase 1, secciones 7.5 y 9.3), por HTTP contra
 * PostgreSQL y Valkey reales. Los dos negocios usan los mismos nombres.
 */
import {
  BusinessApi,
  NO_SUCH_ID,
  type Browser,
  type TestBusiness,
  type TestMember,
} from '../../../test/support/business-api';
import { MembershipRepository } from './membership.repository';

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

const path = (business: { id: string }, membershipId?: string) =>
  `/businesses/${business.id}/members${membershipId ? `/${membershipId}` : ''}`;

const rowOf = async (membershipId: string) =>
  (
    await api.sql(
      `SELECT roles, store_ids, active, revision,
              deactivated_at IS NOT NULL AS deactivated
       FROM memberships WHERE id = $1`,
      [membershipId],
    )
  )[0];

const activeOwners = async (businessId: string) =>
  api.sql(
    `SELECT id FROM memberships
     WHERE business_id = $1 AND active AND 'owner' = ANY (roles)`,
    [businessId],
  );

const lockBusiness = (businessId: string) => () =>
  api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [businessId]);

describe('isolation between businesses', () => {
  it.each<[string, () => string, unknown]>([
    ['GET', () => path(A), undefined],
    [
      'PATCH',
      () => path(A, A.owner.membershipId),
      { roles: ['cashier'], revision: 1 },
    ],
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

  it('answers 404 to a member of another business under its own', async () => {
    const intruder = await api.signIn(B.owner);
    const target = await api.createMember(A.id, ['cashier']);
    const before = [await api.snapshot(A.id), await api.snapshot(B.id)];

    const reply = await intruder.patch(path(B, target.membershipId), {
      active: false,
      revision: 1,
    });

    expect(reply.status).toBe(404);
    expect(reply.body).toMatchObject({ code: 'MEMBER_NOT_FOUND' });
    expect([await api.snapshot(A.id), await api.snapshot(B.id)]).toEqual(
      before,
    );
  });

  it('lists only the members of the business', async () => {
    const owner = await api.signIn(B.owner);

    const reply = await owner.get(path(B));

    expect(
      reply.body.map((m: { membershipId: string }) => m.membershipId),
    ).toEqual([B.owner.membershipId]);
  });

  // Como superusuario no hay RLS: lo que filtra es la consulta.
  it('filters by business in the repository too, without RLS', async () => {
    const repository = new MembershipRepository();
    const tx = api.unguardedTx();
    const mine = A.owner.membershipId;
    const before = await api.snapshot(A.id);

    expect(await repository.findRecord(tx, B.id, mine)).toBeNull();
    expect(
      (await repository.listRecords(tx, B.id)).map((m) => m.membershipId),
    ).toEqual([B.owner.membershipId]);
    expect(await repository.countActiveOwners(tx, B.id)).toBe(1);
    expect(
      await repository.update(tx, B.id, mine, {
        roles: ['cashier'],
        storeIds: [],
        active: false,
        revision: 1,
      }),
    ).toBe(false);
    expect(await api.snapshot(A.id)).toEqual(before);
  });
});

/** Dos locales y una persona de cada alcance. */
async function team() {
  const business = await api.createBusiness();
  const north = await api.createStore(business.id, 'Sucursal Norte');
  const of = (roles: string[], stores: string[], name: string) =>
    api.createMember(business.id, roles, stores, name);
  return {
    business,
    north,
    casa: business.storeId,
    everywhere: await of(['cashier'], [], 'B Todos'),
    inNorth: await of(['cashier'], [north], 'C Norte'),
    inCasa: await of(['cashier'], [business.storeId], 'D Casa'),
    both: await of(['stock'], [business.storeId, north], 'E Ambos'),
    northAdmin: await of(['manager'], [north], 'F Admin Norte'),
    admin: await of(['manager'], [], 'G Admin'),
    casaOwner: await of(['owner'], [business.storeId], 'H Socio'),
  };
}

describe('GET /businesses/:businessId/members', () => {
  it('shows the owner everyone, with their PINs and who they are', async () => {
    const { business, north, inNorth } = await team();
    await api.createPin(business.id, north, inNorth.membershipId, '2580');
    await api.sql(
      'UPDATE member_pins SET locked_at = now() WHERE membership_id = $1',
      [inNorth.membershipId],
    );
    const owner = await api.signIn(business.owner);

    const reply = await owner.get(path(business));

    expect(reply.status).toBe(200);
    expect(reply.body).toHaveLength(8);
    expect(
      reply.body.find(
        (m: { membershipId: string }) =>
          m.membershipId === inNorth.membershipId,
      ),
    ).toEqual({
      membershipId: inNorth.membershipId,
      userId: inNorth.id,
      name: 'C Norte',
      email: inNorth.email,
      roles: ['cashier'],
      storeIds: [north],
      active: true,
      revision: 1,
      isSelf: false,
      pins: [{ storeId: north, locked: true }],
    });
    expect(
      reply.body
        .filter((m: { isSelf: boolean }) => m.isSelf)
        .map((m: { userId: string }) => m.userId),
    ).toEqual([business.owner.id]);
    expect(JSON.stringify(reply.body)).not.toContain('argon2');
  });

  it('shows a limited admin who reaches their stores, and every owner', async () => {
    const { business, casa, north, northAdmin, everywhere } = await team();
    await api.createPin(business.id, casa, everywhere.membershipId, '2580');
    await api.createPin(business.id, north, everywhere.membershipId, '2580');
    const client = await api.signIn(northAdmin);

    const reply = await client.get(path(business));

    expect(reply.body.map((m: { name: string }) => m.name)).toEqual([
      'B Todos',
      'C Norte',
      'Dueña',
      'E Ambos',
      'F Admin Norte',
      'G Admin',
      'H Socio',
    ]);
    expect(reply.body[0].pins).toEqual([{ storeId: north, locked: false }]);
  });

  it.each(['cashier', 'stock', 'reception', 'professional'])(
    'is forbidden to the role %s',
    async (role) => {
      const member = await api.createMember(A.id, [role]);
      const client = await api.signIn(member);

      const reply = await client.get(path(A));

      expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    },
  );
});

describe('PATCH /businesses/:businessId/members/:membershipId', () => {
  it('changes roles and stores, sorted and without repetitions, and audits it', async () => {
    const { business, north, inCasa } = await team();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, inCasa.membershipId), {
      roles: ['stock', 'cashier', 'stock'],
      storeIds: [north.toUpperCase(), north],
      revision: 1,
    });

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      roles: ['cashier', 'stock'],
      storeIds: [north],
      active: true,
      revision: 2,
      isSelf: false,
    });
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        store_id: null,
        actor_user_id: business.owner.id,
        action: 'member.updated',
        entity: 'membership',
        entity_id: inCasa.membershipId,
        before: { roles: ['cashier'], storeIds: [business.storeId] },
        after: { roles: ['cashier', 'stock'], storeIds: [north] },
      }),
    ]);
  });

  it('deactivates and reactivates without deleting anything', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);
    const member = await api.signIn(inCasa);
    const url = path(business, inCasa.membershipId);
    const storesUrl = `/businesses/${business.id}/stores`;

    const off = await owner.patch(url, { active: false, revision: 1 });
    const locked = await member.get(storesUrl);
    const rowOff = await rowOf(inCasa.membershipId);
    const on = await owner.patch(url, { active: true, revision: 2 });

    expect(off.body).toMatchObject({ active: false, revision: 2 });
    expect(locked.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
    expect(rowOff).toMatchObject({ active: false, deactivated: true });
    expect(on.body).toMatchObject({ active: true, revision: 3 });
    expect(await rowOf(inCasa.membershipId)).toMatchObject({
      deactivated: false,
    });
    expect((await member.get(storesUrl)).status).toBe(200);
    expect(await api.auditOf(business.id)).toEqual([
      expect.objectContaining({
        action: 'member.deactivated',
        before: { active: true },
        after: { active: false },
      }),
      expect.objectContaining({ action: 'member.reactivated' }),
    ]);
  });

  it('neither bumps the revision nor audits when nothing changes', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, inCasa.membershipId), {
      roles: ['cashier'],
      storeIds: [business.storeId],
      active: true,
      revision: 1,
    });

    expect(reply.body).toMatchObject({ revision: 1 });
    expect(await api.auditOf(business.id)).toEqual([]);
  });

  it('answers MEMBER_CHANGED with the current revision', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, inCasa.membershipId), {
      roles: ['stock'],
      revision: 7,
    });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'MEMBER_CHANGED',
      details: { currentRevision: 1 },
    });
    expect(await rowOf(inCasa.membershipId)).toMatchObject({
      roles: ['cashier'],
    });
  });

  it('lets only one of two simultaneous changes of the same revision win', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);
    const admin = await api.createMember(business.id, ['manager']);
    const other = await api.signIn(admin);
    const url = path(business, inCasa.membershipId);

    const replies = await api.whileBlocked(lockBusiness(business.id), () => [
      owner.patch(url, { roles: ['stock'], revision: 1 }),
      other.patch(url, { roles: ['reception'], revision: 1 }),
    ]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 409]);
    expect(await api.auditOf(business.id)).toHaveLength(1);
  });

  it.each([NO_SUCH_ID, 'not-an-id'])(
    'answers MEMBER_NOT_FOUND to the membership %s',
    async (id) => {
      const owner = await api.signIn(A.owner);

      const reply = await owner.patch(path(A, id), {
        active: false,
        revision: 1,
      });

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'MEMBER_NOT_FOUND' });
    },
  );

  it('answers STORE_NOT_FOUND to a store of another business', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, inCasa.membershipId), {
      storeIds: [A.storeId],
      revision: 1,
    });

    expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    expect(await api.auditOf(business.id)).toEqual([]);
  });

  it.each<[string, object]>([
    ['no revision', { active: false }],
    ['no roles', { roles: [], revision: 1 }],
    ['an unknown role', { roles: ['admin'], revision: 1 }],
    ['null roles', { roles: null, revision: 1 }],
    ['a store that is not an id', { storeIds: ['casa'], revision: 1 }],
    ['active as text', { active: 'false', revision: 1 }],
    ['an unknown field', { userId: NO_SUCH_ID, revision: 1 }],
  ])('rejects %s', async (_case, body) => {
    const owner = await api.signIn(A.owner);
    const target = await api.createMember(A.id, ['cashier']);

    const reply = await owner.patch(path(A, target.membershipId), body);

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('is closed while the business is suspended', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);
    await api.sql(`UPDATE businesses SET status = 'suspended' WHERE id = $1`, [
      business.id,
    ]);

    const reply = await owner.patch(path(business, inCasa.membershipId), {
      active: false,
      revision: 1,
    });

    expect(reply.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
  });
});

describe('nobody gives themselves more permissions', () => {
  it.each<[string, string, object]>([
    ['a manager adds the owner role', 'manager', { roles: ['owner'] }],
    ['a manager adds a role', 'manager', { roles: ['manager', 'stock'] }],
    ['an owner drops theirs', 'owner', { roles: ['cashier'] }],
    ['an owner leaves', 'owner', { active: false }],
    ['a manager widens their stores', 'manager', { storeIds: [] }],
    ['someone sends what they already have', 'manager', { active: true }],
  ])('refuses when %s', async (_case, role, change) => {
    const business = await api.createBusiness();
    const self = await api.createMember(
      business.id,
      [role],
      [business.storeId],
    );
    const client = await api.signIn(self);
    const before = await api.snapshot(business.id);

    const reply = await client.patch(path(business, self.membershipId), {
      ...change,
      revision: 1,
    });

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'MEMBER_SELF_CHANGE' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('also when the own id comes in capitals', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(
      path(business, business.owner.membershipId.toUpperCase()),
      { active: false, revision: 1 },
    );

    expect(reply.body).toMatchObject({ code: 'MEMBER_SELF_CHANGE' });
  });

  /** Lo que pide `client` se rechaza y no cambia nada. */
  async function expectRefused(
    business: TestBusiness,
    client: Browser,
    target: TestMember,
    change: object,
    code = 'FORBIDDEN_ROLE',
  ) {
    const before = await api.snapshot(business.id);
    const reply = await client.patch(path(business, target.membershipId), {
      ...change,
      revision: 1,
    });
    expect(reply.body).toMatchObject({ code });
    expect(await api.snapshot(business.id)).toEqual(before);
  }

  it.each<[string, object]>([
    ['demote', { roles: ['cashier'] }],
    ['deactivate', { active: false }],
    ['widen', { storeIds: [] }],
  ])('does not let an admin %s an owner', async (_case, change) => {
    const { business, admin, casaOwner } = await team();
    const client = await api.signIn(admin);

    await expectRefused(business, client, casaOwner, change);
  });

  it('does not let an admin name an owner', async () => {
    const { business, admin, inCasa } = await team();
    const client = await api.signIn(admin);

    await expectRefused(business, client, inCasa, {
      roles: ['cashier', 'owner'],
    });
  });

  it('lets an owner name another owner', async () => {
    const { business, inCasa } = await team();
    const owner = await api.signIn(business.owner);

    const reply = await owner.patch(path(business, inCasa.membershipId), {
      roles: ['owner'],
      revision: 1,
    });

    expect(reply.status).toBe(200);
  });

  describe('a limited admin', () => {
    it('manages whoever stays inside their stores', async () => {
      const { business, northAdmin, inNorth } = await team();
      const client = await api.signIn(northAdmin);

      const reply = await client.patch(path(business, inNorth.membershipId), {
        roles: ['manager'],
        revision: 1,
      });

      expect(reply.status).toBe(200);
    });

    it.each(['everywhere', 'both'] as const)(
      'only reads someone who also reaches other stores (%s)',
      async (who) => {
        const members = await team();
        const client = await api.signIn(members.northAdmin);

        await expectRefused(members.business, client, members[who], {
          roles: ['manager'],
        });
        await expectRefused(members.business, client, members[who], {
          storeIds: [members.north],
        });
      },
    );

    it('does not see someone of other stores', async () => {
      const { business, northAdmin, inCasa } = await team();
      const client = await api.signIn(northAdmin);

      await expectRefused(
        business,
        client,
        inCasa,
        { active: false },
        'MEMBER_NOT_FOUND',
      );
    });

    it('does not give every store', async () => {
      const { business, northAdmin, inNorth } = await team();
      const client = await api.signIn(northAdmin);

      await expectRefused(business, client, inNorth, { storeIds: [] });
    });

    it('does not give a store that is not theirs', async () => {
      const { business, casa, north, northAdmin, inNorth } = await team();
      const client = await api.signIn(northAdmin);

      await expectRefused(
        business,
        client,
        inNorth,
        { storeIds: [north, casa] },
        'STORE_NOT_FOUND',
      );
    });
  });

  it('checks the role again inside the change', async () => {
    const { business, admin, inCasa } = await team();
    const client = await api.signIn(admin);

    const [reply] = await api.whileBlocked(
      async () => {
        await lockBusiness(business.id)();
        await api.sql(
          `UPDATE memberships SET roles = ARRAY['cashier'] WHERE id = $1`,
          [admin.membershipId],
        );
      },
      () => [
        client.patch(path(business, inCasa.membershipId), {
          roles: ['manager'],
          revision: 1,
        }),
      ],
    );

    expect(reply!.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    expect(await rowOf(inCasa.membershipId)).toMatchObject({
      roles: ['cashier'],
    });
  });
});

describe('a business never ends without an owner', () => {
  it.each<[string, object]>([
    ['demote', { roles: ['manager'] }],
    ['deactivate', { active: false }],
  ])(
    'when two owners %s each other at the same time',
    async (_case, change) => {
      const business = await api.createBusiness();
      const second = await api.createMember(business.id, ['owner']);
      const one = await api.signIn(business.owner);
      const two = await api.signIn(second);

      const replies = await api.whileBlocked(lockBusiness(business.id), () => [
        one.patch(path(business, second.membershipId), {
          ...change,
          revision: 1,
        }),
        two.patch(path(business, business.owner.membershipId), {
          ...change,
          revision: 1,
        }),
      ]);

      // La que pierde ya no tiene con qué: se comprueba dentro del cambio.
      const [won, lost] = [...replies].sort((a, b) => a.status - b.status);
      expect(won!.status).toBe(200);
      expect(['FORBIDDEN_ROLE', 'BUSINESS_NOT_FOUND']).toContain(
        lost!.body.code,
      );
      expect(await activeOwners(business.id)).toHaveLength(1);
      expect(await api.auditOf(business.id)).toHaveLength(1);
    },
  );

  it('answers LAST_OWNER and keeps the change out', async () => {
    const business = await api.createBusiness();
    const second = await api.createMember(business.id, ['owner']);
    const one = await api.signIn(business.owner);

    // La plataforma desactiva la cuenta de quien pide mientras espera: la otra
    // dueña es la única que todavía puede entrar.
    const [reply] = await api.whileBlocked(
      async () => {
        await lockBusiness(business.id)();
        await api.sql('UPDATE users SET active = false WHERE id = $1', [
          business.owner.id,
        ]);
      },
      () => [
        one.patch(path(business, second.membershipId), {
          active: false,
          revision: 1,
        }),
      ],
    );

    expect(reply!.status).toBe(409);
    expect(reply!.body).toMatchObject({ code: 'LAST_OWNER' });
    expect(await rowOf(second.membershipId)).toMatchObject({
      active: true,
      revision: 1,
    });
    expect(await api.auditOf(business.id)).toEqual([]);
  });
});
