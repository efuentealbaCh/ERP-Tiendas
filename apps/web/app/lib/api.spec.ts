import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, createSessionLock } from './api';

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
const fail = (status: number, code: string, details?: unknown) =>
  json(status, {
    statusCode: status,
    code,
    message: `msg ${code}`,
    details,
  });
const empty = (status = 204) => new Response(null, { status });
const always = (response: () => Response) =>
  vi.fn<typeof fetch>(async () => response());

/**
 * Api falsa con cookies compartidas entre pestañas: el acceso está vencido y la
 * renovación lo recupera.
 */
function fakeApi(refresh?: () => Response | Promise<Response>) {
  const state = { accessValid: false, urls: [] as string[] };
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const url = String(input);
    state.urls.push(url);
    await Promise.resolve();
    if (url === '/api/auth/refresh') {
      if (refresh) return refresh();
      state.accessValid = true;
      return empty();
    }
    return state.accessValid
      ? json(200, { url })
      : fail(401, 'UNAUTHENTICATED');
  });
  const refreshes = () =>
    state.urls.filter((url) => url === '/api/auth/refresh').length;
  return { state, fetch, refreshes };
}

describe('request', () => {
  it('envía JSON al mismo origen y devuelve la respuesta', async () => {
    const fetch = always(() => json(201, { id: '1' }));

    await expect(
      createApiClient({ fetch }).request('/x', {
        method: 'POST',
        body: { a: 1 },
      }),
    ).resolves.toEqual({ id: '1' });

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/x');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('no declara tipo de contenido sin cuerpo y arma la consulta', async () => {
    const fetch = always(() => json(200, {}));

    await createApiClient({ fetch }).request('/x', {
      query: { a: 'b c', limit: 10, empty: '', missing: undefined },
    });

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/x?a=b+c&limit=10');
    expect(init?.headers).toEqual({});
    expect(init?.body).toBeUndefined();
  });

  it.each([202, 204])('no espera cuerpo con %i', async (status) => {
    const client = createApiClient({ fetch: always(() => empty(status)) });
    await expect(client.request('/x')).resolves.toBeUndefined();
  });

  it('entrega el error de la api con código, estado y detalles', async () => {
    const client = createApiClient({
      fetch: always(() => fail(409, 'LAST_OWNER', { currentRevision: 2 })),
    });

    const error = await client.request('/x').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: 'LAST_OWNER',
      message: 'msg LAST_OWNER',
      details: { currentRevision: 2 },
    });
  });

  it.each([
    [502, 'SERVICE_UNAVAILABLE'],
    [500, 'INTERNAL_ERROR'],
  ])('traduce un %i sin cuerpo de la api', async (status, code) => {
    const client = createApiClient({
      fetch: always(() => new Response('<html>', { status })),
    });
    await expect(client.request('/x')).rejects.toMatchObject({ code, status });
  });

  it('traduce un fallo de red', async () => {
    const client = createApiClient({
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await expect(client.request('/x')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });

  it('traduce un 200 que no es JSON', async () => {
    const client = createApiClient({
      fetch: always(() => new Response('<html>', { status: 200 })),
    });
    await expect(client.request('/x')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });
});

describe('renovación de la sesión', () => {
  it('renueva ante UNAUTHENTICATED y repite la solicitud', async () => {
    const server = fakeApi();

    await expect(
      createApiClient({ fetch: server.fetch }).request('/auth/me'),
    ).resolves.toEqual({ url: '/api/auth/me' });
    expect(server.refreshes()).toBe(1);
  });

  it('renueva una sola vez con varias solicitudes simultáneas', async () => {
    const server = fakeApi();
    const client = createApiClient({ fetch: server.fetch });

    await Promise.all(['/a', '/b', '/c'].map((p) => client.request(p)));

    expect(server.refreshes()).toBe(1);
  });

  it('renueva una sola vez entre dos pestañas con el mismo candado', async () => {
    const server = fakeApi();
    const lock = createSessionLock(undefined);
    const tabs = [1, 2].map(() =>
      createApiClient({ fetch: server.fetch, lock }),
    );

    await Promise.all(tabs.map((tab) => tab.request('/a')));

    expect(server.refreshes()).toBe(1);
  });

  it('no renueva si otra pestaña ya lo hizo mientras esperaba', async () => {
    const server = fakeApi();
    const client = createApiClient({
      fetch: server.fetch,
      lock: (work) => {
        server.state.accessValid = true;
        return work();
      },
    });

    await client.request('/a');

    expect(server.refreshes()).toBe(0);
  });

  it.each([
    '/auth/login',
    '/auth/logout',
    '/auth/refresh',
    '/auth/invitations/accept',
    '/auth/password-reset/confirm',
  ])('no renueva en %s', async (path) => {
    const fetch = always(() => fail(401, 'UNAUTHENTICATED'));

    await expect(
      createApiClient({ fetch }).request(path, { method: 'POST' }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('no renueva con INVALID_CREDENTIALS', async () => {
    const fetch = always(() => fail(401, 'INVALID_CREDENTIALS'));

    await expect(
      createApiClient({ fetch }).request('/x'),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('avisa que se perdió la sesión si la renovación responde 401', async () => {
    const server = fakeApi(() => fail(401, 'UNAUTHENTICATED'));
    const client = createApiClient({ fetch: server.fetch });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(client.request('/a')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it.each([
    [503, 'SERVICE_UNAVAILABLE'],
    [429, 'TOO_MANY_REQUESTS'],
  ])('no pierde la sesión si renovar responde %i', async (status, code) => {
    const server = fakeApi(() => fail(status, code));
    const client = createApiClient({ fetch: server.fetch });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(client.request('/a')).rejects.toMatchObject({ code });
    expect(lost).not.toHaveBeenCalled();
  });

  it('no pierde la sesión si la renovación falla por la red', async () => {
    const server = fakeApi(() => Promise.reject(new TypeError('offline')));
    const client = createApiClient({ fetch: server.fetch });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(client.request('/a')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    expect(lost).not.toHaveBeenCalled();
  });

  it('avisa si tras renovar sigue sin sesión, sin insistir', async () => {
    const server = fakeApi(() => empty());
    const client = createApiClient({ fetch: server.fetch });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(client.request('/a')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(lost).toHaveBeenCalledTimes(1);
    expect(server.refreshes()).toBe(1);
  });

  it('con sessionLock ejecuta la solicitud entera bajo el candado', async () => {
    const server = fakeApi();
    const events: string[] = [];
    const lock = createSessionLock(undefined);
    const client = createApiClient({
      fetch: async (input, init) => {
        events.push(String(input));
        return server.fetch(input, init);
      },
      lock: (work) =>
        lock(async () => {
          events.push('lock');
          try {
            return await work();
          } finally {
            events.push('unlock');
          }
        }),
    });

    await client.request('/auth/password', {
      method: 'POST',
      body: {},
      sessionLock: true,
    });

    expect(events).toEqual([
      'lock',
      '/api/auth/password',
      '/api/auth/refresh',
      '/api/auth/password',
      'unlock',
    ]);
  });

  it('avisa cuando un cajero debe entrar con su PIN', async () => {
    const client = createApiClient({
      fetch: always(() => fail(403, 'CASHIER_SWITCH_REQUIRED')),
    });
    const required = vi.fn();
    const unsubscribe = client.onCashierSwitchRequired(required);

    await client.request('/a').catch((e: unknown) => e);
    unsubscribe();
    await client.request('/a').catch((e: unknown) => e);

    expect(required).toHaveBeenCalledTimes(1);
  });
});

describe('createSessionLock', () => {
  it('usa Web Locks con el nombre erp-refresh', async () => {
    const request = vi.fn((_name: string, work: () => Promise<unknown>) =>
      work(),
    );
    const lock = createSessionLock({ request } as unknown as LockManager);

    await expect(lock(async () => 7)).resolves.toBe(7);
    expect(request.mock.calls[0]?.[0]).toBe('erp-refresh');
  });

  it('sin Web Locks ejecuta de a uno, también tras un fallo', async () => {
    const lock = createSessionLock(undefined);
    const events: string[] = [];
    const step =
      (name: string, error = false) =>
      async () => {
        events.push(`start ${name}`);
        await new Promise((resolve) => setTimeout(resolve, 1));
        events.push(`end ${name}`);
        if (error) throw new Error(name);
      };

    await Promise.allSettled([lock(step('a', true)), lock(step('b'))]);

    expect(events).toEqual(['start a', 'end a', 'start b', 'end b']);
  });
});
