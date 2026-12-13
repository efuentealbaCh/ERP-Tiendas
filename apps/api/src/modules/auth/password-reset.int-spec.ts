import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Recuperación de clave y activación de operadores (diseño de la fase 1,
 * secciones 7.3 y 9.1), por HTTP contra PostgreSQL y Valkey reales.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  APP_URL,
  BusinessApi,
  PASSWORD,
  tokenOf,
  type TestUser,
} from '../../../test/support/business-api';
import { waitFor } from '../../../test/support/wait-for';

let api: BusinessApi;

beforeAll(async () => {
  api = await BusinessApi.start();
});

afterAll(async () => {
  await api?.stop();
});

const NEW_PASSWORD = 'una frase nueva y muy privada';

const requestReset = (email: string) =>
  api.visitor()('/auth/password-reset/request', { email });
const preview = (token: string) =>
  api.visitor()('/auth/password-reset/preview', { token });
const confirm = (body: unknown) =>
  api.visitor()('/auth/password-reset/confirm', body);
const login = (email: string, password: string) =>
  api.visitor()('/auth/sign-in/email', { email, password });

const tokensOf = (userId: string) =>
  api.sql<{
    id: string;
    purpose: string;
    used: boolean;
    minutes: string;
    token_hash: Buffer;
  }>(
    `SELECT id, purpose, used_at IS NOT NULL AS used, token_hash,
            round(extract(epoch FROM expires_at - created_at) / 60) AS minutes
     FROM one_time_tokens WHERE user_id = $1 ORDER BY created_at, id`,
    [userId],
  );

/** La respuesta llega antes que el trabajo: se espera el correo. */
async function resetLink(user: TestUser, count = 1) {
  expect((await requestReset(user.email)).status).toBe(202);
  return waitFor('the reset email', async () => {
    const emails = await api.emailsTo(user.email);
    return emails.length === count ? emails.at(-1)! : undefined;
  });
}

/** Un enlace de activación, como el que crea `platform:create`. */
async function setupLink(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await api.sql(
    `INSERT INTO one_time_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, 'account_setup', $2, now() + interval '24 hours')`,
    [userId, createHash('sha256').update(token).digest()],
  );
  return token;
}

async function createPendingOperator() {
  const email = `operador${randomBytes(6).toString('hex')}@ejemplo.cl`;
  const [row] = await api.sql<{ id: string }>(
    `INSERT INTO users (email, name, is_platform_admin)
     VALUES ($1, 'Operador', true) RETURNING id`,
    [email],
  );
  return { id: row!.id, email, name: 'Operador' };
}

const userRow = async (id: string) =>
  (
    await api.sql<{
      name: string;
      password_hash: string | null;
      email_verified_at: Date | null;
    }>(
      `SELECT u.name, a.password AS password_hash, u.email_verified_at
       FROM users u
       LEFT JOIN accounts a ON a.user_id = u.id AND a.provider_id = 'credential'
       WHERE u.id = $1`,
      [id],
    )
  )[0]!;

