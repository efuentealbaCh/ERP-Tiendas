import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
/**
 * Sesiones de punta a punta (diseño de la fase 1, secciones 6 y 8): la api
 * completa contra PostgreSQL y Valkey reales. Los datos de partida los escribe
 * el superusuario; todo lo demás pasa por HTTP, como en el navegador.
 *
 * Cada cliente de prueba usa su propia IP (`X-Forwarded-For`, como la agrega
 * Caddy) y cada caso su propia cuenta, así los límites no se cruzan.
 */
import { createHash } from 'node:crypto';
import { parseSetCookie } from 'cookie';
import { Client } from 'pg';
import { captureLogger } from '../../../test/support/capture-logger';
import {
  pause,
  startPostgres,
  startValkey,
  unpause,
  type TestPostgres,
  type TestValkey,
} from '../../../test/support/containers';
import { waitFor } from '../../../test/support/wait-for';
import { createApi, type Api } from '../../app';
import { runMigrations } from '../../infra/database/migrator';
import { PasswordHasher } from './password';

const APP_URL = 'https://erp.test';
const JWT_SECRET = 'integration-secret-of-at-least-32-characters';
const PASSWORD = 'una frase larga y privada';
const NEW_PASSWORD = 'otra frase distinta y larga';
const DAY = 86_400_000;

let postgres: TestPostgres;
let valkey: TestValkey;
let admin: Client;
let passwordHash: string;
let main: Running;
const running: Api[] = [];

interface Running {
  base: string;
  log: ReturnType<typeof captureLogger>;
}

