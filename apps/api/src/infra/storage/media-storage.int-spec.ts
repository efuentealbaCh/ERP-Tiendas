/** Las fotos contra un Garage real: subir, leer como el navegador y borrar. */
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { get } from 'node:http';
import sharp from 'sharp';
import { captureLogger } from '../../../test/support/capture-logger';
import { startGarage, type TestGarage } from '../../../test/support/containers';
import { encodePhoto } from './encode-photo';
import {
  createMediaStorage,
  type MediaStorage,
  type MediaStorageEnv,
} from './media-storage';

let garage: TestGarage;
let env: MediaStorageEnv;
let storage: MediaStorage;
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
});

afterAll(async () => {
  storage?.close();
  await garage?.container.stop();
});

/** Lectura anónima por el endpoint web. `fetch` no deja fijar `Host`. */
function readFromWeb(bucket: string, key: string) {
  return new Promise<{ status: number; type?: string; body: Buffer }>(
    (resolve, reject) => {
      get(
        `${garage.webUrl}/${key}`,
        { headers: { host: `${bucket}.web.garage.localhost` } },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () =>
            resolve({
              status: response.statusCode!,
              type: response.headers['content-type'],
              body: Buffer.concat(chunks),
            }),
          );
        },
      ).on('error', reject);
    },
  );
}

describe('media storage with Garage', () => {
  it('uploads a photo, serves it on the web endpoint and deletes it', async () => {
    const photo = await sharp({
      create: { width: 600, height: 400, channels: 3, background: '#2d5a4b' },
    })
      .jpeg()
      .toBuffer();
    const { thumb, full } = await encodePhoto(photo);

    for (const [key, webp] of [
      ['businesses/b1/catalog/k1/256.webp', thumb],
      ['businesses/b1/catalog/k1/1024.webp', full],
    ] as const) {
      await storage.put(key, webp);

      const served = await readFromWeb(garage.mediaBucket, key);
      expect(served.status).toBe(200);
      expect(served.type).toBe('image/webp');
      expect(served.body.equals(webp)).toBe(true);

      await storage.delete(key);
      expect((await readFromWeb(garage.mediaBucket, key)).status).toBe(404);
      // Borrar lo que ya no está no es un error: los borrados se reintentan.
      await expect(storage.delete(key)).resolves.toBeUndefined();
    }
  });

  it.each([
    ['write', () => ({ command: 'put' as const })],
    ['read', () => ({ command: 'get' as const })],
    ['list', () => ({ command: 'list' as const })],
  ])('denies the api key to %s in the private bucket', async (_case, of) => {
    const client = new S3Client({
      endpoint: garage.s3Url,
      region: 'garage',
      forcePathStyle: true,
      credentials: {
        accessKeyId: garage.mediaKey.id,
        secretAccessKey: garage.mediaKey.secret,
      },
    });
    const Bucket = garage.privateBucket;
    const { command } = of();
    try {
      const request =
        command === 'put'
          ? client.send(
              new PutObjectCommand({ Bucket, Key: 'a.webp', Body: 'x' }),
            )
          : command === 'get'
            ? client.send(new GetObjectCommand({ Bucket, Key: 'a.webp' }))
            : client.send(new ListObjectsV2Command({ Bucket }));

      await expect(request).rejects.toMatchObject({
        name: 'AccessDenied',
        $metadata: { httpStatusCode: 403 },
      });
    } finally {
      client.destroy();
    }
  });

  it('answers 503 and logs no key or path when Garage refuses', async () => {
    const refused = createMediaStorage(
      { ...env, S3_MEDIA_BUCKET: garage.privateBucket },
      log.logger,
    );
    try {
      await expect(
        refused.put('businesses/b1/private-path.webp', Buffer.from('x')),
      ).rejects.toMatchObject({ statusCode: 503 });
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
