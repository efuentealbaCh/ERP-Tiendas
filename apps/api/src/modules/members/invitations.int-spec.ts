import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Invitaciones (diseño de la fase 1, secciones 7.2, 9.1 y 9.3, decisión D1-B),
 * por HTTP contra PostgreSQL y Valkey reales. Los dos negocios usan los mismos
 * nombres.
 */
import {
  APP_URL,
  BusinessApi,
  NO_SUCH_ID,
  PASSWORD,
  tokenOf,
  type TestBusiness,
  type TestUser,
} from '../../../test/support/business-api';
import { InvitationRepository } from './invitation.repository';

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

const NEW_PASSWORD = 'mi primera frase muy privada';
let counter = 0;
const newEmail = () => `nueva${(counter += 1)}@ejemplo.cl`;

const path = (business: { id: string }, rest = '') =>
  `/businesses/${business.id}/invitations${rest}`;

/** Un negocio propio por caso: el límite de invitaciones es por negocio. */
const newBusiness = () => api.createBusiness();

async function invite(
  business: TestBusiness,
  data: { email?: string; roles?: string[]; storeIds?: string[] } = {},
  by: TestUser = business.owner,
) {
  const email = data.email ?? newEmail();
  const reply = await (
    await api.signIn(by)
  ).post(path(business), {
    email,
    roles: data.roles ?? ['cashier'],
    storeIds: data.storeIds ?? [],
  });
  return { email, reply };
}

/** Crea una invitación y devuelve su token, leído del correo encolado. */
async function invited(
  business: TestBusiness,
  data: Parameters<typeof invite>[1] = {},
) {
  const { email, reply } = await invite(business, data);
  expect(reply.status).toBe(201);
  return {
    email,
    id: reply.body.invitation.id as string,
    token: tokenOf(await api.lastEmailTo(email)),
  };
}

const preview = (token: string) =>
  api.visitor()('/auth/invitations/preview', { token });
const accept = (body: unknown) =>
  api.visitor()('/auth/invitations/accept', body);
const acceptNew = (token: string, name = 'Persona Nueva') =>
  accept({ token, name, password: NEW_PASSWORD });

const expire = (id: string) =>
  api.sql(
    `UPDATE invitations SET expires_at = now() - interval '1 second'
     WHERE id = $1`,
    [id],
  );

const entriesOf = async (businessId: string, action: string) =>
  (await api.auditOf(businessId)).filter((entry) => entry.action === action);

describe('isolation between businesses', () => {
  it.each<[string, (id: string) => string, unknown]>([
    ['GET', () => path(A), undefined],
    [
      'POST',
      () => path(A),
      { email: 'intrusa@ejemplo.cl', roles: ['cashier'], storeIds: [] },
    ],
    ['POST', (id) => path(A, `/${id}/resend`), undefined],
    ['POST', (id) => path(A, `/${id}/revoke`), undefined],
  ])(
    'answers 404 to the owner of another business on %s and changes nothing',
    async (method, url, body) => {
      const business = await newBusiness();
      A = business;
      const { id } = await invited(business);
      const intruder = await api.signIn(B.owner);
      const before = await api.snapshot(business.id);

      const reply = await intruder.request(method, url(id), body);

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
      expect(await api.snapshot(business.id)).toEqual(before);
    },
  );

  it.each(['resend', 'revoke'])(
    'answers 404 to an invitation of another business on %s under its own',
    async (action) => {
      const business = await newBusiness();
      const { id } = await invited(business);
      const intruder = await api.signIn(B.owner);
      const before = await api.snapshot(business.id);

      const reply = await intruder.request('POST', path(B, `/${id}/${action}`));

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      expect(await api.snapshot(business.id)).toEqual(before);
    },
  );

  it('lists only the invitations of its own business', async () => {
    const business = await newBusiness();
    await invited(business);

    const reply = await (await api.signIn(B.owner)).get(path(B));

    expect(reply.body).toEqual([]);
  });

  it('does not open a token under another business', async () => {
    const business = await newBusiness();
    const { token } = await invited(business);
    const forged = `${B.id}.${token.split('.')[1]}`;
    const before = await api.snapshot(B.id);

    for (const reply of [await preview(forged), await acceptNew(forged)]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
    }
    expect(await api.snapshot(B.id)).toEqual(before);
  });

  it('filters every query by business, also without row-level security', async () => {
    const business = await newBusiness();
    const { id } = await invited(business);
    const repository = new InvitationRepository();
    const tx = api.unguardedTx();
    const [row] = await api.sql<{ token_hash: Buffer; email: string }>(
      'SELECT token_hash, email FROM invitations WHERE id = $1',
      [id],
    );

    expect(await repository.listOpen(tx, B.id)).toEqual([]);
    expect(await repository.lockById(tx, B.id, id)).toBeNull();
    expect(
      await repository.findByTokenHash(tx, B.id, row!.token_hash),
    ).toBeNull();
    expect(await repository.findOpenByEmail(tx, B.id, row!.email)).toBeNull();
    expect(await repository.rotate(tx, B.id, id, row!.token_hash)).toBeNull();
    expect(await repository.revoke(tx, B.id, id, B.owner.id)).toBe(false);
    expect(await repository.accept(tx, B.id, id, B.owner.id)).toBe(false);
  });
});

