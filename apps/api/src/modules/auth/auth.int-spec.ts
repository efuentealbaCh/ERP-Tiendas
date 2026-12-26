import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
/**
 * Autenticación con Better Auth de punta a punta contra PostgreSQL y Valkey
 * reales: ingreso, cookies, cierre, cambio de clave, CSRF (`disableOriginCheck:
 * false`), cuenta desactivada, cajero con PIN y límites en Valkey.
 */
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
import { UNREACHABLE_MEDIA_ENV } from '../../../test/support/media-env';
import { waitFor } from '../../../test/support/wait-for';
import { createApi, type Api } from '../../app';
import { runMigrations } from '../../infra/database/migrator';
import { PasswordHasher } from './password';

const APP_URL = 'https://erp.test';
const AUTH_SECRET = 'integration-secret-of-at-least-32-characters';
const PASSWORD = 'una frase larga y privada';
const NEW_PASSWORD = 'otra frase distinta y larga';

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
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: AUTH_SECRET,
      ...UNREACHABLE_MEDIA_ENV,
    },
    logger: log.logger,
    timeouts: { healthMs: 1_000, rateLimitMs: 1_000 },
  });
  running.push(api);
  const { port } = await api.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}/api`;
  return { base, log };
}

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
    `INSERT INTO users (email, name, email_verified, email_verified_at, password_changed_at, active)
     VALUES ($1, $2, true, now(), $3, $4) RETURNING id`,
    [
      email,
      options.name ?? 'Ana Pérez',
      options.hash === null ? null : new Date(),
      options.active ?? true,
    ],
  );
  const id = row!.id;
  if (options.hash !== null) {
    await sql(
      `INSERT INTO accounts (user_id, account_id, provider_id, password)
       VALUES ($1, $2, 'credential', $3)`,
      [id, id, options.hash ?? passwordHash],
    );
  }
  return { id, email };
}

interface ParsedCookie {
  name: string;
  value: string;
  attributes: string[];
}

function parseCookieHeader(header: string): ParsedCookie {
  const [pair, ...attributes] = header.split(';').map((part) => part.trim());
  const eq = pair!.indexOf('=');
  return {
    name: pair!.slice(0, eq),
    value: pair!.slice(eq + 1),
    attributes,
  };
}

interface Reply {
  status: number;
  headers: Headers;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  setCookies: Record<string, ParsedCookie>;
}

function browser(api = main, ip = newIp()) {
  const jar: Record<string, string> = {};

  async function request(
    method: string,
    path: string,
    options: {
      body?: unknown;
      origin?: string | null;
      contentType?: string | null;
    } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = { 'x-forwarded-for': ip };
    const cookie = Object.entries(jar)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    if (cookie) headers.cookie = cookie;

    const origin =
      options.origin !== undefined
        ? options.origin
        : method === 'GET'
          ? null
          : APP_URL;
    if (origin !== null) headers.origin = origin;

    let body: string | undefined;
    if (options.body !== undefined) {
      headers['content-type'] = options.contentType ?? 'application/json';
      body =
        typeof options.body === 'string'
          ? options.body
          : JSON.stringify(options.body);
    }

    const response = await fetch(`${api.base}${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(15_000),
    });

    const setCookies: Record<string, ParsedCookie> = {};
    for (const raw of response.headers.getSetCookie()) {
      const parsed = parseCookieHeader(raw);
      setCookies[parsed.name] = parsed;
      const maxAge0 = parsed.attributes.some(
        (attr) => attr.toLowerCase() === 'max-age=0',
      );
      if (maxAge0 || parsed.value === '') delete jar[parsed.name];
      else jar[parsed.name] = parsed.value;
    }

    const text = await response.text();
    let parsedBody: unknown = null;
    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = text;
      }
    }
    return {
      status: response.status,
      headers: response.headers,
      body: parsedBody,
      setCookies,
    };
  }

  return {
    ip,
    jar,
    request,
    signIn: (email: string, password = PASSWORD) =>
      request('POST', '/auth/sign-in/email', { body: { email, password } }),
    signOut: () => request('POST', '/auth/sign-out'),
    me: () => request('GET', '/auth/me'),
    getSession: () => request('GET', '/auth/get-session'),
    changePassword: (currentPassword: string, newPassword: string) =>
      request('POST', '/auth/change-password', {
        body: { currentPassword, newPassword },
      }),
  };
}

const sessionCookieOf = (cookies: Record<string, ParsedCookie>) =>
  Object.values(cookies).find((c) =>
    c.name.endsWith('better-auth.session_token'),
  );

describe('Better Auth sign-up is disabled', () => {
  it('does not expose public sign-up', async () => {
    const reply = await browser().request('POST', '/auth/sign-up/email', {
      body: {
        email: 'nuevo@ejemplo.cl',
        name: 'Intruso',
        password: PASSWORD,
      },
    });
    expect(reply.status).toBe(404);
  });
});

