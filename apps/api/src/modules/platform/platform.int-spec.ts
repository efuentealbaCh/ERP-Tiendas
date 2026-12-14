import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Las rutas del operador (diseño de la fase 1, secciones 7.1 y 9.2), por HTTP
 * contra PostgreSQL y Valkey reales. La api usa el rol `erp_platform`, así que
 * estas pruebas también comprueban que sus permisos alcanzan.
 */
import { createHash } from 'node:crypto';
import {
  BusinessApi,
  NO_SUCH_ID,
  tokenOf,
  type Browser,
  type TestUser,
} from '../../../test/support/business-api';

let api: BusinessApi;
let operator: TestUser;
let platform: Browser;

beforeAll(async () => {
  api = await BusinessApi.start();
  operator = await api.createOperator();
  platform = await api.signIn(operator);
});

afterAll(async () => {
  await api?.stop();
});

let counter = 0;
const newEmail = () => `invitada${(counter += 1)}@ejemplo.cl`;

async function createBusiness(name = 'Minimarket', ownerEmail = newEmail()) {
  const reply = await platform.post('/platform/businesses', {
    name,
    ownerEmail,
  });
  expect(reply.status).toBe(201);
  return { id: reply.body.business.id as string, ownerEmail, reply };
}

const suspend = (id: string, body: unknown = { reason: 'No ha pagado' }) =>
  platform.post(`/platform/businesses/${id}/suspend`, body);
const reactivate = (id: string, body: unknown = {}) =>
  platform.post(`/platform/businesses/${id}/reactivate`, body);
const inviteOwner = (id: string, email: string) =>
  platform.post(`/platform/businesses/${id}/owner-invitations`, { email });

describe('who reaches the platform routes', () => {
  const routes: [string, (id: string) => string, unknown][] = [
    ['GET', () => '/platform/businesses', undefined],
    [
      'POST',
      () => '/platform/businesses',
      { name: 'Intruso', ownerEmail: 'intruso@ejemplo.cl' },
    ],
    ['GET', (id) => `/platform/businesses/${id}`, undefined],
    ['POST', (id) => `/platform/businesses/${id}/suspend`, { reason: 'x' }],
    ['POST', (id) => `/platform/businesses/${id}/reactivate`, {}],
    [
      'POST',
      (id) => `/platform/businesses/${id}/owner-invitations`,
      { email: 'intruso@ejemplo.cl' },
    ],
  ];

  it.each(routes)(
    'answers 404 to a business owner on %s and changes nothing',
    async (method, url, body) => {
      const business = await api.createBusiness();
      const owner = await api.signIn(business.owner);
      const before = await api.snapshot(business.id);
      const count = () => api.sql('SELECT id FROM businesses');
      const businesses = (await count()).length;

      const reply = await owner.request(method, url(business.id), body);

      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'NOT_FOUND' });
      expect(await api.snapshot(business.id)).toEqual(before);
      expect(await count()).toHaveLength(businesses);
    },
  );

  it('answers 401 without a session', async () => {
    const reply = await api.visitor()('/platform/businesses', {
      name: 'x',
      ownerEmail: 'x@ejemplo.cl',
    });

    expect(reply.status).toBe(401);
  });

  it('hides them from the operator while a cashier is active', async () => {
    const other = await api.createOperator();
    const browser = await api.signIn(other);
    const business = await api.createBusiness();
    const cashier = await api.createMember(business.id, ['cashier']);
    await api.setActingCashier(
      other.id,
      business.id,
      business.storeId,
      cashier.membershipId,
    );

    expect((await browser.get('/platform/businesses')).status).toBe(404);
  });
});

