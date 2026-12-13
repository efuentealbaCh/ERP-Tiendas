import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
import { createServer, type Server } from 'node:http';
import { captureLogger } from '../../test/support/capture-logger';
import { APP_ORIGIN, fakeAccess } from '../../test/support/fake-access';
import { apiError } from './api-error';
import { createExpressApp } from './express-app';
import { closeHttpServer, listen } from './http-server';
import type { Route } from './routes';

const routes: Route[] = [
  {
    method: 'post',
    path: '/echo',
    policy: { public: true },
    handler: (request, response) => {
      response.json(request.body);
    },
  },
  {
    method: 'get',
    path: '/items/:id',
    policy: { public: true },
    handler: () => {
      throw apiError(409, 'NAME_TAKEN', 'Ese nombre ya existe.', {
        field: 'name',
      });
    },
  },
  {
    method: 'get',
    path: '/boom',
    policy: { public: true },
    handler: async () => {
      throw new Error('internal secret detail');
    },
  },
];

describe('createExpressApp', () => {
  const log = captureLogger();
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = createServer(createExpressApp(routes, log.logger, fakeAccess()));
    const { port } = await listen(server, 0, '127.0.0.1');
    base = `http://127.0.0.1:${port}`;
  });
  afterAll(() => closeHttpServer(server, 100));

  async function call(path: string, init?: RequestInit) {
    const response = await fetch(`${base}${path}`, init);
    return { response, body: (await response.json()) as unknown };
  }

  const postJson = (body: string) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: APP_ORIGIN },
    body,
  });

  it('serves the routes under /api without announcing the framework', async () => {
    const { response, body } = await call('/api/echo', postJson('{"a":1}'));
    expect(response.status).toBe(200);
    expect(body).toEqual({ a: 1 });
    expect(response.headers.get('x-powered-by')).toBeNull();
  });

  it.each(['/api/nope', '/echo', '/'])('answers 404 for %s', async (path) => {
    const { response, body } = await call(path);
    expect(response.status).toBe(404);
    expect(body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'No encontramos lo que buscas.',
    });
  });

  it('returns the shape of an api error, with its details', async () => {
    const { response, body } = await call('/api/items/1');
    expect(response.status).toBe(409);
    expect(body).toEqual({
      statusCode: 409,
      code: 'NAME_TAKEN',
      message: 'Ese nombre ya existe.',
      details: { field: 'name' },
    });
  });

  it('rejects invalid JSON without repeating it', async () => {
    const { response, body } = await call(
      '/api/echo',
      postJson('{"password":"hunter2"'),
    );
    expect(response.status).toBe(400);
    expect(body).toEqual({
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'El cuerpo no es un JSON válido.',
    });
  });

  it('rejects bodies that are too large', async () => {
    const { response, body } = await call(
      '/api/echo',
      postJson(JSON.stringify({ text: 'a'.repeat(200_000) })),
    );
    expect(response.status).toBe(413);
    expect(body).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it.each([
    ['charset', { 'content-type': 'application/json; charset=iso-8859-1' }],
    [
      'encoding',
      { 'content-type': 'application/json', 'content-encoding': 'nope' },
    ],
  ])('answers an unsupported %s with its stable code', async (_c, headers) => {
    const init = postJson('{}');
    const { response, body } = await call('/api/echo', {
      ...init,
      headers: { ...(init.headers as Record<string, string>), ...headers },
    });
    expect(response.status).toBe(415);
    expect(body).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
  });

  it('keeps the status of other client errors', async () => {
    const { response, body } = await call('/api/items/%E0%A4%A');
    expect(response.status).toBe(400);
    expect(body).toEqual({
      statusCode: 400,
      code: 'INVALID_REQUEST',
      message: 'La solicitud no es válida.',
    });
  });

  it('hides unexpected errors and logs them without the query string', async () => {
    const { response, body } = await call('/api/boom?phone=56912345678');
    expect(response.status).toBe(500);
    expect(body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Ocurrió un error inesperado. Intenta de nuevo.',
    });
    expect(log.output()).toContain('internal secret detail');
    expect(log.output()).not.toContain('56912345678');
    expect(log.entries().at(-1)).toMatchObject({
      requestId: response.headers.get('x-request-id'),
    });
  });
});

describe('closeHttpServer', () => {
  function slowServer(delayMs: number) {
    return createServer((_request, response) => {
      const timer = setTimeout(() => response.end('done'), delayMs);
      // Sin esto, una respuesta cortada deja el temporizador pendiente.
      response.on('close', () => clearTimeout(timer));
    });
  }

  it('does nothing if the server never listened', async () => {
    await expect(closeHttpServer(slowServer(0), 10)).resolves.toBeUndefined();
  });

  it('waits for the requests in flight, even with keep-alive', async () => {
    const server = slowServer(200);
    const { port } = await listen(server, 0, '127.0.0.1');
    const request = fetch(`http://127.0.0.1:${port}`).then((r) => r.text());
    await new Promise((resolve) => server.once('request', resolve));

    const started = Date.now();
    await closeHttpServer(server, 10_000);

    await expect(request).resolves.toBe('done');
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('cuts the requests that outlive the drain period', async () => {
    const server = slowServer(5_000);
    const { port } = await listen(server, 0, '127.0.0.1');
    const request = fetch(`http://127.0.0.1:${port}`).catch(() => 'cut');
    await new Promise((resolve) => server.once('request', resolve));

    const started = Date.now();
    await closeHttpServer(server, 100);

    await expect(request).resolves.toBe('cut');
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('fails to listen on a busy port', async () => {
    const first = slowServer(0);
    const { port } = await listen(first, 0, '127.0.0.1');

    await expect(listen(slowServer(0), port, '127.0.0.1')).rejects.toThrow(
      /EADDRINUSE|port .* in use/,
    );
    await closeHttpServer(first, 10);
  });
});