describe('creating an invitation', () => {
  it('stores it for 24 hours, audits it and queues the email', async () => {
    const business = await newBusiness();
    const email = newEmail();

    const { reply } = await invite(business, {
      email: `  ${email.toUpperCase()} `,
      roles: ['stock', 'cashier', 'stock'],
      storeIds: [business.storeId.toUpperCase(), business.storeId],
    });

    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      delivery: 'queued',
      invitation: {
        id: expect.any(String),
        email,
        roles: ['cashier', 'stock'],
        storeIds: [business.storeId],
        status: 'pending',
        expiresAt: expect.any(String),
        invitedByName: 'Dueña',
        sentCount: 1,
        createdAt: expect.any(String),
      },
    });
    const { id, createdAt, expiresAt } = reply.body.invitation;
    expect(Date.parse(expiresAt) - Date.parse(createdAt)).toBe(86_400_000);
    expect(await entriesOf(business.id, 'invitation.created')).toEqual([
      expect.objectContaining({
        entity_id: id,
        actor_kind: 'member',
        actor_user_id: business.owner.id,
        after: {
          roles: ['cashier', 'stock'],
          storeIds: [business.storeId],
          expiresAt,
        },
      }),
    ]);
    const queued = await api.lastEmailTo(email);
    expect(queued.id).toBe(`email-invitation-${id}-1`);
    expect(queued.data).toMatchObject({
      to: email,
      businessName: 'Almacén',
      inviterName: 'Dueña',
      roles: ['cashier', 'stock'],
      expiresAt,
    });
    expect(queued.data.link.startsWith(`${APP_URL}/invitacion#token=`)).toBe(
      true,
    );
    expect(api.log.output()).not.toContain(email);
    expect(api.log.output()).not.toContain(tokenOf(queued).split('.')[1]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['no roles', { roles: [] }],
    ['an unknown role', { roles: ['admin'] }],
    ['no store list', { storeIds: undefined }],
    ['a store that is not an id', { storeIds: ['x'] }],
    ['a bad email', { email: 'sin-arroba' }],
    ['an unknown field', { businessId: NO_SUCH_ID }],
  ])('rejects %s', async (_case, change) => {
    const owner = await api.signIn(B.owner);
    const before = await api.snapshot(B.id);

    const reply = await owner.post(path(B), {
      email: newEmail(),
      roles: ['cashier'],
      storeIds: [],
      ...change,
    });

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await api.snapshot(B.id)).toEqual(before);
  });

  it('rejects a store of another business or an unknown one', async () => {
    const business = await newBusiness();
    for (const storeId of [B.storeId, NO_SUCH_ID]) {
      const { reply } = await invite(business, { storeIds: [storeId] });

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'STORE_NOT_FOUND' });
    }
    expect((await api.snapshot(business.id)).invitations).toEqual([]);
  });

  it('refuses an email that is already an active member', async () => {
    const business = await newBusiness();
    const cashier = await api.createMember(business.id, ['cashier']);

    const { reply } = await invite(business, { email: cashier.email });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'ALREADY_MEMBER' });
  });

  it('keeps one open invitation per email, also when it expired', async () => {
    const business = await newBusiness();
    const first = await invited(business);
    await expire(first.id);

    const { reply } = await invite(business, { email: first.email });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({
      code: 'INVITATION_PENDING',
      details: { invitationId: first.id },
    });
  });

  it('creates only one of two simultaneous invitations', async () => {
    const business = await newBusiness();
    const email = newEmail();
    const owner = await api.signIn(business.owner);
    const send = () =>
      owner.post(path(business), { email, roles: ['stock'], storeIds: [] });

    const replies = await api.whileBlocked(
      () =>
        api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]),
      () => [send(), send()],
    );

    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await api.emailsTo(email)).toHaveLength(1);
  });

  it.each(['cashier', 'stock', 'reception', 'professional'])(
    'does not let a %s see or send invitations',
    async (role) => {
      const business = await newBusiness();
      const member = await api.createMember(business.id, [role]);
      const browser = await api.signIn(member);

      for (const reply of [
        await browser.get(path(business)),
        (await invite(business, {}, member)).reply,
      ]) {
        expect(reply.status).toBe(403);
        expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      }
    },
  );

  it('does not let a manager invite an owner', async () => {
    const business = await newBusiness();
    const manager = await api.createMember(business.id, ['manager']);

    const { reply } = await invite(
      business,
      { roles: ['cashier', 'owner'] },
      manager,
    );

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    expect((await api.snapshot(business.id)).invitations).toEqual([]);
  });

  it('is refused while the business is suspended', async () => {
    const business = await newBusiness();
    const { id } = await invited(business);
    await api.sql(`UPDATE businesses SET status = 'suspended' WHERE id = $1`, [
      business.id,
    ]);
    const owner = await api.signIn(business.owner);

    for (const reply of [
      (await invite(business)).reply,
      await owner.request('POST', path(business, `/${id}/resend`)),
      await owner.request('POST', path(business, `/${id}/revoke`)),
    ]) {
      expect(reply.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    }
    expect((await owner.get(path(business))).status).toBe(200);
  });

  it('allows 30 a hour per business, counting creations and resends', async () => {
    const business = await newBusiness();
    const { id } = await invited(business);
    const owner = await api.signIn(business.owner);
    const resend = () => owner.request('POST', path(business, `/${id}/resend`));
    for (let i = 0; i < 29; i++) {
      expect((await resend()).status).toBe(200);
    }

    const reply = (await invite(business)).reply;

    expect(reply.status).toBe(429);
    expect((await resend()).status).toBe(429);
    // Listar y revocar no gastan el cupo, y otro negocio no se ve afectado.
    expect((await owner.get(path(business))).status).toBe(200);
    expect((await invite(await newBusiness())).reply.status).toBe(201);
  });
});