async function startApi(valkeyUrl = valkey.url()): Promise<Running> {
  const log = captureLogger();
  const api = await createApi({
    env: {
      DATABASE_URL: postgres.url('erp_app'),
      DATABASE_URL_PLATFORM: postgres.url('erp_platform'),
      VALKEY_URL: valkeyUrl,
      APP_URL,
      JWT_ACCESS_SECRET: JWT_SECRET,
    },
    logger: log.logger,
    timeouts: { healthMs: 1_000, rateLimitMs: 1_000 },
  });
  running.push(api);
  const { port } = await api.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}/api`;
  return { base, log };
}

/** La api acepta solicitudes antes de que Valkey conecte. */
async function ready(api: Running): Promise<void> {
  await waitFor('the api to be healthy', async () => {
    const response = await fetch(`${api.base}/health`, {
      headers: { 'x-forwarded-for': newIp() },
    });
    return response.status === 200 ? true : undefined;
  });
}

beforeAll(async () => {
  [postgres, valkey] = await Promise.all([startPostgres(), startValkey()]);
  await runMigrations({
    connectionString: postgres.url('erp_owner'),
    logger: captureLogger().logger,
  });
  admin = new Client({ connectionString: postgres.url('postgres') });
  await admin.connect();
  passwordHash = await new PasswordHasher().hash(PASSWORD);
  main = await startApi();
  await ready(main);
});

afterAll(async () => {
  await Promise.all(running.map((api) => api.close()));
  await admin?.end();
  await Promise.all([postgres?.container.stop(), valkey?.container.stop()]);
});

async function sql<R extends object = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return (await admin.query(text, params)).rows as R[];
}

let counter = 0;
const unique = () => (counter += 1);
function newIp(): string {
  const n = unique();
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

interface Account {
  id: string;
  email: string;
}

async function createUser(
  options: {
    hash?: string | null;
    active?: boolean;
    name?: string;
  } = {},
): Promise<Account> {
  const email = `persona${unique()}@ejemplo.cl`;
  const [row] = await sql<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, active)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [
      email,
      options.name ?? 'Persona de Prueba',
      options.hash === undefined ? passwordHash : options.hash,
      options.active ?? true,
    ],
  );
  return { id: row!.id, email };
}

async function createMembership(
  userId: string,
  businessName: string,
  active = true,
) {
  const [business] = await sql<{ id: string }>(
    'INSERT INTO businesses (name) VALUES ($1) RETURNING id',
    [businessName],
  );
  const [membership] = await sql<{ id: string }>(
    `INSERT INTO memberships (business_id, user_id, roles, active)
     VALUES ($1, $2, ARRAY['owner'], $3) RETURNING id`,
    [business!.id, userId, active],
  );
  return { businessId: business!.id, membershipId: membership!.id };
}

interface SessionRow {
  id: string;
  revoked_reason: string | null;
  last_used_at: Date;
  idle_expires_at: Date;
  absolute_expires_at: Date;
  created_at: Date;
}

const sessionsOf = (userId: string) =>
  sql<SessionRow & object>(
    'SELECT * FROM sessions WHERE user_id = $1 ORDER BY created_at, id',
    [userId],
  );

const reasonsOf = async (userId: string) =>
  (await sessionsOf(userId)).map((session) => session.revoked_reason);

interface Reply {
  status: number;
  body: Record<string, unknown> | null;
  headers: Headers;
  setCookies: Record<string, ReturnType<typeof parseSetCookie>>;
}

/** Un navegador mínimo: guarda las cookies y manda `Origin` al cambiar algo. */
function browser(api: Running = main, ip = newIp()) {
  const jar: Record<string, string> = {};

  async function request(
    method: string,
    path: string,
    options: {
      body?: unknown;
      rawBody?: string;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = { 'x-forwarded-for': ip };
    if (method !== 'GET') headers.origin = APP_URL;
    const cookies = Object.entries(jar)
      // `erp_rt` solo viaja a las rutas de acceso.
      .filter(([name]) => name !== 'erp_rt' || path.startsWith('/auth/'))
      .map(([name, value]) => `${name}=${value}`);
    if (cookies.length > 0) headers.cookie = cookies.join('; ');
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    const response = await fetch(`${api.base}${path}`, {
      method,
      headers: { ...headers, ...options.headers },
      body:
        options.rawBody ??
        (options.body === undefined ? undefined : JSON.stringify(options.body)),
      signal: AbortSignal.timeout(10_000),
    });
    const setCookies: Reply['setCookies'] = {};
    for (const header of response.headers.getSetCookie()) {
      const cookie = parseSetCookie(header);
      setCookies[cookie.name] = cookie;
      if (cookie.value) jar[cookie.name] = cookie.value;
      else delete jar[cookie.name];
    }
    const text = await response.text();
    return {
      status: response.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
      headers: response.headers,
      setCookies,
    };
  }

  return {
    jar,
    request,
    login: (email: string, password = PASSWORD) =>
      request('POST', '/auth/login', { body: { email, password } }),
    refresh: () => request('POST', '/auth/refresh'),
    logout: () => request('POST', '/auth/logout'),
    me: () => request('GET', '/auth/me'),
    changePassword: (currentPassword: string, newPassword: string) =>
      request('POST', '/auth/password', {
        body: { currentPassword, newPassword },
      }),
    /** Otro cliente con una copia de las cookies de este (p. ej. robadas). */
    copy() {
      const other = browser(api);
      Object.assign(other.jar, jar);
      return other;
    },
  };
}

async function signedIn(user?: Account) {
  const account = user ?? (await createUser());
  const client = browser();
  const reply = await client.login(account.email);
  expect(reply.status).toBe(200);
  return { account, client };
}

/**
 * Ejecuta `start` mientras el superusuario tiene abierta una transacción con lo
 * que bloquee `hold`, espera a que la api quede detenida en ese bloqueo, corre
 * `meanwhile` y confirma. Así una carrera ocurre siempre en el mismo orden.
 */
async function whileBlocked(
  hold: () => Promise<unknown>,
  start: () => Promise<Reply>,
  meanwhile: () => Promise<unknown> = async () => undefined,
): Promise<Reply> {
  let reply: Promise<Reply>;
  await admin.query('BEGIN');
  try {
    await hold();
    reply = start();
    await waitFor('the api to wait for a lock', () =>
      postgres.as('postgres', async (client) => {
        const { rowCount } = await client.query(
          `SELECT 1 FROM pg_stat_activity
           WHERE application_name = 'erp-api' AND wait_event_type = 'Lock'`,
        );
        return rowCount ? true : undefined;
      }),
    );
    await meanwhile();
  } finally {
    await admin.query('COMMIT');
  }
  return reply;
}

/** Como otro cambio de clave en curso: la fila bloqueada y con otro hash. */
async function changeHashElsewhere(userId: string): Promise<string> {
  const other = await new PasswordHasher().hash('la clave que puso otro');
  await admin.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [
    userId,
  ]);
  await admin.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
    userId,
    other,
  ]);
  return other;
}

function expectCleared(reply: Reply) {
  for (const [name, path] of [
    ['__Host-erp_at', '/'],
    ['erp_rt', '/api/auth'],
  ] as const) {
    const cookie = reply.setCookies[name];
    expect(cookie).toMatchObject({ value: '', path });
    expect(cookie!.expires!.getTime()).toBeLessThan(Date.now());
  }
}

function expectUnauthenticated(reply: Reply) {
  expect(reply.status).toBe(401);
  expect(reply.body).toEqual({
    statusCode: 401,
    code: 'UNAUTHENTICATED',
    message: expect.any(String),
  });
}

describe('sign in', () => {
  it('answers who it is and sets both cookies, with no token in the body', async () => {
    const user = await createUser();
    const b = await createMembership(user.id, 'Verdulería');
    const a = await createMembership(user.id, 'Almacén');
    await createMembership(user.id, 'Antiguo', false);
    const client = browser();

    const reply = await client.login(user.email);

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      user: {
        id: user.id,
        name: 'Persona de Prueba',
        email: user.email,
        isPlatformAdmin: false,
      },
      memberships: [
        {
          membershipId: a.membershipId,
          businessId: a.businessId,
          businessName: 'Almacén',
          businessStatus: 'active',
          roles: ['owner'],
          storeIds: [],
        },
        expect.objectContaining({ businessId: b.businessId }),
      ],
      acting: null,
    });
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.setCookies['__Host-erp_at']).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 900,
    });
    expect(reply.setCookies.erp_rt).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/api/auth',
    });
    // Hasta el vencimiento absoluto.
    expect(reply.setCookies.erp_rt!.maxAge).toBeGreaterThan(30 * 86_400 - 60);
    expect(reply.setCookies.erp_rt!.maxAge).toBeLessThanOrEqual(30 * 86_400);
    for (const value of Object.values(client.jar)) {
      expect(JSON.stringify(reply.body)).not.toContain(value);
    }
  });

  it('stores only the hash of the refresh token, with the approved expiries', async () => {
    const { account, client } = await signedIn();

    const [session] = await sessionsOf(account.id);
    const tokens = await sql<{ token_hash: Buffer; used_at: Date | null }>(
      'SELECT token_hash, used_at FROM session_tokens WHERE session_id = $1',
      [session!.id],
    );

    expect(tokens).toEqual([
      {
        token_hash: createHash('sha256').update(client.jar.erp_rt!).digest(),
        used_at: null,
      },
    ]);
    const lifetime = (date: Date) =>
      date.getTime() - session!.created_at.getTime();
    expect(lifetime(session!.idle_expires_at)).toBe(7 * DAY);
    expect(lifetime(session!.absolute_expires_at)).toBe(30 * DAY);
  });

  it('ignores the case and outer spaces of the email', async () => {
    const user = await createUser();

    const reply = await browser().login(`  ${user.email.toUpperCase()} `);

    expect(reply.status).toBe(200);
  });

  it.each<[string, () => Promise<[string, string]>]>([
    [
      'a wrong password',
      async () => [(await createUser()).email, 'no es la clave de nadie'],
    ],
    ['an unknown email', async () => ['nadie@ejemplo.cl', PASSWORD]],
    [
      'a deactivated account',
      async () => [(await createUser({ active: false })).email, PASSWORD],
    ],
    [
      'an account without a password',
      async () => [(await createUser({ hash: null })).email, PASSWORD],
    ],
  ])('answers the same 401 to %s', async (_case, credentials) => {
    const [email, password] = await credentials();
    const [before] = await sql('SELECT count(*) FROM sessions');

    const reply = await browser().login(email, password);

    expect(reply.status).toBe(401);
    expect(reply.body).toEqual({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'El correo o la clave no son correctos.',
    });
    expect(reply.setCookies).toEqual({});
    await expect(sql('SELECT count(*) FROM sessions')).resolves.toEqual([
      before!,
    ]);
  });

  it.each<[string, unknown, string[]]>([
    ['nothing', {}, ['email', 'password']],
    ['numbers', { email: 1, password: 2 }, ['email', 'password']],
    [
      'an extra field',
      { email: 'a@b.cl', password: 'x', admin: true },
      ['admin'],
    ],
    ['a null byte', { email: 'a\u0000@b.cl', password: 'x' }, ['email']],
    [
      'a huge password',
      { email: 'a@b.cl', password: 'x'.repeat(2_000) },
      ['password'],
    ],
    ['a list', [], ['']],
  ])('rejects a body with %s', async (_case, body, paths) => {
    const reply = await browser().request('POST', '/auth/login', { body });

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    const { fields } = reply.body!.details as {
      fields: { path: string; message: string }[];
    };
    expect(fields.map((field) => field.path).sort()).toEqual(paths);
  });

  it('does not open a session if the password changes while it signs in', async () => {
    const user = await createUser();

    // Lee el hash anterior, lo verifica y queda esperando la fila.
    const reply = await whileBlocked(
      () => changeHashElsewhere(user.id),
      () => browser().login(user.email),
    );

    expect(reply).toMatchObject({
      status: 401,
      body: { code: 'INVALID_CREDENTIALS' },
    });
    await expect(sessionsOf(user.id)).resolves.toEqual([]);
  });
});

describe('the session on each request', () => {
  it('answers /auth/me with the access cookie', async () => {
    const { account, client } = await signedIn();

    const reply = await client.me();

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ user: { id: account.id } });
  });

  it('rejects a request without a cookie or with a changed one', async () => {
    const { client } = await signedIn();
    const forged = client.copy();
    forged.jar['__Host-erp_at'] =
      `${client.jar['__Host-erp_at']!.slice(0, -4)}AAAA`;

    expectUnauthenticated(await browser().me());
    expectUnauthenticated(await forged.me());
  });

  // Lo que le pasa a una sesión abierta al desplegar el cambio de nombre.
  it('renews a session that still carries the access cookie without the prefix', async () => {
    const { client } = await signedIn();
    client.jar.erp_at = client.jar['__Host-erp_at']!;
    delete client.jar['__Host-erp_at'];

    expectUnauthenticated(await client.me());
    expect((await client.refresh()).status).toBe(204);
    expect((await client.me()).status).toBe(200);
  });

  it.each([
    [
      'revoked',
      `UPDATE sessions SET revoked_at = now(), revoked_reason = 'logout'
       WHERE user_id = $1`,
    ],
    [
      'idle for too long',
      `UPDATE sessions SET idle_expires_at = now() - interval '1 second'
       WHERE user_id = $1`,
    ],
    [
      'past its absolute limit',
      `UPDATE sessions SET absolute_expires_at = now() - interval '1 second'
       WHERE user_id = $1`,
    ],
    [
      'of a deactivated account',
      'UPDATE users SET active = false WHERE id = $1',
    ],
  ])('stops working at once when it is %s', async (_case, change) => {
    const { account, client } = await signedIn();

    await sql(change, [account.id]);

    expectUnauthenticated(await client.me());
    const refresh = await client.refresh();
    expectUnauthenticated(refresh);
    expectCleared(refresh);
  });
});

describe('refresh', () => {
  const tokensOf = (userId: string) =>
    sql<{ used: boolean }>(
      `SELECT used_at IS NOT NULL AS used FROM session_tokens t
       JOIN sessions s ON s.id = t.session_id
       WHERE s.user_id = $1 ORDER BY t.created_at, t.id`,
      [userId],
    );

  it('rotates the token and moves only the idle expiry', async () => {
    const { account, client } = await signedIn();
    const first = client.jar.erp_rt;
    await sql(
      `UPDATE sessions SET idle_expires_at = now() + interval '1 hour'
       WHERE user_id = $1`,
      [account.id],
    );
    const [before] = await sessionsOf(account.id);

    const reply = await client.refresh();

    expect(reply.status).toBe(204);
    expect(reply.body).toBeNull();
    expect(client.jar.erp_rt).not.toBe(first);
    expect(reply.setCookies['__Host-erp_at']).toBeDefined();
    const [after] = await sessionsOf(account.id);
    expect(after!.id).toBe(before!.id);
    expect(after!.absolute_expires_at).toEqual(before!.absolute_expires_at);
    expect(after!.idle_expires_at.getTime()).toBeGreaterThan(
      Date.now() + 6 * DAY,
    );
    expect(after!.last_used_at.getTime()).toBeGreaterThan(
      before!.last_used_at.getTime(),
    );
    await expect(tokensOf(account.id)).resolves.toEqual([
      { used: true },
      { used: false },
    ]);
    expect((await client.me()).status).toBe(200);
    expect((await client.refresh()).status).toBe(204);
  });

  it('never extends a session past its absolute limit', async () => {
    const { account, client } = await signedIn();
    await sql(
      `UPDATE sessions SET absolute_expires_at = now() + interval '1 day'
       WHERE user_id = $1`,
      [account.id],
    );

    const reply = await client.refresh();

    const [session] = await sessionsOf(account.id);
    expect(session!.idle_expires_at).toEqual(session!.absolute_expires_at);
    expect(reply.setCookies.erp_rt!.maxAge).toBeLessThanOrEqual(86_400);
  });

  it.each([1, 3])(
    'revokes the whole session when a token %i rotations old comes back',
    async (rotations) => {
      const { account, client } = await signedIn();
      const thief = client.copy();
      for (let i = 0; i < rotations; i++) {
        expect((await client.refresh()).status).toBe(204);
      }

      const reuse = await thief.refresh();

      expectUnauthenticated(reuse);
      expectCleared(reuse);
      await expect(reasonsOf(account.id)).resolves.toEqual(['reuse']);
      // Ni el dueño de la sesión puede seguir.
      expectUnauthenticated(await client.me());
      expectUnauthenticated(await client.refresh());
    },
  );

  it('leaves the other sessions of the person open', async () => {
    const { account, client } = await signedIn();
    const { client: elsewhere } = await signedIn(account);
    const thief = client.copy();
    await client.refresh();

    await thief.refresh();

    await expect(reasonsOf(account.id)).resolves.toEqual(['reuse', null]);
    expect((await elsewhere.me()).status).toBe(200);
  });

  it('treats two refreshes with the same token as reuse', async () => {
    const { account, client } = await signedIn();
    const twin = client.copy();

    const replies = await Promise.all([client.refresh(), twin.refresh()]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([204, 401]);
    await expect(reasonsOf(account.id)).resolves.toEqual(['reuse']);
    await expect(tokensOf(account.id)).resolves.toHaveLength(2);
  });

  it('locks the session before its tokens, so it cannot deadlock', async () => {
    const { account, client } = await signedIn();
    const [session] = await sessionsOf(account.id);

    const reply = await whileBlocked(
      () =>
        admin.query('SELECT 1 FROM sessions WHERE id = $1 FOR UPDATE', [
          session!.id,
        ]),
      () => client.refresh(),
      // Mientras espera la sesión, no puede tener tomado ningún token: el
      // cambio de clave, que bloquea la sesión primero, quedaría trabado.
      async () =>
        await expect(
          admin.query(
            `SELECT 1 FROM session_tokens WHERE session_id = $1
             FOR UPDATE NOWAIT`,
            [session!.id],
          ),
        ).resolves.toMatchObject({ rowCount: 1 }),
    );

    expect(reply.status).toBe(204);
  });

  it.each([
    ['no cookie', undefined],
    ['an unknown token', 'x'.repeat(43)],
  ])('answers 401 and clears the cookies with %s', async (_case, token) => {
    const client = browser();
    if (token) client.jar.erp_rt = token;

    const reply = await client.refresh();

    expectUnauthenticated(reply);
    expectCleared(reply);
  });

  it('closes the session of an account found deactivated', async () => {
    const { account, client } = await signedIn();
    await sql('UPDATE users SET active = false WHERE id = $1', [account.id]);

    expectUnauthenticated(await client.refresh());

    // Reactivarla no revive la sesión.
    await sql('UPDATE users SET active = true WHERE id = $1', [account.id]);
    await expect(reasonsOf(account.id)).resolves.toEqual(['user_deactivated']);
    expectUnauthenticated(await client.me());
  });
});

describe('sign out', () => {
  it('revokes the session at once and clears the cookies', async () => {
    const { account, client } = await signedIn();
    const copy = client.copy();

    const reply = await client.logout();

    expect(reply.status).toBe(204);
    expectCleared(reply);
    await expect(reasonsOf(account.id)).resolves.toEqual(['logout']);
    expectUnauthenticated(await copy.me());
    expectUnauthenticated(await copy.refresh());
    // El token no se usó: no cuenta como robo y no cambia el motivo.
    await expect(reasonsOf(account.id)).resolves.toEqual(['logout']);
  });

  it.each(['__Host-erp_at', 'erp_rt'])(
    'works with only the %s cookie',
    async (name) => {
      const { account, client } = await signedIn();
      const partial = browser();
      partial.jar[name] = client.jar[name]!;

      expect((await partial.logout()).status).toBe(204);

      await expect(reasonsOf(account.id)).resolves.toEqual(['logout']);
    },
  );

  it('answers 204 without a session', async () => {
    const reply = await browser().logout();

    expect(reply.status).toBe(204);
    expectCleared(reply);
  });
});

describe('password change', () => {
  const hashOf = async (userId: string) => {
    const [row] = await sql<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    return row!.password_hash;
  };

  it('revokes the other sessions and rotates the current one', async () => {
    const { account, client } = await signedIn();
    const { client: elsewhere } = await signedIn(account);
    const oldCopy = client.copy();

    const reply = await client.changePassword(PASSWORD, NEW_PASSWORD);

    expect(reply.status).toBe(204);
    expect(client.jar.erp_rt).not.toBe(oldCopy.jar.erp_rt);
    await expect(reasonsOf(account.id)).resolves.toEqual([
      null,
      'password_changed',
    ]);
    expectUnauthenticated(await elsewhere.me());
    expectUnauthenticated(await elsewhere.refresh());
    expect((await client.me()).status).toBe(200);
    expect((await client.refresh()).status).toBe(204);
    expect((await browser().login(account.email)).status).toBe(401);
    expect((await browser().login(account.email, NEW_PASSWORD)).status).toBe(
      200,
    );
    const [row] = await sql(
      'SELECT password_changed_at FROM users WHERE id = $1',
      [account.id],
    );
    expect(row).toMatchObject({ password_changed_at: expect.any(Date) });

    // La cookie anterior de esta misma sesión ya está usada.
    expectUnauthenticated(await oldCopy.refresh());
  });

  it('changes nothing if the current password is wrong', async () => {
    const { account, client } = await signedIn();
    await signedIn(account);
    const before = await hashOf(account.id);

    const reply = await client.changePassword('no es la actual', NEW_PASSWORD);

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'CURRENT_PASSWORD_INVALID' });
    await expect(hashOf(account.id)).resolves.toBe(before);
    await expect(reasonsOf(account.id)).resolves.toEqual([null, null]);
  });

  it.each([
    ['too_short', 'corta'],
    ['too_long', 'qk vxm zrt wpa '.repeat(9)],
    ['common', 'passwordpassword'],
    ['contains_identity', 'persona de prueba'],
  ])('rejects a new password that is %s', async (reason, newPassword) => {
    const { account, client } = await signedIn();
    const before = await hashOf(account.id);

    const reply = await client.changePassword(PASSWORD, newPassword);

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'WEAK_PASSWORD',
      details: { reason },
    });
    await expect(hashOf(account.id)).resolves.toBe(before);
  });

  it('rechecks the current password under the lock', async () => {
    const { account, client } = await signedIn();
    let other = '';

    // La sesión sigue abierta, pero la clave verificada ya no es la vigente.
    const reply = await whileBlocked(
      async () => (other = await changeHashElsewhere(account.id)),
      () => client.changePassword(PASSWORD, NEW_PASSWORD),
    );

    expect(reply).toMatchObject({
      status: 403,
      body: { code: 'CURRENT_PASSWORD_INVALID' },
    });
    await expect(hashOf(account.id)).resolves.toBe(other);
  });

  it('does not change the password of an account deactivated meanwhile', async () => {
    const { account, client } = await signedIn();
    const before = await hashOf(account.id);

    const reply = await whileBlocked(
      async () => {
        await admin.query('UPDATE users SET active = false WHERE id = $1', [
          account.id,
        ]);
      },
      () => client.changePassword(PASSWORD, NEW_PASSWORD),
    );

    expectUnauthenticated(reply);
    await expect(hashOf(account.id)).resolves.toBe(before);
  });

  it('lets only one of two simultaneous changes win', async () => {
    const { account, client } = await signedIn();
    const { client: other } = await signedIn(account);

    const replies = await Promise.all([
      client.changePassword(PASSWORD, NEW_PASSWORD),
      other.changePassword(PASSWORD, 'una tercera frase bien larga'),
    ]);

    // La que pierde ve su sesión revocada o la clave ya cambiada.
    const statuses = replies.map((reply) => reply.status);
    expect(statuses.filter((status) => status === 204)).toHaveLength(1);
    expect([401, 403]).toContain(statuses.find((status) => status !== 204)!);
    const reasons = await reasonsOf(account.id);
    expect(reasons.filter((reason) => reason === null)).toHaveLength(1);
  });

  it('answers 403 ACCOUNT_REQUIRED with an active cashier', async () => {
    const user = await createUser();
    const { businessId, membershipId } = await createMembership(
      user.id,
      'Con caja',
    );
    const { client } = await signedIn(user);
    const [store] = await sql<{ id: string }>(
      `INSERT INTO stores (business_id, name, name_key)
       VALUES ($1, 'Centro', 'centro') RETURNING id`,
      [businessId],
    );
    await sql(
      `UPDATE sessions SET acting_business_id = $2, acting_store_id = $3,
         acting_membership_id = $4, acting_since = now() WHERE user_id = $1`,
      [user.id, businessId, store!.id, membershipId],
    );

    const reply = await client.changePassword(PASSWORD, NEW_PASSWORD);

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
    // La sesión se sigue describiendo, ahora como el cajero.
    await expect(client.me()).resolves.toMatchObject({
      status: 200,
      body: { acting: { membershipId, valid: true } },
    });
    expect((await client.logout()).status).toBe(204);
  });

  it('needs a session', async () => {
    expectUnauthenticated(
      await browser().changePassword(PASSWORD, NEW_PASSWORD),
    );
  });

  it('allows 5 attempts per person every 15 minutes', async () => {
    const { account, client } = await signedIn();
    for (let i = 0; i < 5; i++) {
      expect(
        (await client.changePassword('no es la actual', NEW_PASSWORD)).status,
      ).toBe(403);
    }
    // Desde otra IP y otra sesión, la persona sigue siendo la misma.
    const { client: elsewhere } = await signedIn(account);

    const reply = await elsewhere.changePassword(PASSWORD, NEW_PASSWORD);

    expect(reply.status).toBe(429);
    expect(reply.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
  });
});

describe('CSRF', () => {
  it('does not sign in from another origin', async () => {
    const user = await createUser();

    const reply = await browser().request('POST', '/auth/login', {
      body: { email: user.email, password: PASSWORD },
      headers: { origin: 'https://evil.test' },
    });

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });
    expect(reply.setCookies).toEqual({});
    await expect(sessionsOf(user.id)).resolves.toEqual([]);
  });

  it.each(['/auth/refresh', '/auth/logout', '/auth/password'])(
    'protects %s without touching the session',
    async (path) => {
      const { account, client } = await signedIn();

      const reply = await client.request('POST', path, {
        headers: { origin: 'https://evil.test' },
      });

      expect(reply.status).toBe(403);
      expect(reply.setCookies).toEqual({});
      await expect(reasonsOf(account.id)).resolves.toEqual([null]);
      expect((await client.refresh()).status).toBe(204);
    },
  );

  it('does not read a form', async () => {
    const reply = await browser().request('POST', '/auth/login', {
      rawBody: 'email=a%40b.cl&password=x',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });

    expect(reply.status).toBe(415);
    expect(reply.body).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
  });
});

describe('request limits in Valkey', () => {
  // Otro sitio abierto en un local comparte su IP, y su navegador no puede
  // falsear `Origin` ni enviar JSON sin permiso.
  it.each<[string, Record<string, string>, number]>([
    ['from another origin', { origin: 'https://evil.test' }, 403],
    ['sent as a form', { 'content-type': 'text/plain' }, 415],
  ])(
    'does not spend the sign-in limit of an address with attempts %s',
    async (_case, headers, status) => {
      const user = await createUser();
      const client = browser();
      // Uno más que el límite por IP del ingreso.
      for (let i = 0; i < 31; i++) {
        const reply = await client.request('POST', '/auth/login', {
          body: { email: user.email, password: 'equivocada' },
          headers,
        });
        expect(reply.status).toBe(status);
      }

      expect((await client.login(user.email)).status).toBe(200);
    },
  );

  function expectLimited(reply: Reply, maxSeconds: number) {
    expect(reply.status).toBe(429);
    const { retryAfterSeconds } = reply.body!.details as {
      retryAfterSeconds: number;
    };
    expect(reply.headers.get('retry-after')).toBe(String(retryAfterSeconds));
    expect(retryAfterSeconds).toBeGreaterThan(maxSeconds - 120);
    expect(retryAfterSeconds).toBeLessThanOrEqual(maxSeconds);
  }

  it('allows 10 sign-ins per email every 15 minutes, from any address', async () => {
    const user = await createUser();
    for (let i = 0; i < 10; i++) {
      const reply = await browser().login(user.email, 'equivocada');
      expect(reply.status).toBe(401);
    }

    // La clave correcta tampoco entra, y cambiar las mayúsculas no ayuda.
    expectLimited(await browser().login(user.email.toUpperCase()), 900);
    expect((await signedIn()).account).toBeDefined();
  });

  it('allows 30 sign-ins per address every 15 minutes', async () => {
    const client = browser();
    for (let i = 0; i < 30; i++) {
      expect((await client.login(`x${i}-${unique()}@ejemplo.cl`)).status).toBe(
        401,
      );
    }

    expectLimited(await client.login('otro@ejemplo.cl'), 900);
  });

  it.each([
    ['GET', '/health', 60, 200],
    ['POST', '/auth/refresh', 60, 401],
  ])(
    'allows 60 requests per minute and address on %s %s',
    async (method, path, max, status) => {
      const client = browser();
      for (let i = 0; i < max; i++) {
        expect((await client.request(method, path)).status).toBe(status);
      }

      expectLimited(await client.request(method, path), 60);
      expect((await browser().request(method, path)).status).toBe(status);
    },
  );

  it('keeps counters that expire and hold no email', async () => {
    const user = await createUser();
    await browser().login(user.email);

    const keys = (await valkey.cli('KEYS', 'throttle:*'))
      .split('\n')
      .map((key) => key.trim())
      .filter(Boolean);
    const emailKey = `throttle:login:POST /auth/login:email:${createHash(
      'sha256',
    )
      .update(user.email)
      .digest('hex')}`;

    expect(keys).toContain(emailKey);
    expect(keys.join()).not.toContain('@');
    const ttl = Number(await valkey.cli('PTTL', emailKey));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(900_000);
  });
});

describe('logs', () => {
  it('name the person and the request, never secrets or emails', async () => {
    const api = await startApi();
    await ready(api);
    const user = await createUser();
    const client = browser(api);
    await client.login(user.email, 'una clave que no es');
    await client.login(user.email);
    const cookies = [client.jar['__Host-erp_at']!, client.jar.erp_rt!];
    const thief = client.copy();
    await client.refresh();
    cookies.push(client.jar.erp_rt!);
    await thief.refresh();
    await client.login(user.email);
    await client.changePassword(PASSWORD, NEW_PASSWORD);
    cookies.push(client.jar.erp_rt!);
    await client.logout();

    const entries = api.log.entries();
    for (const msg of [
      'Signed in',
      'Refresh token reused; session revoked',
      'Password changed',
      'Signed out',
    ]) {
      expect(entries).toContainEqual(
        expect.objectContaining({
          msg,
          userId: user.id,
          requestId: expect.any(String),
        }),
      );
    }
    const output = api.log.output();
    for (const secret of [
      ...cookies,
      PASSWORD,
      NEW_PASSWORD,
      'una clave que no es',
      user.email,
      JWT_SECRET,
    ]) {
      expect(output).not.toContain(secret);
    }
  });
});

describe('without Valkey', () => {
  const unavailable = {
    statusCode: 503,
    code: 'SERVICE_UNAVAILABLE',
    message: expect.any(String),
  };

  it('closes the auth routes and changes nothing', async () => {
    const other = await startValkey();
    let stopped = false;
    try {
      const api = await startApi(other.url());
      await ready(api);
      const user = await createUser();
      const client = browser(api);
      expect((await client.login(user.email)).status).toBe(200);
      await other.container.stop();
      stopped = true;

      for (const attempt of [
        () => browser(api).login(user.email),
        () => client.refresh(),
        () => client.me(),
        () => client.changePassword(PASSWORD, NEW_PASSWORD),
        () => client.logout(),
      ]) {
        const reply = await attempt();
        expect(reply.status).toBe(503);
        expect(reply.body).toEqual(unavailable);
        expect(reply.setCookies).toEqual({});
      }
      await expect(reasonsOf(user.id)).resolves.toEqual([null]);
      // `/api/health` no se cierra: sigue diciendo que algo falla.
      const health = await browser(api).request('GET', '/health');
      expect(health.body).toEqual(unavailable);
    } finally {
      if (!stopped) await other.container.stop();
    }
  });

  it('answers 503 quickly while Valkey is frozen, then recovers', async () => {
    const user = await createUser();
    pause(valkey.container);
    try {
      const started = Date.now();
      const reply = await browser().login(user.email);

      expect(reply.status).toBe(503);
      expect(Date.now() - started).toBeLessThan(2_500);
    } finally {
      unpause(valkey.container);
    }
    await ready(main);
    expect((await browser().login(user.email)).status).toBe(200);
  });
});
