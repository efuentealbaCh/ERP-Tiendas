import {
  describe,
  expect,
  it,
  beforeAll,
  afterAll,
  beforeEach,
} from 'bun:test';
import { createServer, type Server } from 'node:http';
import { captureLogger } from '../../test/support/capture-logger';
import {
  APP_ORIGIN,
  fakeAccess,
  identity,
} from '../../test/support/fake-access';
import { apiError } from './api-error';
import { createExpressApp } from './express-app';
import { closeHttpServer, listen } from './http-server';
import type { Route, RoutePolicy } from './routes';

const log = captureLogger();
const access = fakeAccess();

const echo = (
  method: Route['method'],
  path: Route['path'],
  policy: RoutePolicy,
): Route => ({
  method,
  path,
  policy,
  handler: (request, response, context) => {
    response.json({
      body: request.body ?? null,
      requestId: context.requestId,
      userId: context.session?.userId ?? null,
      businessId: context.business?.businessId ?? null,
      storeId: context.business?.storeId ?? null,
    });
  },
});

const routes: Route[] = [
  echo('get', '/open', { public: true }),
  echo('post', '/open', { public: true }),
  echo('put', '/open', { public: true }),
  echo('patch', '/open', { public: true }),
  echo('delete', '/open', { public: true }),
  echo('get', '/any', { session: 'any' }),
  echo('post', '/account', { session: 'account' }),
  echo('get', '/platform', { platform: true }),
  echo('get', '/businesses/:businessId', { business: {} }),
  echo('patch', '/businesses/:businessId/stores/:storeId', {
    business: {
      action: 'settings.manage',
      store: true,
      allowInactiveStore: true,
    },
  }),
  echo('post', '/auth/login', { public: true, limit: 'login' }),
  echo('post', '/auth/password', { session: 'account', limit: 'password' }),
  echo('get', '/health', { public: true, limit: 'health' }),
  echo('post', '/businesses/:businessId/invitations', {
    business: { action: 'members.manage' },
    limit: 'invitations',
  }),
  echo('put', '/businesses/:businessId/stores/:storeId/pin', {
    business: { store: true, account: true },
    limit: 'pin',
  }),
  echo('post', '/businesses/:businessId/stores/:storeId/cashier', {
    business: { store: true, cashierSwitch: true },
    limit: 'cashier',
  }),
];

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(createExpressApp(routes, log.logger, access));
  const { port } = await listen(server, 0, '127.0.0.1');
  base = `http://127.0.0.1:${port}/api`;
});
afterAll(() => closeHttpServer(server, 100));
beforeEach(() => access.reset());

async function call(
  path: string,
  {
    method = 'GET',
    headers = {},
    body,
  }: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
) {
  const response = await fetch(`${base}${path}`, { method, headers, body });
  const text = await response.text();
  return {
    response,
    status: response.status,
    body: (text.startsWith('{') ? JSON.parse(text) : null) as Record<
      string,
      unknown
    > | null,
  };
}

const sameOrigin = { origin: APP_ORIGIN };
const json = { ...sameOrigin, 'content-type': 'application/json' };

describe('request id', () => {
  it('is new on every request and reaches the handler', async () => {
    const first = await call('/open', {
      headers: { 'x-request-id': 'chosen-by-the-client' },
    });
    const second = await call('/open');
    const id = first.response.headers.get('x-request-id');

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.body).toMatchObject({ requestId: id });
    expect(second.response.headers.get('x-request-id')).not.toBe(id);
  });

  it('is sent on unknown routes too', async () => {
    const { response } = await call('/nope');

    expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('Origin check', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'rejects a %s from another origin, even on public routes',
    async (method) => {
      const result = await call('/open', {
        method,
        headers: { origin: 'https://evil.example' },
      });

      expect(result.status).toBe(403);
      expect(result.body).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });
    },
  );

  it.each<[string, Record<string, string>]>([
    ['no Origin', {}],
    ['a null origin', { origin: 'null' }],
    ['a longer host', { origin: `${APP_ORIGIN}.evil.example` }],
    ['another port', { origin: `${APP_ORIGIN}:8443` }],
    ['another scheme', { origin: 'http://app.example' }],
    ['a trailing slash', { origin: `${APP_ORIGIN}/` }],
    ['same-site but no Origin', { 'sec-fetch-site': 'same-site' }],
    [
      'a wrong Origin despite Sec-Fetch-Site',
      { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' },
    ],
  ])('rejects %s', async (_case, headers) => {
    const result = await call('/open', { method: 'POST', headers });

    expect(result.status).toBe(403);
  });

  it.each<[string, Record<string, string>]>([
    ['the origin of APP_URL', sameOrigin],
    ['no Origin but a same-origin fetch', { 'sec-fetch-site': 'same-origin' }],
  ])('accepts %s', async (_case, headers) => {
    const result = await call('/open', { method: 'POST', headers });

    expect(result.status).toBe(200);
  });

  it('does not apply to GET', async () => {
    const result = await call('/open', {
      headers: { origin: 'https://evil.example' },
    });

    expect(result.status).toBe(200);
  });
});