describe('a manager limited to some stores', () => {
  async function scenario() {
    const business = await newBusiness();
    const mine = await api.createStore(business.id, 'Sucursal Norte');
    const manager = await api.createMember(business.id, ['manager'], [mine]);
    return {
      business,
      mine,
      manager,
      other: business.storeId,
      browser: await api.signIn(manager),
    };
  }

  it('invites only to its own stores', async () => {
    const { business, manager, mine, other } = await scenario();
    const send = async (storeIds: string[]) =>
      (await invite(business, { storeIds }, manager)).reply;

    expect((await send([mine])).status).toBe(201);
    expect((await send([other])).body).toMatchObject({
      code: 'STORE_NOT_FOUND',
    });
    expect((await send([mine, other])).body).toMatchObject({
      code: 'STORE_NOT_FOUND',
    });
    // Sin locales es «todos»: más de lo que tiene.
    expect((await send([])).body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });

  it('sees and manages only the invitations within its stores', async () => {
    const { business, browser, mine, other } = await scenario();
    const own = await invited(business, { storeIds: [mine] });
    const hidden = [
      await invited(business, { storeIds: [other] }),
      await invited(business, { storeIds: [mine, other] }),
      await invited(business, { storeIds: [] }),
    ];
    const before = await api.snapshot(business.id);

    const list = await browser.get(path(business));

    expect(list.body.map((i: { id: string }) => i.id)).toEqual([own.id]);
    for (const invitation of hidden) {
      for (const action of ['resend', 'revoke']) {
        const reply = await browser.request(
          'POST',
          path(business, `/${invitation.id}/${action}`),
        );
        expect(reply.body).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      }
    }
    expect(await api.snapshot(business.id)).toEqual(before);
    expect(
      (await browser.request('POST', path(business, `/${own.id}/revoke`)))
        .status,
    ).toBe(204);
  });

  it('does not learn the id of a pending invitation it cannot see', async () => {
    const { business, manager, mine } = await scenario();
    const hidden = await invited(business, { storeIds: [] });

    const { reply } = await invite(
      business,
      { email: hidden.email, storeIds: [mine] },
      manager,
    );

    expect(reply.body).toMatchObject({ code: 'INVITATION_PENDING' });
    expect(reply.body.details).toBeUndefined();
  });

  it('can read but not touch an owner invitation when it has every store', async () => {
    const business = await newBusiness();
    const manager = await api.createMember(business.id, ['manager']);
    const owner = await invited(business, { roles: ['owner'] });
    const browser = await api.signIn(manager);
    const before = await api.snapshot(business.id);

    expect((await browser.get(path(business))).body).toHaveLength(1);
    for (const action of ['resend', 'revoke']) {
      const reply = await browser.request(
        'POST',
        path(business, `/${owner.id}/${action}`),
      );
      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    }
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});

describe('listing, resending and revoking', () => {
  it('lists the open invitations, newest first, marking the expired ones', async () => {
    const business = await newBusiness();
    const expired = await invited(business);
    await expire(expired.id);
    const revoked = await invited(business);
    const accepted = await invited(business);
    const pending = await invited(business);
    const owner = await api.signIn(business.owner);
    await owner.request('POST', path(business, `/${revoked.id}/revoke`));
    await acceptNew(accepted.token);

    const reply = await owner.get(path(business));

    expect(
      reply.body.map((i: { id: string; status: string }) => [i.id, i.status]),
    ).toEqual([
      [pending.id, 'pending'],
      [expired.id, 'expired'],
    ]);
  });

  it('resends an expired invitation: new token, 24 more hours', async () => {
    const business = await newBusiness();
    const first = await invited(business);
    await expire(first.id);
    const owner = await api.signIn(business.owner);

    const reply = await owner.request(
      'POST',
      path(business, `/${first.id}/resend`),
    );

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      delivery: 'queued',
      invitation: { id: first.id, status: 'pending', sentCount: 2 },
    });
    const queued = await api.lastEmailTo(first.email);
    expect(queued.id).toBe(`email-invitation-${first.id}-2`);
    expect((await preview(first.token)).status).toBe(404);
    expect((await preview(tokenOf(queued))).status).toBe(200);
    expect(await entriesOf(business.id, 'invitation.resent')).toEqual([
      expect.objectContaining({
        entity_id: first.id,
        before: { expiresAt: expect.any(String), sentCount: 1 },
        after: {
          expiresAt: reply.body.invitation.expiresAt,
          sentCount: 2,
        },
      }),
    ]);
  });

  it('revokes an invitation, whose link stops working', async () => {
    const business = await newBusiness();
    const { id, token, email } = await invited(business);
    const owner = await api.signIn(business.owner);
    const revoke = () => owner.request('POST', path(business, `/${id}/revoke`));

    expect((await revoke()).status).toBe(204);

    for (const reply of [
      await preview(token),
      await acceptNew(token),
      await revoke(),
      await owner.request('POST', path(business, `/${id}/resend`)),
    ]) {
      expect(reply.status).toBe(410);
      expect(reply.body).toMatchObject({
        code: 'INVITATION_UNAVAILABLE',
        details: { reason: 'revoked' },
      });
    }
    expect(await entriesOf(business.id, 'invitation.revoked')).toEqual([
      expect.objectContaining({
        entity_id: id,
        before: { status: 'pending' },
        after: { status: 'revoked' },
      }),
    ]);
    // Se puede volver a invitar.
    expect((await invite(business, { email })).reply.status).toBe(201);
  });

  it.each(['not-an-id', NO_SUCH_ID])(
    'answers 404 to the invitation %s',
    async (id) => {
      const owner = await api.signIn(B.owner);

      const reply = await owner.request('POST', path(B, `/${id}/resend`));

      expect(reply.body).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
    },
  );
});

describe('previewing an invitation', () => {
  it('shows what the person is joining', async () => {
    const business = await newBusiness();
    const { email, token } = await invited(business, {
      roles: ['cashier'],
      storeIds: [business.storeId],
    });

    const reply = await preview(token);

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      businessName: 'Almacén',
      email,
      roles: ['cashier'],
      storeNames: ['Casa Matriz'],
      accountExists: false,
      expiresAt: expect.any(String),
    });
  });

  it.each([
    'abc',
    '',
    `${NO_SUCH_ID}.${'a'.repeat(43)}`,
    `no-uuid.${'a'.repeat(43)}`,
    `${NO_SUCH_ID}.${'a'.repeat(43)}.extra`,
  ])('answers 404 to the token «%s»', async (token) => {
    const reply = await preview(token);

    expect([400, 404]).toContain(reply.status);
    if (token) {
      expect(reply.body).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
    }
  });

  it('explains why a link no longer works', async () => {
    const business = await newBusiness();
    const expired = await invited(business);
    await expire(expired.id);

    for (const reply of [
      await preview(expired.token),
      await acceptNew(expired.token),
    ]) {
      expect(reply.status).toBe(410);
      expect(reply.body).toMatchObject({
        code: 'INVITATION_UNAVAILABLE',
        details: { reason: 'expired' },
      });
    }
  });
});

