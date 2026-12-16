import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type Fetch } from './api';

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
  vi.fn<Fetch>(async () => response());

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

  it('envía un Blob tal cual, con su tipo y no como JSON', async () => {
    const fetch = always(() => json(200, {}));
    const photo = new Blob(['bytes'], { type: 'image/webp' });

    await createApiClient({ fetch }).request('/x', {
      method: 'PUT',
      body: photo,
    });

    const [, init] = fetch.mock.calls[0]!;
    expect(init?.body).toBe(photo);
    expect(init?.headers).toEqual({ 'Content-Type': 'image/webp' });
  });

  it.each([
    [undefined, 20_000],
    [60_000, 60_000],
  ])('con timeoutMs %s corta a los %i ms', async (timeoutMs, expected) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetch = always(() => json(200, {}));

    await createApiClient({ fetch }).request('/x', { timeoutMs });

    expect(timeout).toHaveBeenCalledExactlyOnceWith(expected);
    expect(fetch.mock.calls[0]![1]?.signal).toBe(
      timeout.mock.results[0]!.value,
    );
    timeout.mockRestore();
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

describe('eventos de sesión y cajero', () => {
  it('avisa que se perdió la sesión ante UNAUTHENTICATED en rutas protegidas', async () => {
    const client = createApiClient({
      fetch: always(() => fail(401, 'UNAUTHENTICATED')),
    });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(client.request('/businesses/1')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it.each([
    '/auth/sign-in/email',
    '/auth/sign-out',
    '/auth/invitations/accept',
    '/auth/password-reset/confirm',
  ])('no emite sessionLost en ruta pública %s', async (path) => {
    const client = createApiClient({
      fetch: always(() => fail(401, 'UNAUTHENTICATED')),
    });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(
      client.request(path, { method: 'POST' }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(lost).not.toHaveBeenCalled();
  });

  it.each([
    [503, 'SERVICE_UNAVAILABLE'],
    [429, 'TOO_MANY_REQUESTS'],
  ])('no pierde la sesión si la api responde %i', async (status, code) => {
    const client = createApiClient({ fetch: always(() => fail(status, code)) });
    const lost = vi.fn();
    client.onSessionLost(lost);

    await expect(client.request('/a')).rejects.toMatchObject({ code });
    expect(lost).not.toHaveBeenCalled();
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