describe('sign-in, cookies and /auth/me', () => {
  it('signs in with normalized email, sets secure HttpOnly cookie and reads /auth/me', async () => {
    const account = await createUser({ name: 'Carla Soto' });
    const client = browser();

    const login = await client.signIn(`  ${account.email.toUpperCase()}  `);
    expect(login.status).toBe(200);
    expect(login.headers.get('cache-control')).toBe('no-store');
    expect(login.body?.token).toBeUndefined();
    expect(login.body?.session?.token).toBeUndefined();

    const sessionRes = await client.getSession();
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body?.token).toBeUndefined();
    expect(sessionRes.body?.session?.token).toBeUndefined();
    expect(sessionRes.body?.user).toMatchObject({
      id: account.id,
      email: account.email,
    });

    const cookie = sessionCookieOf(login.setCookies);
    expect(cookie).toBeDefined();
    expect(cookie!.name).toBe('__Secure-better-auth.session_token');
    expect(cookie!.attributes.map((a) => a.toLowerCase())).toEqual(
      expect.arrayContaining(['httponly', 'secure', 'path=/', 'samesite=lax']),
    );
    expect(
      cookie!.attributes.some((a) => a.toLowerCase().startsWith('domain=')),
    ).toBe(false);

    const me = await client.me();
    expect(me.status).toBe(200);
    expect(me.body).toEqual({
      user: {
        id: account.id,
        name: 'Carla Soto',
        email: account.email,
        isPlatformAdmin: false,
      },
      memberships: [],
      acting: null,
    });
  });

  it('rejects wrong password, unknown email, inactive user and passwordless user', async () => {
    const active = await createUser();
    const inactive = await createUser({ active: false });
    const pending = await createUser({ hash: null });

    expect(
      (await browser().signIn(active.email, 'clave incorrecta')).status,
    ).toBe(401);
    expect((await browser().signIn('nadie@ejemplo.cl')).status).toBe(401);
    expect((await browser().signIn(inactive.email)).status).toBe(401);
    expect((await browser().signIn(pending.email)).status).toBe(401);
  });

  it('rejects forged session cookies and missing sessions on /auth/me', async () => {
    expect((await browser().me()).status).toBe(401);

    const account = await createUser();
    const client = browser();
    await client.signIn(account.email);
    const cookieName = Object.keys(client.jar)[0]!;
    client.jar[cookieName] = `${client.jar[cookieName]!.slice(0, -4)}AAAA`;

    const me = await client.me();
    expect(me.status).toBe(401);
    expect(me.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('CSRF and origin checks (disableOriginCheck: false)', () => {
  it('rejects state-changing requests with missing or foreign Origin', async () => {
    const account = await createUser();
    const client = browser();

    const missing = await client.request('POST', '/auth/sign-in/email', {
      body: { email: account.email, password: PASSWORD },
      origin: null,
    });
    expect(missing.status).toBe(403);
    expect(missing.body).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });

    const foreign = await client.request('POST', '/auth/sign-in/email', {
      body: { email: account.email, password: PASSWORD },
      origin: 'https://evil.example',
    });
    expect(foreign.status).toBe(403);
    expect(foreign.body).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });
  });
});

describe('sign-out and user deactivation', () => {
  it('revokes session server-side on sign-out and clears the cookie', async () => {
    const account = await createUser();
    const client = browser();
    await client.signIn(account.email);
    const savedCookie = { ...client.jar };

    const out = await client.signOut();
    expect(out.status).toBe(200);
    expect(Object.keys(client.jar)).toEqual([]);

    // Replaying the old cookie must still fail server-side.
    Object.assign(client.jar, savedCookie);
    expect((await client.me()).status).toBe(401);
  });

  it('cuts access immediately on both /auth/me and /auth/get-session when an account is deactivated', async () => {
    const account = await createUser();
    const client = browser();
    await client.signIn(account.email);
    expect((await client.me()).status).toBe(200);
    expect((await client.getSession()).body).not.toBeNull();

    await sql('UPDATE users SET active = false WHERE id = $1', [account.id]);
    expect((await client.me()).status).toBe(401);
    const afterDeactivation = await client.getSession();
    expect(afterDeactivation.status).toBe(200);
    expect(afterDeactivation.body).toBeNull();
  });
});