describe('accepting with a new account', () => {
  it('creates the account and the membership and signs the person in', async () => {
    const business = await newBusiness();
    const { id, email, token } = await invited(business, {
      roles: ['cashier'],
      storeIds: [business.storeId],
    });

    const reply = await acceptNew(token, '  Camila   Rojas ');

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      user: {
        id: expect.any(String),
        name: 'Camila Rojas',
        email,
        isPlatformAdmin: false,
      },
      memberships: [
        expect.objectContaining({
          businessId: business.id,
          roles: ['cashier'],
          storeIds: [business.storeId],
        }),
      ],
      acting: null,
    });
    expect(
      reply.cookies.some((c) => c.includes('better-auth.session_token=')),
    ).toBe(true);
    const me = await fetch(`${api.base}/auth/me`, {
      headers: {
        cookie: reply.cookies.map((c) => c.split(';')[0]).join('; '),
        'x-forwarded-for': api.newIp(),
      },
    });
    expect(me.status).toBe(200);
    const [user] = await api.sql(
      `SELECT email_verified_at IS NOT NULL AS verified FROM users
       WHERE email = $1`,
      [email],
    );
    expect(user).toEqual({ verified: true });
    const membershipId = reply.body.memberships[0].membershipId as string;
    expect(await entriesOf(business.id, 'member.joined')).toEqual([
      expect.objectContaining({
        entity: 'membership',
        entity_id: membershipId,
        actor_kind: 'member',
        actor_user_id: reply.body.user.id,
        actor_name: 'Camila Rojas',
        before: null,
        after: {
          userId: reply.body.user.id,
          roles: ['cashier'],
          storeIds: [business.storeId],
          active: true,
          invitationId: id,
        },
      }),
    ]);
    expect(api.log.output()).not.toContain(NEW_PASSWORD);
  });

  it('works only once', async () => {
    const business = await newBusiness();
    const { token } = await invited(business);
    await acceptNew(token);

    for (const reply of [await acceptNew(token), await preview(token)]) {
      expect(reply.status).toBe(410);
      expect(reply.body).toMatchObject({ details: { reason: 'accepted' } });
    }
  });

  it('lets only one of two simultaneous acceptances win', async () => {
    const business = await newBusiness();
    const { token, email } = await invited(business);

    const replies = await api.whileBlocked(
      () =>
        api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]),
      () => [acceptNew(token), acceptNew(token)],
    );

    expect(replies.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(
      await api.sql('SELECT id FROM users WHERE email = $1', [email]),
    ).toHaveLength(1);
    expect(await entriesOf(business.id, 'member.joined')).toHaveLength(1);
  });

  it('asks for the password if the account was created meanwhile', async () => {
    const business = await newBusiness();
    const { token, email } = await invited(business);

    // La inserción sin confirmar hace esperar a la de la api en el índice único.
    const [reply] = await api.whileBlocked(
      () =>
        api.sql(`INSERT INTO users (email, name) VALUES ($1, 'Otra Vía')`, [
          email,
        ]),
      () => [acceptNew(token)],
    );

    expect(reply!.status).toBe(401);
    expect(reply!.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect((await api.snapshot(business.id)).memberships).toHaveLength(1);
    expect((await preview(token)).status).toBe(200);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['no name', { name: undefined }, 'VALIDATION_FAILED'],
    ['an invisible name', { name: '​' }, 'VALIDATION_FAILED'],
    ['no password', { password: undefined }, 'VALIDATION_FAILED'],
    ['a short password', { password: 'corta' }, 'WEAK_PASSWORD'],
  ])('rejects %s and creates nothing', async (_case, change, code) => {
    const business = await newBusiness();
    const { token, email } = await invited(business);
    const before = await api.snapshot(business.id);

    const reply = await accept({
      token,
      name: 'Persona',
      password: NEW_PASSWORD,
      ...change,
    });

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code });
    expect(await api.snapshot(business.id)).toEqual(before);
    expect(
      await api.sql('SELECT id FROM users WHERE email = $1', [email]),
    ).toEqual([]);
    expect(reply.cookies).toEqual([]);
  });

  it('rejects a password equal to the email', async () => {
    const business = await newBusiness();
    const email = `persona.con.un.correo.largo@ejemplo.cl`;
    const { token } = await invited(business, { email });

    const reply = await accept({ token, name: 'P', password: email });

    expect(reply.body).toMatchObject({
      code: 'WEAK_PASSWORD',
      details: { reason: 'contains_identity' },
    });
  });

  it('is refused while the business is suspended', async () => {
    const business = await newBusiness();
    const { token } = await invited(business);
    await api.sql(`UPDATE businesses SET status = 'suspended' WHERE id = $1`, [
      business.id,
    ]);
    const before = await api.snapshot(business.id);

    const reply = await acceptNew(token);

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});