describe('creating a business', () => {
  it('creates it with one owner invitation and nothing else', async () => {
    const ownerEmail = newEmail();

    const reply = await platform.post('/platform/businesses', {
      name: '  Botillería   El Roble ',
      rut: '76.123.456-0',
      ownerEmail: ` ${ownerEmail.toUpperCase()} `,
    });

    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      delivery: 'queued',
      business: {
        id: expect.any(String),
        name: 'Botillería El Roble',
        rut: '76123456-0',
        status: 'active',
        createdAt: expect.any(String),
        owner: { state: 'invited', email: ownerEmail, name: null },
      },
    });
    const id = reply.body.business.id as string;
    expect(
      await api.sql(
        `SELECT email, roles, store_ids, invited_by_user_id, invited_by_name,
                sent_count,
                round(extract(epoch FROM expires_at - created_at) / 3600) AS hours
         FROM invitations WHERE business_id = $1`,
        [id],
      ),
    ).toEqual([
      {
        email: ownerEmail,
        roles: ['owner'],
        store_ids: [],
        invited_by_user_id: operator.id,
        invited_by_name: 'Plataforma',
        sent_count: 1,
        hours: '24',
      },
    ]);
    const data = await api.snapshot(id);
    expect([data.stores, data.modules, data.memberships]).toEqual([[], [], []]);
    const [created] = await api.sql(
      'SELECT created_by_user_id FROM businesses WHERE id = $1',
      [id],
    );
    expect(created).toEqual({ created_by_user_id: operator.id });
  });

  it('audits both changes as the platform, without the email', async () => {
    const { id, ownerEmail } = await createBusiness('Almacén Auditado');

    const entries = await api.auditOf(id);

    expect(entries).toEqual([
      expect.objectContaining({
        action: 'business.created',
        entity: 'business',
        entity_id: id,
        actor_kind: 'platform',
        actor_user_id: operator.id,
        actor_name: 'Plataforma',
        before: null,
        after: { name: 'Almacén Auditado', rut: null, status: 'active' },
        request_id: expect.any(String),
      }),
      expect.objectContaining({
        action: 'invitation.created',
        entity: 'invitation',
        actor_kind: 'platform',
        after: {
          roles: ['owner'],
          storeIds: [],
          expiresAt: expect.any(String),
        },
      }),
    ]);
    expect(JSON.stringify(entries)).not.toContain(ownerEmail);
  });

  it('queues the invitation with a link whose secret is only hashed', async () => {
    const { id, ownerEmail } = await createBusiness('Con Correo');
    const [invitation] = await api.sql<{ id: string; token_hash: Buffer }>(
      'SELECT id, token_hash FROM invitations WHERE business_id = $1',
      [id],
    );

    const emails = await api.emailsTo(ownerEmail);

    expect(emails).toHaveLength(1);
    const email = emails[0]!;
    expect(email.id).toBe(`email-invitation-${invitation!.id}-1`);
    expect(email.name).toBe('invitation');
    expect(email.data).toEqual({
      to: ownerEmail,
      link: expect.stringMatching(
        /^https:\/\/erp\.test\/invitacion#token=[0-9a-f-]{36}\.[\w-]{43}$/,
      ),
      expiresAt: expect.any(String),
      businessName: 'Con Correo',
      inviterName: 'Plataforma',
      roles: ['owner'],
    });
    expect(email.opts).toMatchObject({
      attempts: 5,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: { age: 3600 },
      removeOnFail: false,
    });
    const [businessId, secret] = tokenOf(email).split('.');
    expect(businessId).toBe(id);
    expect(invitation!.token_hash).toEqual(
      createHash('sha256').update(secret!).digest(),
    );
    // Ni el correo ni el enlace llegan al log.
    expect(api.log.output()).not.toContain(ownerEmail);
    expect(api.log.output()).not.toContain(secret);
  });

  it.each<[string, unknown, string]>([
    ['no name', { ownerEmail: 'a@ejemplo.cl' }, 'VALIDATION_FAILED'],
    [
      'an invisible name',
      { name: '​ ', ownerEmail: 'a@ejemplo.cl' },
      'VALIDATION_FAILED',
    ],
    ['no email', { name: 'A' }, 'VALIDATION_FAILED'],
    [
      'a bad email',
      { name: 'A', ownerEmail: 'sin-arroba' },
      'VALIDATION_FAILED',
    ],
    [
      'a list of emails',
      { name: 'A', ownerEmail: 'a@ejemplo.cl, b@ejemplo.cl' },
      'VALIDATION_FAILED',
    ],
    [
      'an unknown field',
      { name: 'A', ownerEmail: 'a@ejemplo.cl', status: 'suspended' },
      'VALIDATION_FAILED',
    ],
    [
      'a bad RUT',
      { name: 'A', ownerEmail: 'a@ejemplo.cl', rut: '76.123.456-1' },
      'INVALID_RUT',
    ],
  ])('rejects %s', async (_case, body, code) => {
    const before = (await api.sql('SELECT id FROM businesses')).length;

    const reply = await platform.post('/platform/businesses', body);

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code });
    expect(await api.sql('SELECT id FROM businesses')).toHaveLength(before);
  });
});