describe('content type', () => {
  it.each([
    ['a form', 'application/x-www-form-urlencoded', 'a=1'],
    ['plain text', 'text/plain', '{"a":1}'],
    ['a multipart form', 'multipart/form-data; boundary=x', '--x--'],
    ['a look-alike type', 'application/jsonx', '{}'],
    ['an empty form', 'application/x-www-form-urlencoded', ''],
  ])('rejects %s', async (_case, type, body) => {
    const result = await call('/open', {
      method: 'POST',
      headers: { ...sameOrigin, 'content-type': type },
      body,
    });

    expect(result.status).toBe(415);
    expect(result.body).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
  });

  it('accepts JSON with parameters', async () => {
    const result = await call('/open', {
      method: 'POST',
      headers: {
        ...sameOrigin,
        'content-type': 'Application/JSON; charset=utf-8',
      },
      body: '{"a":1}',
    });

    expect(result.body).toMatchObject({ body: { a: 1 } });
  });

  it('accepts a request without a body or a type', async () => {
    const result = await call('/open', {
      method: 'DELETE',
      headers: sameOrigin,
    });

    expect(result.status).toBe(200);
  });
});

describe('route policies', () => {
  it.each([
    ['GET', '/any'],
    ['POST', '/account'],
    ['GET', '/platform'],
  ])('answers 401 to %s %s without a session', async (method, path) => {
    const result = await call(path, { method, headers: sameOrigin });

    expect(result.status).toBe(401);
    expect(result.body).toEqual({
      statusCode: 401,
      code: 'UNAUTHENTICATED',
      message: expect.any(String),
    });
  });

  it('gives the handler the identity of the session', async () => {
    access.identity = identity();
    const result = await call('/any');

    expect(result.body).toMatchObject({ userId: identity().userId });
    expect(result.response.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps account actions away from an active cashier', async () => {
    access.identity = identity({
      acting: {
        businessId: '0193f1a2-0000-7000-8000-000000000001',
        storeId: '0193f1a2-0000-7000-8000-000000000002',
        membershipId: '0193f1a2-0000-7000-8000-000000000003',
        since: new Date(0),
        voided: false,
      },
    });

    expect((await call('/any')).status).toBe(200);
    const result = await call('/account', {
      method: 'POST',
      headers: sameOrigin,
    });
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
  });

  it.each([
    ['someone else', identity()],
    [
      'an operator with an active cashier',
      identity({
        isPlatformAdmin: true,
        acting: {
          businessId: '0193f1a2-0000-7000-8000-000000000001',
          storeId: '0193f1a2-0000-7000-8000-000000000002',
          membershipId: '0193f1a2-0000-7000-8000-000000000003',
          since: new Date(0),
          voided: false,
        },
      }),
    ],
  ])('hides the platform routes from %s', async (_case, who) => {
    access.identity = who;
    const result = await call('/platform');

    expect(result.status).toBe(404);
    expect(result.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lets the operator in', async () => {
    access.identity = identity({ isPlatformAdmin: true });

    expect((await call('/platform')).status).toBe(200);
  });

  it.each<[string, unknown]>([
    ['no policy', undefined],
    ['an empty policy', {}],
    ['public: false', { public: false }],
    ['an unknown session kind', { session: 'owner' }],
    ['platform: false', { platform: false }],
    ['two kinds at once', { public: true, session: 'any' }],
    ['an unknown key', { public: true, role: 'owner' }],
    ['an unknown limit', { public: true, limit: 'none' }],
    ['public mixed with business', { public: true, business: {} }],
  ])('refuses to register a route with %s', (_case, policy) => {
    const route = {
      method: 'get',
      path: '/private',
      policy,
      handler: () => undefined,
    } as unknown as Route;

    expect(() => createExpressApp([route], log.logger, access)).toThrow(
      'GET /private',
    );
  });

  // Un cuerpo de hasta 8 MB solo se lee de quien ya tiene acceso a un negocio.
  it.each<[string, Route['method'], string, unknown]>([
    ['a public route', 'put', '/photo', { public: true, body: 'image' }],
    ['a session route', 'put', '/photo', { session: 'any', body: 'image' }],
    [
      'a read',
      'get',
      '/businesses/:businessId/logo',
      { business: {}, body: 'image' },
    ],
    [
      'an unknown body kind',
      'put',
      '/businesses/:businessId/logo',
      { business: {}, body: 'multipart' },
    ],
  ])('refuses an image body on %s', (_case, method, path, policy) => {
    const route = {
      method,
      path,
      policy,
      handler: () => undefined,
    } as unknown as Route;

    expect(() => createExpressApp([route], log.logger, access)).toThrow(path);
  });
});

describe('business policy', () => {
  const BUSINESS = '/businesses/biz-1';

  it('needs a session before looking at the business', async () => {
    const result = await call(BUSINESS);

    expect(result.status).toBe(401);
    expect(access.targets).toEqual([]);
  });

  it('authorizes a read and gives the handler its context', async () => {
    access.identity = identity();
    const result = await call(BUSINESS);

    expect(result.body).toMatchObject({ businessId: 'biz-1', storeId: null });
    expect(result.response.headers.get('cache-control')).toBe('no-store');
    expect(access.targets).toEqual([
      { businessId: 'biz-1', storeId: null, writes: false, requirement: {} },
    ]);
  });

  it('passes the store and tells that the method writes', async () => {
    access.identity = identity();
    await call(`${BUSINESS}/stores/store-1`, {
      method: 'PATCH',
      headers: sameOrigin,
    });

    expect(access.targets).toEqual([
      {
        businessId: 'biz-1',
        storeId: 'store-1',
        writes: true,
        requirement: {
          action: 'settings.manage',
          store: true,
          allowInactiveStore: true,
        },
      },
    ]);
  });

  it('answers what the authorization decides, without reading the body', async () => {
    access.identity = identity();
    access.businessError = apiError(404, 'BUSINESS_NOT_FOUND', 'No está.');
    const result = await call(`${BUSINESS}/stores/store-1`, {
      method: 'PATCH',
      headers: json,
      body: '{broken',
    });

    expect(result.status).toBe(404);
    expect(result.body).toMatchObject({ code: 'BUSINESS_NOT_FOUND' });
  });

  it('checks the origin before looking at the business', async () => {
    access.identity = identity();
    const result = await call(`${BUSINESS}/stores/store-1`, {
      method: 'PATCH',
    });

    expect(result.body).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });
    expect(access.targets).toEqual([]);
  });

  const ROOT = '/businesses/:businessId';
  const STORE = `${ROOT}/stores/:storeId`;

  it.each<[string, string, unknown]>([
    ['a path without :businessId', '/private', { business: {} }],
    ['a platform path', `/platform${ROOT}`, { business: {} }],
    ['business: true', ROOT, { business: true }],
    ['business: null', ROOT, { business: null }],
    ['an unknown action', ROOT, { business: { action: 'sales.delete' } }],
    ['an inherited action name', ROOT, { business: { action: 'toString' } }],
    ['an undefined action', ROOT, { business: { action: undefined } }],
    ['an unknown module', ROOT, { business: { module: 'billing' } }],
    ['an unknown requirement', ROOT, { business: { role: 'owner' } }],
    ['store: false', STORE, { business: { store: false } }],
    ['account: false', ROOT, { business: { account: false } }],
    ['a :storeId it does not check', STORE, { business: {} }],
    ['a store check without :storeId', ROOT, { business: { store: true } }],
    [
      'an inactive-store exception without a store',
      ROOT,
      { business: { allowInactiveStore: true } },
    ],
    [
      'a cashier switch without a store',
      ROOT,
      { business: { cashierSwitch: true } },
    ],
    [
      'cashierSwitch: false',
      STORE,
      { business: { store: true, cashierSwitch: false } },
    ],
    ['a business path with a session policy', ROOT, { session: 'any' }],
    ['a public business path', ROOT, { public: true }],
  ])('refuses to register %s', (_case, path, policy) => {
    const route = {
      method: 'get',
      path,
      policy,
      handler: () => undefined,
    } as unknown as Route;

    expect(() => createExpressApp([route], log.logger, access)).toThrow(
      `GET ${path}`,
    );
  });
});