describe('accepting with an existing account', () => {
  const accountOf = (userId: string) =>
    api.sql('SELECT * FROM users WHERE id = $1', [userId]);

  it('asks for its password and only adds the membership', async () => {
    const business = await newBusiness();
    const user = await api.createUser('Nombre Original');
    const { token } = await invited(business, { email: user.email });
    const account = await accountOf(user.id);

    expect((await preview(token)).body).toMatchObject({ accountExists: true });
    const reply = await accept({
      token,
      name: 'Otro Nombre',
      password: PASSWORD,
    });

    expect(reply.status).toBe(200);
    expect(reply.body.user).toMatchObject({
      id: user.id,
      name: 'Nombre Original',
    });
    expect(
      reply.cookies.some((c) => c.includes('better-auth.session_token=')),
    ).toBe(true);
    expect(await accountOf(user.id)).toEqual(account);
  });

  it.each<[string, string, boolean]>([
    ['a wrong password', 'esta no es la clave correcta', true],
    ['a deactivated account', PASSWORD, false],
  ])('rejects %s', async (_case, password, active) => {
    const business = await newBusiness();
    const user = await api.createUser();
    await api.sql('UPDATE users SET active = $2 WHERE id = $1', [
      user.id,
      active,
    ]);
    const { token } = await invited(business, { email: user.email });
    const before = await api.snapshot(business.id);

    const reply = await accept({ token, password });

    expect(reply.status).toBe(401);
    expect(reply.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await api.snapshot(business.id)).toEqual(before);
    expect(reply.cookies).toEqual([]);
  });

  it('reactivates a membership with the roles of the invitation', async () => {
    const business = await newBusiness();
    const former = await api.createMember(business.id, ['manager']);
    await api.sql(
      `UPDATE memberships SET active = false, deactivated_at = now()
       WHERE id = $1`,
      [former.membershipId],
    );
    const { token, id } = await invited(business, {
      email: former.email,
      roles: ['stock'],
      storeIds: [business.storeId],
    });

    const reply = await accept({ token, password: PASSWORD });

    expect(reply.status).toBe(200);
    expect(
      await api.sql(
        `SELECT roles, store_ids, active, deactivated_at, revision
         FROM memberships WHERE id = $1`,
        [former.membershipId],
      ),
    ).toEqual([
      {
        roles: ['stock'],
        store_ids: [business.storeId],
        active: true,
        deactivated_at: null,
        revision: 2,
      },
    ]);
    expect(await entriesOf(business.id, 'member.joined')).toEqual([
      expect.objectContaining({
        entity_id: former.membershipId,
        after: expect.objectContaining({ invitationId: id }),
      }),
    ]);
  });

  it('refuses someone who became an active member meanwhile', async () => {
    const business = await newBusiness();
    const user = await api.createUser();
    const { token } = await invited(business, { email: user.email });
    await api.sql(
      `INSERT INTO memberships (business_id, user_id, roles)
       VALUES ($1, $2, ARRAY['stock'])`,
      [business.id, user.id],
    );
    const before = await api.snapshot(business.id);

    const reply = await accept({ token, password: PASSWORD });

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'ALREADY_MEMBER' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});
