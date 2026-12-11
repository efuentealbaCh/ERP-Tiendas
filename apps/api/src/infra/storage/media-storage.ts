/**
 * El bucket público de Garage: las imágenes que cualquiera puede ver. La llave
 * de la api no alcanza ningún otro bucket. Diseño: docs/design/phase-2.md, 10.1.
 */
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { ApiEnv } from '../../config/env.validation';
import { apiError } from '../../http/api-error';
import type { Logger } from '../logger/logger';

export type MediaStorageEnv = Pick<
  ApiEnv,
  | 'S3_ENDPOINT'
  | 'S3_REGION'
  | 'S3_MEDIA_BUCKET'
  | 'S3_MEDIA_ACCESS_KEY_ID'
  | 'S3_MEDIA_SECRET_ACCESS_KEY'
>;

export interface MediaStorage {
  /**
   * Guarda una imagen WebP. Cada subida usa una clave nueva, así que el objeto
   * se publica como inmutable.
   *
   * @throws {ApiError} 503 `SERVICE_UNAVAILABLE` si Garage no responde o la rechaza.
   */
  put(key: string, webp: Buffer): Promise<void>;
  /**
   * Borra un objeto. Que no exista no es un error.
   *
   * @throws {ApiError} 503 `SERVICE_UNAVAILABLE`.
   */
  delete(key: string): Promise<void>;
  /** Cierra las conexiones abiertas. */
  close(): void;
}

/** Plazo de cada llamada, con sus reintentos incluidos. */
const TIMEOUT_MS = 10_000;

/**
 * Registra solo la clase del error, su código y el estado HTTP: el mensaje y la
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

export function createMediaStorage(
  env: MediaStorageEnv,
  logger: Logger,
  { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
): MediaStorage {
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    // Garage no resuelve `<bucket>.<host>` en su API S3.
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.S3_MEDIA_ACCESS_KEY_ID,
      secretAccessKey: env.S3_MEDIA_SECRET_ACCESS_KEY,
    },
  });
  const Bucket = env.S3_MEDIA_BUCKET;

  const run = async (
    operation: 'put' | 'delete',
    call: (options: { abortSignal: AbortSignal }) => Promise<unknown>,
  ) => {
    try {
      await call({ abortSignal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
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

  return {
    put: (key, webp) =>
      run('put', (options) =>
        client.send(
          new PutObjectCommand({
            Bucket,
            Key: key,
            Body: webp,
            ContentType: 'image/webp',
            CacheControl: 'public, max-age=31536000, immutable',
          }),
          options,
        ),
      ),
    delete: (key) =>
      run('delete', (options) =>
        client.send(new DeleteObjectCommand({ Bucket, Key: key }), options),
      ),
    close: () => client.destroy(),
  };
}
