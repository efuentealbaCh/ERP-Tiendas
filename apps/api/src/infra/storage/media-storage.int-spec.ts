/** Las fotos contra un Garage real: subir, leer como el navegador y borrar. */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Effect } from 'effect';
import { get } from 'node:http';
import sharp from 'sharp';
import { captureLogger } from '../../../test/support/capture-logger';
import { startGarage, type TestGarage } from '../../../test/support/containers';
import {
  createMediaStorage,
  newMediaKey,
  type MediaStorageEnv,
} from './media-storage';

let garage: TestGarage;
let env: MediaStorageEnv;
let storage: ReturnType<typeof createMediaStorage>;
const log = captureLogger();

beforeAll(async () => {
  garage = await startGarage();
  env = {
    S3_ENDPOINT: garage.s3Url,
    S3_REGION: 'garage',
    S3_MEDIA_BUCKET: garage.mediaBucket,
    S3_MEDIA_ACCESS_KEY_ID: garage.mediaKey.id,
    S3_MEDIA_SECRET_ACCESS_KEY: garage.mediaKey.secret,
  };
  storage = createMediaStorage(env, log.logger);
}, 120_000);

afterAll(async () => {
  storage?.close();
  await garage?.container.stop();
});

/** Lectura anónima por el endpoint web; el `Host` elige el bucket. */
function readFromWeb(key: string) {
  return new Promise<{
    status: number;
    type: string | undefined;
    cacheControl: string | undefined;
    body: Buffer;
  }>((resolve, reject) => {
    get(
      `${garage.webUrl}/${key}`,
      { headers: { host: `${garage.mediaBucket}.web.garage.localhost` } },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode!,
            type: response.headers['content-type'],
            cacheControl: response.headers['cache-control'],
            body: Buffer.concat(chunks),
          }),
        );
      },
    ).on('error', reject);
  });
}

describe('media storage with Garage', () => {
  it('uploads a photo, serves it on the web endpoint and deletes it', async () => {
    const photo = await sharp({
      create: { width: 600, height: 400, channels: 3, background: '#2d5a4b' },
    })
      .jpeg()
      .toBuffer();
    const variants = await Effect.runPromise(storage.encodePhoto(photo));
    const key = newMediaKey('businesses/b1/catalog');
    const objects = [
      [`${key}/256.webp`, variants.thumb],
      [`${key}/1024.webp`, variants.full],
    ] as const;

    await Effect.runPromise(storage.putPhoto(key, variants));

    for (const [object, webp] of objects) {
      const served = await readFromWeb(object);
      expect(served.status).toBe(200);
      expect(served.type).toBe('image/webp');
      expect(served.cacheControl).toBe('public, max-age=31536000, immutable');
      expect(served.body.equals(webp)).toBe(true);
    }

    await Effect.runPromise(storage.deletePhoto(key));

    for (const [object] of objects) {
      expect((await readFromWeb(object)).status).toBe(404);
    }
    // Borrar lo que ya no está no es un error: un borrado puede repetirse.
    await Effect.runPromise(storage.deletePhoto(key));
  });

  it.each([
    [
      'write',
      (client: S3Client, Bucket: string) =>
        client.send(
          new PutObjectCommand({
            Bucket,
            Key: 'a.webp',
            Body: Buffer.from('x'),
          }),
        ),
    ],
    [
      'read',
      (client: S3Client, Bucket: string) =>
        client.send(new GetObjectCommand({ Bucket, Key: 'a.webp' })),
    ],
    [
      'list',
      (client: S3Client, Bucket: string) =>
        client.send(new ListObjectsV2Command({ Bucket })),
    ],
  ])('denies the api key to %s in the private bucket', async (_case, send) => {
    const client = new S3Client({
      endpoint: garage.s3Url,
      region: 'garage',
      forcePathStyle: true,
      credentials: {
        accessKeyId: garage.mediaKey.id,
        secretAccessKey: garage.mediaKey.secret,
      },
    });
    try {
      const error = await send(client, garage.privateBucket).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(error).toMatchObject({
        name: 'AccessDenied',
        $metadata: { httpStatusCode: 403 },
      });
    } finally {
      client.destroy();
    }
  });

  it('fails with a 503 and logs no key or path when Garage refuses', async () => {
    const refused = createMediaStorage(
      { ...env, S3_MEDIA_BUCKET: garage.privateBucket },
      log.logger,
    );
    try {
      const error = await Effect.runPromise(
        Effect.flip(
          refused.putPhoto('businesses/b1/catalog/private-path', {
            thumb: Buffer.from('x'),
            full: Buffer.from('x'),
          }),
        ),
      );
      expect(error.statusCode).toBe(503);
    } finally {
      refused.close();
    }

    expect(log.entries().at(-1)).toMatchObject({
      errorName: 'AccessDenied',
      httpStatus: 403,
    });
    for (const text of [
      'private-path',
      garage.mediaKey.id,
      garage.mediaKey.secret,
    ]) {
      expect(log.output()).not.toContain(text);
    }
  });
});