describe('listing businesses', () => {
  it('describes the owner of each one in every state', async () => {
    const invited = await createBusiness('Estado Invitado');
    const expired = await createBusiness('Estado Vencido');
    await api.sql(
      `UPDATE invitations SET expires_at = now() - interval '1 minute'
       WHERE business_id = $1`,
      [expired.id],
    );
    const none = await createBusiness('Estado Sin Nada');
    await api.sql(
      'UPDATE invitations SET revoked_at = now() WHERE business_id = $1',
      [none.id],
    );
    const active = await api.createBusiness('Estado Activo');
    // Un cajero no cuenta ni se muestra.
    await api.createMember(active.id, ['cashier']);

    const reply = await platform.get('/platform/businesses?q=estado');

    expect(reply.status).toBe(200);
    const owners = Object.fromEntries(
      reply.body.items.map((b: { name: string; owner: unknown }) => [
        b.name,
        b.owner,
      ]),
    );
    expect(owners).toEqual({
      'Estado Invitado': {
        state: 'invited',
        email: invited.ownerEmail,
        name: null,
      },
      'Estado Vencido': {
        state: 'invitation_expired',
        email: expired.ownerEmail,
        name: null,
      },
      'Estado Sin Nada': { state: 'none', email: null, name: null },
      'Estado Activo': {
        state: 'active',
        email: active.owner.email,
        name: 'Dueña',
      },
    });
    expect(reply.body.nextCursor).toBeNull();
  });

  it('ignores case and accents when searching, but not the ñ', async () => {
    await createBusiness('Peluquería Ñandú');
    const find = async (q: string) =>
      (
        await platform.get(`/platform/businesses?q=${encodeURIComponent(q)}`)
      ).body.items.map((b: { name: string }) => b.name);

    expect(await find('PELUQUERIA ñan')).toEqual(['Peluquería Ñandú']);
    expect(await find('nandu')).toEqual([]);
    // Los comodines de LIKE son texto.
    expect(await find('%')).toEqual([]);
  });

  it('filters by status and pages from the newest one', async () => {
    const first = await createBusiness('Pagina Uno');
    const second = await createBusiness('Pagina Dos');
    const third = await createBusiness('Pagina Tres');
    await suspend(second.id);

    const page = await platform.get('/platform/businesses?q=pagina&limit=2');
    const rest = await platform.get(
      `/platform/businesses?q=pagina&limit=2&cursor=${page.body.nextCursor}`,
    );
    const suspended = await platform.get(
      '/platform/businesses?q=pagina&status=suspended',
    );

    const ids = (reply: { body: { items: { id: string }[] } }) =>
      reply.body.items.map((b) => b.id);
    expect(ids(page)).toEqual([third.id, second.id]);
    expect(ids(rest)).toEqual([first.id]);
    expect(rest.body.nextCursor).toBeNull();
    expect(ids(suspended)).toEqual([second.id]);
  });

  it.each(['limit=0', 'limit=101', 'status=gone', 'cursor=abc', 'other=1'])(
    'rejects the filter %s',
    async (query) => {
      const reply = await platform.get(`/platform/businesses?${query}`);

      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    },
  );

  it('returns one business, and 404 for an unknown or malformed id', async () => {
    const { id } = await createBusiness('Ficha');

    expect((await platform.get(`/platform/businesses/${id}`)).body).toEqual(
      expect.objectContaining({ id, name: 'Ficha' }),
    );
    for (const missing of [NO_SUCH_ID, 'not-an-id']) {
      const reply = await platform.get(`/platform/businesses/${missing}`);
      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
    }
  });
});

describe('suspending and reactivating', () => {
  it('leaves the business read only until it is reactivated', async () => {
    const business = await api.createBusiness('Moroso');
    const owner = await api.signIn(business.owner);
    const rename = () =>
      owner.patch(`/businesses/${business.id}`, {
        name: 'Otro',
        revision: 3,
      });

    const suspended = await suspend(business.id, { reason: '  Sin pago\n ' });

    expect(suspended.status).toBe(200);
    expect(suspended.body).toMatchObject({ status: 'suspended' });
    expect((await owner.get(`/businesses/${business.id}`)).status).toBe(200);
    expect((await rename()).body).toMatchObject({ code: 'BUSINESS_SUSPENDED' });

    const reactivated = await reactivate(business.id);

    expect(reactivated.body).toMatchObject({ status: 'active' });
    expect((await rename()).status).toBe(200);
    expect((await api.auditOf(business.id)).slice(0, 2)).toEqual([
      expect.objectContaining({
        action: 'business.suspended',
        actor_kind: 'platform',
        actor_user_id: operator.id,
        before: { status: 'active' },
        after: { status: 'suspended' },
        reason: 'Sin pago',
      }),
      expect.objectContaining({
        action: 'business.reactivated',
        before: { status: 'suspended' },
        after: { status: 'active' },
        reason: null,
      }),
    ]);
  });

  it.each([{}, { reason: '' }, { reason: ' \n ' }])(
    'needs a reason to suspend (%j)',
    async (body) => {
      const { id } = await createBusiness();

      const reply = await suspend(id, body);

      expect(reply.status).toBe(400);
      expect(reply.body).toMatchObject({ code: 'REASON_REQUIRED' });
      expect((await api.snapshot(id)).business[0]).toMatchObject({
        status: 'active',
      });
    },
  );

  it('rejects a reason that is too long', async () => {
    const { id } = await createBusiness();

    const reply = await suspend(id, { reason: 'a'.repeat(501) });

    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('refuses a change to the status it already has, and records nothing', async () => {
    const { id } = await createBusiness();
    const entries = (await api.auditOf(id)).length;

    const reply = await reactivate(id);

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(await api.auditOf(id)).toHaveLength(entries);
  });

  it('lets only one of two simultaneous suspensions win', async () => {
    const { id } = await createBusiness();

    const replies = await api.whileBlocked(
      () => api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [id]),
      () => [suspend(id), suspend(id)],
      'erp-api-platform',
    );

    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      (await api.auditOf(id)).filter((e) => e.action === 'business.suspended'),
    ).toHaveLength(1);
  });

  it('answers 404 for an unknown business', async () => {
    for (const reply of [
      await suspend(NO_SUCH_ID),
      await reactivate('not-an-id'),
      await inviteOwner(NO_SUCH_ID, 'a@ejemplo.cl'),
    ]) {
      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
    }
  });
});