describe('change password', () => {
  it('updates credential hash, bumps password_changed_at and revokes other sessions', async () => {
    const account = await createUser();
    const first = browser();
    const second = browser();
    await first.signIn(account.email);
    await second.signIn(account.email);

    const changed = await first.changePassword(PASSWORD, NEW_PASSWORD);
    expect(changed.status).toBe(200);
    expect(changed.body?.token).toBeUndefined();
    expect(changed.body?.session?.token).toBeUndefined();

    // Current session stays valid, other session is revoked.
    expect((await first.me()).status).toBe(200);
    expect((await second.me()).status).toBe(401);

    // Old password fails, new password works.
    expect((await browser().signIn(account.email, PASSWORD)).status).toBe(401);
    expect((await browser().signIn(account.email, NEW_PASSWORD)).status).toBe(
      200,
    );
  });

  it('rejects weak passwords before Better Auth', async () => {
    const account = await createUser({ name: 'Pedro Morales' });
    const client = browser();
    await client.signIn(account.email);

    const weak = await client.changePassword(PASSWORD, account.email);
    expect(weak.status).toBe(400);
    expect(weak.body).toMatchObject({ code: 'WEAK_PASSWORD' });
  });

  it('accepts a 128-code-point password with emoji (129 UTF-16 units) for change and sign-in', async () => {
    const account = await createUser();
    const emojiPassword = `${'a'.repeat(127)}🌵`;
    const client = browser();
    await client.signIn(account.email);

    const changed = await client.changePassword(PASSWORD, emojiPassword);
    expect(changed.status).toBe(200);

    const signedIn = await browser().signIn(account.email, emojiPassword);
    expect(signedIn.status).toBe(200);
  });

  it('rejects a sign-in whose credential changed while it was being verified', async () => {
    const account = await createUser();
    const client = browser();

    // Bloquea la fila de `users` con FOR UPDATE: el snapshot inicial de sign-in
    // lee sin bloqueo (t0), verifica argon2id y luego `session.create.before`
    // (FOR SHARE) espera a que confirmemos el cambio de `password_changed_at`.
    await admin.query('BEGIN');
    let signInPromise: Promise<Reply>;
    try {
      await admin.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
        account.id,
      ]);
      signInPromise = client.signIn(account.email, PASSWORD);
      await waitFor('sign-in hook to wait on users row lock', async () => {
        const rows = await sql(
          `SELECT 1 FROM pg_stat_activity
           WHERE application_name = 'erp-api' AND wait_event_type = 'Lock'`,
        );
        return rows.length > 0 ? true : undefined;
      });
      await admin.query(
        `UPDATE users SET password_changed_at = now() + interval '1 second' WHERE id = $1`,
        [account.id],
      );
      await admin.query('COMMIT');
    } catch (error) {
      await admin.query('ROLLBACK');
      throw error;
    }

    const reply = await signInPromise;
    expect(reply.status).toBe(401);
    const openSessions = await sql(
      'SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL',
      [account.id],
    );
    expect(openSessions).toEqual([]);
  });

  it('blocks change-password with ACCOUNT_REQUIRED while a PIN cashier is active', async () => {
    const account = await createUser();
    const [biz] = await sql<{ id: string }>(
      `INSERT INTO businesses (name) VALUES ('Local') RETURNING id`,
    );
    const [store] = await sql<{ id: string }>(
      `INSERT INTO stores (business_id, name, name_key) VALUES ($1, 'Uno', 'uno') RETURNING id`,
      [biz!.id],
    );
    const [member] = await sql<{ id: string }>(
      `INSERT INTO memberships (business_id, user_id, roles) VALUES ($1, $2, ARRAY['owner']) RETURNING id`,
      [biz!.id, account.id],
    );

    const client = browser();
    await client.signIn(account.email);
    await sql(
      `UPDATE sessions SET acting_business_id = $2, acting_store_id = $3,
         acting_membership_id = $4, acting_since = now() WHERE user_id = $1`,
      [account.id, biz!.id, store!.id, member!.id],
    );

    const reply = await client.changePassword(PASSWORD, NEW_PASSWORD);
    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
  });
});

describe('rate limiting and log redaction', () => {
  it('rate limits login attempts by IP/email in Valkey', async () => {
    const account = await createUser();
    const client = browser();
    let status = 401;
    for (let i = 0; i < 12; i += 1) {
      const reply = await client.signIn(account.email, `wrong-password-${i}`);
      status = reply.status;
      if (status === 429) break;
    }
    expect(status).toBe(429);
  });

  it('fails closed on auth routes when Valkey is paused', async () => {
    const account = await createUser();
    await pause(valkey.container);
    try {
      const reply = await browser().signIn(account.email);
      expect(reply.status).toBe(503);
      expect(reply.body).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    } finally {
      await unpause(valkey.container);
    }
  });

  it('never logs passwords or session cookies', async () => {
    const account = await createUser();
    const client = browser();
    await client.signIn(account.email);
    const cookieVal = Object.values(client.jar)[0]!;

    const dump = main.log.output();
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(cookieVal);
  });
});
