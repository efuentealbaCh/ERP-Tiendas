/**
 * Las imágenes públicas: convertirlas a WebP y guardarlas en el bucket público de
 * Garage, el único que alcanza la llave de la api. Diseño:
 * docs/design/phase-2.md, 10.1 y 10.2.
 */
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { randomBytes } from 'node:crypto';
import { Context, Effect } from 'effect';
import type { ApiEnv } from '../../config/env.validation';
import { ApiError, apiError } from '../../http/api-error';
import type { Logger } from '../logger/logger';
import { withDeadline } from '../with-deadline';
import { createPhotoEncoder, type PhotoVariants } from './encode-photo';

export type { PhotoVariants };

export type MediaStorageEnv = Pick<
  ApiEnv,
  | 'S3_ENDPOINT'
  | 'S3_REGION'
  | 'S3_MEDIA_BUCKET'
  | 'S3_MEDIA_ACCESS_KEY_ID'
  | 'S3_MEDIA_SECRET_ACCESS_KEY'
>;

/**
 * Fotos públicas. Una `key` es el prefijo de una foto (ver `newMediaKey`); sus
 * objetos son `<key>/256.webp` y `<key>/1024.webp`.
 */
export class MediaStorage extends Context.Service<
  MediaStorage,
  {
    /** Falla con 400 `INVALID_IMAGE` y `details.reason` (`InvalidImageDetails`). */
    readonly encodePhoto: (
      input: Buffer,
    ) => Effect.Effect<PhotoVariants, ApiError>;
    /**
     * Guarda las dos variantes bajo una clave nueva: se publican como
     * inmutables. Falla con 503 `SERVICE_UNAVAILABLE`, después de intentar
     * borrar la variante que sí se haya subido.
     */
    readonly putPhoto: (
      key: string,
      variants: PhotoVariants,
    ) => Effect.Effect<void, ApiError>;
    /**
     * Borra las dos variantes; que no existan no es un error. Falla con 503
     * `SERVICE_UNAVAILABLE`.
     */
    readonly deletePhoto: (key: string) => Effect.Effect<void, ApiError>;
  }
>()('@app/api/MediaStorage') {}

/**
 * Clave nueva para una imagen: `<prefix>/<22 caracteres aleatorios>`, sin nada
 * del archivo ni de su dueño. Ejemplo de prefijo: `businesses/<id>/catalog`.
 */
export function newMediaKey(prefix: string): string {
  return `${prefix}/${randomBytes(16).toString('base64url')}`;
}

/** Plazo de cada llamada a Garage, con los reintentos del SDK incluidos. */
const TIMEOUT_MS = 10_000;

const objectsOf = (key: string) =>
  ({ thumb: `${key}/256.webp`, full: `${key}/1024.webp` }) as const;

/**
 * Solo la clase del error, su código y el estado HTTP: el mensaje y la
 * respuesta de Garage pueden repetir claves y rutas.
 */
function describeFailure(error: unknown) {
  const { name, Code, code, $metadata } = (error ?? {}) as {
    name?: string;
    Code?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return {
    errorName: name,
    errorCode: Code ?? code,
    httpStatus: $metadata?.httpStatusCode,
  };
}

/** Un rechazo con `ApiError` queda en el canal de error; otro, como defecto. */
function apiPromise<A>(work: () => Promise<A>): Effect.Effect<A, ApiError> {
  return Effect.tryPromise({ try: work, catch: (error) => error }).pipe(
    Effect.catch((error) =>
      error instanceof ApiError ? Effect.fail(error) : Effect.die(error),
    ),
  );
}

/**
 * Crea el servicio con su cliente S3. No se conecta hasta la primera llamada;
 * quien lo crea debe llamar a `close()` al apagar.
 */
export function createMediaStorage(
  env: MediaStorageEnv,
  logger: Logger,
  { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
): MediaStorage['Service'] & { readonly close: () => void } {
  // Sin opciones de sumas de verificación: Garage v2.4.1 acepta las del SDK.
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    // Garage recibe el bucket en la ruta: `<bucket>.<host>` no resuelve.
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.S3_MEDIA_ACCESS_KEY_ID,
      secretAccessKey: env.S3_MEDIA_SECRET_ACCESS_KEY,
    },
  });
  const Bucket = env.S3_MEDIA_BUCKET;

  const call = async (
    operation: 'put' | 'delete',
    send: (abortSignal: AbortSignal) => Promise<unknown>,
  ): Promise<void> => {
    const controller = new AbortController();
    try {
      await withDeadline(
        send(controller.signal),
        timeoutMs,
        'Object storage request',
      );
    } catch (error) {
      // `withDeadline` solo deja de esperar: esto corta la solicitud.
      controller.abort();
      logger.error(
        { operation, ...describeFailure(error) },
        'Object storage request failed',
      );
      throw apiError(
        503,
        'SERVICE_UNAVAILABLE',
        'No pudimos guardar los cambios de la imagen. Intenta de nuevo en un momento.',
      );
    }
  };

  const put = (Key: string, webp: Buffer) =>
    call('put', (abortSignal) =>
      client.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body: webp,
          ContentType: 'image/webp',
          CacheControl: 'public, max-age=31536000, immutable',
        }),
        { abortSignal },
      ),
    );
  const remove = (Key: string) =>
    call('delete', (abortSignal) =>
      client.send(new DeleteObjectCommand({ Bucket, Key }), { abortSignal }),
    );

  const encode = createPhotoEncoder(logger);

  return {
    encodePhoto: (input) => apiPromise(() => encode(input)),
    putPhoto: (key, variants) =>
      apiPromise(async () => {
        const objects = objectsOf(key);
        // Se espera a ambas: borrar con una subida aún en curso la dejaría viva.
        const results = await Promise.allSettled([
          put(objects.thumb, variants.thumb),
          put(objects.full, variants.full),
        ]);
        const failure = results.find((result) => result.status === 'rejected');
        if (!failure) return;
        if (results.some((result) => result.status === 'fulfilled')) {
          // Mejor esfuerzo: un borrado que falla ya quedó en el log.
          await Promise.allSettled(Object.values(objects).map(remove));
        }
        throw failure.reason;
      }),
    deletePhoto: (key) =>
      apiPromise(async () => {
        const results = await Promise.allSettled(
          Object.values(objectsOf(key)).map(remove),
        );
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) throw failure.reason;
      }),
    close: () => client.destroy(),
  };
}