describe('request limits', () => {
  it.each<[string, Record<string, string>, number, string]>([
    [
      'from another origin',
      { origin: 'https://evil.example', 'content-type': 'application/json' },
      403,
      'ORIGIN_NOT_ALLOWED',
    ],
    [
      'with a body that is not JSON',
      { ...sameOrigin, 'content-type': 'text/plain' },
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    ],
  ])(
    'never counts a request %s, even from a blocked address',
    async (_case, headers, status, code) => {
      access.blocked = 'ip';
      const result = await call('/auth/login', {
        method: 'POST',
        headers,
        body: '{}',
      });

      expect(result.status).toBe(status);
      expect(result.body).toMatchObject({ code });
      expect(access.attempts).toEqual([]);
    },
  );

  // En un `GET` no se comprueban el origen ni el tipo.
  it('counts a read from any origin', async () => {
    await call('/open', { headers: { origin: 'https://evil.example' } });

    expect(access.attempts).toEqual([expect.objectContaining({ by: 'ip' })]);
  });

  it('limits by address before looking for a session', async () => {
    access.blocked = 'ip';
    const result = await call('/account', {
      method: 'POST',
      headers: sameOrigin,
    });

    expect(result.status).toBe(429);
    expect(result.response.headers.get('retry-after')).toBe('42');
    expect(result.body).toEqual({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
      message: expect.any(String),
      details: { retryAfterSeconds: 42 },
    });
  });

  it('does not read the body of a blocked request', async () => {
    access.blocked = 'ip';
    const result = await call('/open', {
      method: 'POST',
      headers: json,
      body: '{broken',
    });

    expect(result.status).toBe(429);
  });

  it('uses the limit of the route, or the default one', async () => {
    await call('/open');
    await call('/health');

    expect(access.attempts).toEqual([
      expect.objectContaining({ limit: 'default', route: 'GET /open' }),
      expect.objectContaining({ limit: 'health', route: 'GET /health' }),
    ]);
  });

  it('fails closed only under /auth', async () => {
    await call('/open');
    await call('/auth/login', { method: 'POST', headers: json, body: '{}' });

    expect(access.attempts.map((a) => [a.route, a.failClosed])).toEqual([
      ['GET /open', false],
      ['POST /auth/login', true],
    ]);
  });

  const STORE_URL = '/businesses/biz-1/stores/store-1';

  it.each<[string, string, string]>([
    ['PUT', 'pin', 'user'],
    ['POST', 'cashier', 'session'],
  ])('fails closed on %s of the %s route', async (method, suffix, by) => {
    access.identity = identity();
    await call(`${STORE_URL}/${suffix}`, { method, headers: sameOrigin });

    expect(
      access.attempts.map((a): [string, boolean] => [a.by, a.failClosed]),
    ).toEqual([
      ['ip', true],
      [by, true],
    ]);
  });

  it('counts the cashier switches per session', async () => {
    access.identity = identity();
    await call(`${STORE_URL}/cashier`, {
      method: 'POST',
      headers: sameOrigin,
    });

    expect(access.attempts.at(-1)).toMatchObject({
      limit: 'cashier',
      by: 'session',
      subject: identity().sessionId,
    });
  });

  it('also limits by email, normalized, once the body is read', async () => {
    await call('/auth/login', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: ' Duena@Ejemplo.CL ' }),
    });

    expect(access.attempts.map((a) => [a.by, a.subject])).toEqual([
      ['ip', '127.0.0.1'],
      ['email', 'duena@ejemplo.cl'],
    ]);
  });

  it('also limits by person once the session is known', async () => {
    access.identity = identity();
    await call('/auth/password', { method: 'POST', headers: sameOrigin });

    expect(access.attempts.map((a) => [a.by, a.subject])).toEqual([
      ['ip', '127.0.0.1'],
      ['user', identity().userId],
    ]);
  });

  const invite = () => {
    access.identity = identity();
    return call('/businesses/some-business/invitations', {
      method: 'POST',
      headers: sameOrigin,
    });
  };

  it('also limits by business once the access to it is authorized', async () => {
    await invite();

    expect(access.attempts.map((a) => [a.by, a.subject])).toEqual([
      ['ip', '127.0.0.1'],
      ['business', 'some-business'],
    ]);
  });

  it('never counts against a business for someone without access', async () => {
    access.businessError = apiError(404, 'BUSINESS_NOT_FOUND', 'No.');

    const result = await invite();

    expect(result.status).toBe(404);
    expect(access.attempts.map((a) => a.by)).toEqual(['ip']);
  });

  it('answers 429 when the business reaches its limit', async () => {
    access.blocked = 'business';

    expect((await invite()).status).toBe(429);
  });

  it('trusts exactly one proxy for the client address', async () => {
    await call('/open', {
      headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.9' },
    });

    expect(access.attempts[0]).toMatchObject({ subject: '203.0.113.9' });
  });
});
