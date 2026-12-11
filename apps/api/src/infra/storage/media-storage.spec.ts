/**
 * El cliente contra un servidor S3 de mentira: qué pide y qué deja en el log
 * cuando falla. Contra Garage real: `media-storage.int-spec.ts`.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { captureLogger } from '../../../test/support/capture-logger';
import { createMediaStorage, type MediaStorage } from './media-storage';

const KEY_ID = 'GKunit0000000000000000000';
const SECRET = 'unit-secret-key';
/** Lo que un servidor puede repetir en su respuesta de error. */
const LEAK = 'no-such-thing-in-the-log';

let server: Server;
let requests: IncomingMessage[];
let reply: { status: number; body: string } | 'hang';
let storage: MediaStorage;
let log: ReturnType<typeof captureLogger>;

beforeEach(async () => {
  requests = [];
  reply = { status: 200, body: '' };
  server = createServer((request, response) => {
    requests.push(request);
    request.resume();
    request.on('end', () => {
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
    { timeoutMs: 500 },
  );
});

afterEach(async () => {
  storage.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const unavailable = { statusCode: 503, code: 'SERVICE_UNAVAILABLE' };

describe('media storage', () => {
  it('uploads an immutable WebP with a path-style request', async () => {
    await storage.put('businesses/b1/catalog/abc/256.webp', Buffer.from('x'));

    expect(requests).toHaveLength(1);
    expect(requests[0]!.method).toBe('PUT');
    expect(requests[0]!.url).toMatch(
      /^\/erp-media\/businesses\/b1\/catalog\/abc\/256\.webp(\?|$)/,
    );
    expect(requests[0]!.headers).toMatchObject({
      'content-type': 'image/webp',
      'cache-control': 'public, max-age=31536000, immutable',
    });
  });

  it('deletes an object', async () => {
    reply = { status: 204, body: '' };

    await storage.delete('businesses/b1/catalog/abc/256.webp');

    expect(requests[0]!.method).toBe('DELETE');
    expect(requests[0]!.url).toContain('/erp-media/businesses/b1/');
  });

  it.each(['put', 'delete'] as const)(
    'turns a refused %s into a 503 and logs only class, code and status',
    async (operation) => {
      reply = {
        status: 403,
        body: `<Error><Code>AccessDenied</Code><Message>${LEAK} ${KEY_ID}</Message></Error>`,
      };

      const error = await storage[operation](
        'businesses/b1/secret-path.webp',
        Buffer.from('x'),
      ).catch((reason: unknown) => reason as Error);

      expect(error).toMatchObject(unavailable);
      expect((error as Error).cause).toBeUndefined();
      expect((error as Error).message).not.toContain(LEAK);
      expect(log.entries()).toEqual([
        expect.objectContaining({
          level: 'error',
          operation,
          errorName: 'AccessDenied',
          errorCode: 'AccessDenied',
          httpStatus: 403,
        }),
      ]);
      for (const secret of [LEAK, KEY_ID, SECRET, 'secret-path']) {
        expect(log.output()).not.toContain(secret);
      }
    },
  );

  it('gives up with a 503 when the server never answers', async () => {
    reply = 'hang';
    const started = Date.now();

    await expect(storage.put('a.webp', Buffer.from('x'))).rejects.toMatchObject(
      unavailable,
    );

    expect(Date.now() - started).toBeLessThan(3_000);
    expect(log.output()).not.toContain(SECRET);
  });
});