describe('inviting an owner again', () => {
  it('resends the open invitation with a new token', async () => {
    const { id, ownerEmail } = await createBusiness('Reinvitar');
    const first = await api.lastEmailTo(ownerEmail);
    await api.sql(
      `UPDATE invitations SET expires_at = now() - interval '1 hour'
       WHERE business_id = $1`,
      [id],
    );

    const reply = await inviteOwner(id, ownerEmail.toUpperCase());

    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      invitationId: expect.any(String),
      expiresAt: expect.any(String),
      delivery: 'queued',
    });
    expect(new Date(reply.body.expiresAt).getTime()).toBeGreaterThan(
      Date.now() + 23 * 3_600_000,
    );
    const second = await api.lastEmailTo(ownerEmail);
    expect(second.id).toBe(`email-invitation-${reply.body.invitationId}-2`);
    expect(tokenOf(second)).not.toBe(tokenOf(first));
    const preview = api.visitor();
    expect(
      (await preview('/auth/invitations/preview', { token: tokenOf(first) }))
        .status,
    ).toBe(404);
    expect(
      (await preview('/auth/invitations/preview', { token: tokenOf(second) }))
        .status,
    ).toBe(200);
    expect((await api.auditOf(id)).at(-1)).toMatchObject({
      action: 'invitation.resent',
      actor_kind: 'platform',
      after: { sentCount: 2, expiresAt: reply.body.expiresAt },
    });
    expect(
      await api.sql('SELECT id FROM invitations WHERE business_id = $1', [id]),
    ).toHaveLength(1);
  });

  it('creates another invitation for another email', async () => {
    const { id } = await createBusiness();

    const reply = await inviteOwner(id, newEmail());

    expect(reply.status).toBe(201);
    expect(
      await api.sql('SELECT id FROM invitations WHERE business_id = $1', [id]),
    ).toHaveLength(2);
    expect((await api.auditOf(id)).at(-1)).toMatchObject({
      action: 'invitation.created',
    });
  });

  it('refuses someone who already is an active owner', async () => {
    const business = await api.createBusiness();

    const reply = await inviteOwner(business.id, business.owner.email);

    expect(reply.status).toBe(409);
    expect(reply.body).toMatchObject({ code: 'ALREADY_MEMBER' });
  });

  it('reports an open invitation of another role without its id', async () => {
    const business = await api.createBusiness();
    const email = newEmail();
    await api.sql(
      `INSERT INTO invitations (business_id, email, roles, token_hash,
         expires_at, last_sent_at, invited_by_user_id, invited_by_name)
       VALUES ($1, $2, ARRAY['cashier'], sha256(uuid_send(uuidv7())), now(), now(), $3,
         'Dueña')`,
      [business.id, email, business.owner.id],
    );
    const before = await api.snapshot(business.id);

    const reply = await inviteOwner(business.id, email);

    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({
      statusCode: 409,
      code: 'INVITATION_PENDING',
      message: expect.any(String),
    });
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});

describe('the platform database role', () => {
  it('cannot read the data of a business', async () => {
    const business = await api.createBusiness();
    await api.createMember(business.id, ['cashier']);

    await api.postgres.as('erp_platform', async (client) => {
      for (const table of [
        'stores',
        'business_modules',
        'member_pins',
        'audit_log',
        'sessions',
        'accounts',
        'verifications',
      ]) {
        await expect(client.query(`SELECT * FROM ${table}`)).rejects.toThrow(
          'permission denied',
        );
      }
      // De las personas de un negocio, solo ve a los dueños.
      const { rows } = await client.query<{ roles: string[] }>(
        'SELECT roles FROM memberships WHERE business_id = $1',
        [business.id],
      );
      expect(rows).toEqual([{ roles: ['owner'] }]);
    });
  });
});