describe('asking for a reset link', () => {
  it('queues a single-use link of 24 hours, storing only its hash', async () => {
    const user = await api.createUser('Valentina');

    const email = await resetLink(user);

    const [token] = await tokensOf(user.id);
    expect(token).toMatchObject({
      purpose: 'password_reset',
      used: false,
      minutes: '1440',
    });
    expect(email.name).toBe('password-reset');
    expect(email.id).toBe(`email-password_reset-${token!.id}`);
    expect(email.data).toEqual({
      to: user.email,
      name: 'Valentina',
      link: expect.stringMatching(
        new RegExp(`^${APP_URL}/recuperar#token=[\\w-]{43}$`),
      ),
      expiresAt: expect.any(String),
    });
    expect(token!.token_hash).toEqual(
      createHash('sha256').update(tokenOf(email)).digest(),
    );
    expect(api.log.output()).not.toContain(user.email);
    expect(api.log.output()).not.toContain(tokenOf(email));
  });

  it('answers 202 the same way to unknown and deactivated accounts', async () => {
    const inactive = await api.createUser();
    await api.sql('UPDATE users SET active = false WHERE id = $1', [
      inactive.id,
    ]);
    const known = await api.createUser();

    const replies = [
      await requestReset('nadie@ejemplo.cl'),
      await requestReset(inactive.email),
    ];
    // La de una cuenta que sí existe marca que las anteriores ya se atendieron.
    await resetLink(known);

    for (const reply of replies) {
      expect(reply).toMatchObject({ status: 202, body: null });
    }
    expect(await api.emailsTo('nadie@ejemplo.cl')).toEqual([]);
    expect(await api.emailsTo(inactive.email)).toEqual([]);
    expect(await tokensOf(inactive.id)).toEqual([]);
  });

  it('invalidates the previous link', async () => {
    const user = await api.createUser();
    const first = await resetLink(user, 1);

    const second = await resetLink(user, 2);

    expect((await tokensOf(user.id)).map((t) => t.used)).toEqual([true, false]);
    expect((await preview(tokenOf(first))).status).toBe(410);
    expect((await preview(tokenOf(second))).status).toBe(200);
  });

  it('allows 3 an hour per email', async () => {
    const email = 'limite@ejemplo.cl';
    for (let i = 0; i < 3; i++) {
      expect((await requestReset(email)).status).toBe(202);
    }

    const reply = await requestReset(email.toUpperCase());

    expect(reply.status).toBe(429);
    expect(reply.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
  });

  it.each([{}, { email: '' }, { email: 7 }, { email: 'a\u0000@x.cl' }])(
    'rejects %j',
    async (body) => {
      const reply = await api.visitor()('/auth/password-reset/request', body);

      expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    },
  );
});

describe('using a reset link', () => {
  it('shows whose account it is', async () => {
    const user = await api.createUser();
    const email = await resetLink(user);

    const reply = await preview(tokenOf(email));

    expect(reply.body).toEqual({
      purpose: 'password_reset',
      email: user.email,
      nameRequired: false,
      expiresAt: email.data.expiresAt,
    });
  });

  it('changes the password, closes every session and works once', async () => {
    const user = await api.createUser('Sin Cambios');
    const browser = await api.signIn(user);
    expect((await browser.get('/auth/me')).status).toBe(200);
    const token = tokenOf(await resetLink(user));

    const reply = await confirm({
      token,
      password: NEW_PASSWORD,
      // Sin `nameRequired`, el nombre se ignora.
      name: 'Otro',
    });

    expect(reply.status).toBe(204);
    expect(reply.cookies).toEqual([]);
    expect(
      await api.sql(
        'SELECT DISTINCT revoked_reason FROM sessions WHERE user_id = $1',
        [user.id],
      ),
    ).toEqual([{ revoked_reason: 'password_reset' }]);
    expect((await browser.get('/auth/me')).status).toBe(401);
    expect((await login(user.email, PASSWORD)).status).toBe(401);
    expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
    expect(await userRow(user.id)).toMatchObject({
      name: 'Sin Cambios',
      email_verified_at: expect.any(Date),
    });
    for (const again of [
      await confirm({ token, password: NEW_PASSWORD }),
      await preview(token),
    ]) {
      expect(again.status).toBe(410);
      expect(again.body).toMatchObject({ code: 'RESET_LINK_INVALID' });
    }
    expect(api.log.output()).not.toContain(NEW_PASSWORD);
  });

  it('lets only one of two simultaneous confirmations win', async () => {
    const user = await api.createUser();
    const token = tokenOf(await resetLink(user));

    const replies = await api.whileBlocked(
      () => api.sql('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [user.id]),
      () => [
        confirm({ token, password: NEW_PASSWORD }),
        confirm({ token, password: 'otra frase distinta y larga' }),
      ],
    );

    expect(replies.map((r) => r.status).sort()).toEqual([204, 410]);
  });

  it('keeps the link usable after a weak password', async () => {
    const user = await api.createUser();
    const token = tokenOf(await resetLink(user));

    const weak = await confirm({ token, password: 'corta' });

    expect(weak.status).toBe(400);
    expect(weak.body).toMatchObject({
      code: 'WEAK_PASSWORD',
      details: { reason: 'too_short' },
    });
    expect((await confirm({ token, password: NEW_PASSWORD })).status).toBe(204);
  });

  it.each<[string, string]>([
    ['expired', `expires_at = now() - interval '1 second'`],
    ['used', 'used_at = now()'],
  ])('rejects an %s link', async (_case, change) => {
    const user = await api.createUser();
    const token = tokenOf(await resetLink(user));
    await api.sql(`UPDATE one_time_tokens SET ${change} WHERE user_id = $1`, [
      user.id,
    ]);
    const account = await userRow(user.id);

    for (const reply of [
      await preview(token),
      await confirm({ token, password: NEW_PASSWORD }),
    ]) {
      expect(reply.status).toBe(410);
      expect(reply.body).toMatchObject({ code: 'RESET_LINK_INVALID' });
    }
    expect(await userRow(user.id)).toEqual(account);
  });

  it('rejects an unknown link and one of a deactivated account', async () => {
    const user = await api.createUser();
    const token = tokenOf(await resetLink(user));
    await api.sql('UPDATE users SET active = false WHERE id = $1', [user.id]);

    for (const value of [token, 'desconocido']) {
      expect((await preview(value)).status).toBe(410);
      expect(
        (await confirm({ token: value, password: NEW_PASSWORD })).status,
      ).toBe(410);
    }
  });
});

describe('activating an operator', () => {
  it('asks for a name, which replaces the provisional one', async () => {
    const operator = await createPendingOperator();
    const token = await setupLink(operator.id);

    expect((await preview(token)).body).toMatchObject({
      purpose: 'account_setup',
      email: operator.email,
      nameRequired: true,
    });
    const nameless = await confirm({ token, password: NEW_PASSWORD });
    expect(nameless.status).toBe(400);
    expect(nameless.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { fields: [expect.objectContaining({ path: 'name' })] },
    });
    const reply = await confirm({
      token,
      password: NEW_PASSWORD,
      name: '  Elisa   Plataforma ',
    });

    expect(reply.status).toBe(204);
    expect(await userRow(operator.id)).toMatchObject({
      name: 'Elisa Plataforma',
      email_verified_at: expect.any(Date),
    });
    const signedIn = await login(operator.email, NEW_PASSWORD);
    expect(signedIn.status).toBe(200);
    const me = await fetch(`${api.base}/auth/me`, {
      headers: {
        cookie: signedIn.cookies.map((c) => c.split(';')[0]).join('; '),
        'x-forwarded-for': api.newIp(),
      },
    });
    expect(me.status).toBe(200);
    const meBody = (await me.json()) as { user: { isPlatformAdmin: boolean } };
    expect(meBody.user).toMatchObject({ isPlatformAdmin: true });
  });

  it('leaves no other link of the account usable', async () => {
    const operator = await createPendingOperator();
    const setup = await setupLink(operator.id);
    const reset = tokenOf(await resetLink(operator));

    await confirm({ token: setup, password: NEW_PASSWORD, name: 'Elisa' });

    expect((await preview(reset)).status).toBe(410);
  });
});
