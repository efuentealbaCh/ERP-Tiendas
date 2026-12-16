/**
 * El cliente contra un servidor S3 de mentira: qué pide y qué deja en el log
 * cuando falla. Contra Garage real: `media-storage.int-spec.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { captureLogger } from '../../../test/support/capture-logger';
import { ApiError } from '../../http/api-error';
import { createMediaStorage, newMediaKey } from './media-storage';

const KEY_ID = 'GKunit0000000000000000000';
const SECRET = 'unit-secret-key';
/** Lo que un servidor puede repetir en su respuesta de error. */
const LEAK = 'mensaje-que-no-va-al-log';
const KEY = 'businesses/b1/catalog/abc';
const VARIANTS = { thumb: Buffer.from('thumb'), full: Buffer.from('full') };

interface Seen {
  method: string;
  path: string;
  contentType: string | undefined;
  cacheControl: string | undefined;
}

type Reply = { status: number; body?: string } | 'hang';

let server: Server;
let requests: Seen[];
let replyTo: (request: Seen) => Reply;
let storage: ReturnType<typeof createMediaStorage>;
let log: ReturnType<typeof captureLogger>;

beforeEach(async () => {
  requests = [];
  replyTo = () => ({ status: 200 });
  server = createServer((request, response) => {
    const seen: Seen = {
      method: request.method!,
      path: new URL(request.url!, 'http://unused').pathname,
      contentType: request.headers['content-type'],
      cacheControl: request.headers['cache-control'],
    };
    requests.push(seen);
    request.resume();
    request.on('end', () => {
      const reply = replyTo(seen);
      if (reply === 'hang') return;
      response.writeHead(reply.status, { 'content-type': 'application/xml' });
      response.end(reply.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  log = captureLogger();
  storage = createMediaStorage(
    {
      S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      S3_REGION: 'garage',
      S3_MEDIA_BUCKET: 'erp-media',
      S3_MEDIA_ACCESS_KEY_ID: KEY_ID,
      S3_MEDIA_SECRET_ACCESS_KEY: SECRET,
    },
    log.logger,
    { timeoutMs: 1_000 },
  );
});

afterEach(async () => {
  storage.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** El error con el que falla un Effect del almacenamiento. */
const failureOf = (effect: Effect.Effect<unknown, ApiError>) =>
  Effect.runPromise(Effect.flip(effect));

const refusal: Reply = {
  status: 403,
  body: `<?xml version="1.0"?><Error><Code>AccessDenied</Code><Message>${LEAK} ${KEY_ID}</Message></Error>`,
};

describe('newMediaKey', () => {
  it('adds 16 random bytes in base64url to the prefix', () => {
    const keys = Array.from({ length: 50 }, () =>
      newMediaKey('businesses/b1/catalog'),
    );

    for (const key of keys) {
      expect(key).toMatch(/^businesses\/b1\/catalog\/[A-Za-z0-9_-]{22}$/);
    }
    expect(new Set(keys).size).toBe(50);
  });
});

describe('media storage', () => {
  it('uploads both variants as immutable WebP with path-style requests', async () => {
    await Effect.runPromise(storage.putPhoto(KEY, VARIANTS));

    const immutable = {
      method: 'PUT',
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    };
    expect(requests.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { ...immutable, path: `/erp-media/${KEY}/1024.webp` },
      { ...immutable, path: `/erp-media/${KEY}/256.webp` },
    ]);
  });

  it('deletes both variants', async () => {
    replyTo = () => ({ status: 204 });

    await Effect.runPromise(storage.deletePhoto(KEY));

    expect(
      requests.map(({ method, path }) => `${method} ${path}`).sort(),
    ).toEqual([
      `DELETE /erp-media/${KEY}/1024.webp`,
      `DELETE /erp-media/${KEY}/256.webp`,
    ]);
  });

  it('removes the variant that was uploaded when the other one fails', async () => {
    replyTo = ({ method, path }) =>
      method === 'PUT' && path.endsWith('/1024.webp')
        ? refusal
        : { status: 200 };

    const error = await failureOf(storage.putPhoto(KEY, VARIANTS));

    expect(error.code).toBe('SERVICE_UNAVAILABLE');
    expect(
      requests.filter(({ method }) => method === 'DELETE').map((r) => r.path),
    ).toContain(`/erp-media/${KEY}/256.webp`);
  });

  it.each([
    ['put', () => storage.putPhoto(KEY, VARIANTS)],
    ['delete', () => storage.deletePhoto(KEY)],
  ])(
    'turns a refused %s into a 503 and logs only class, code and status',
    async (operation, run) => {
      replyTo = () => refusal;

      const error = await failureOf(run());

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
      });
      expect(error.cause).toBeUndefined();
      expect(error.message).not.toContain(LEAK);
      const entry = expect.objectContaining({
        level: 'error',
        operation,
        errorName: 'AccessDenied',
        errorCode: 'AccessDenied',
        httpStatus: 403,
      });
      expect(log.entries()).toEqual([entry, entry]);
      for (const text of [LEAK, KEY_ID, SECRET, KEY]) {
        expect(log.output()).not.toContain(text);
      }
    },
  );

  it('gives up with a 503 when the server never answers', async () => {
    replyTo = () => 'hang';
    const started = Date.now();

    const error = await failureOf(storage.putPhoto(KEY, VARIANTS));

    expect(error.statusCode).toBe(503);
    expect(Date.now() - started).toBeLessThan(4_000);
    expect(log.output()).not.toContain(SECRET);
    expect(log.output()).not.toContain(KEY);
  });
});
