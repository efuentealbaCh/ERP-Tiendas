/**
 * Protección contra CSRF (diseño de la fase 1, sección 6.4), además de las
 * cookies `SameSite`. Solo se aplica a los métodos que cambian algo, también en
 * rutas públicas: así otro sitio no puede forzar un ingreso.
 */
import { PHOTO_CONTENT_TYPES, PHOTO_MAX_BYTES } from '@app/types';
import type { Request } from 'express';
import { apiError } from './api-error';

/** El tipo de contenido sin sus parámetros, en minúsculas. */
function mediaTypeOf(request: Request): string | undefined {
  return request.headers['content-type']
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();
}

/**
 * `Origin` debe ser exactamente el origen de la app. Sin esa cabecera solo se
 * acepta lo que el navegador marca como del mismo origen.
 *
 * @throws {ApiError} 403 `ORIGIN_NOT_ALLOWED`.
 */
export function assertSameOrigin(request: Request, appOrigin: string): void {
  const origin = request.headers.origin;
  const allowed =
    origin === undefined
      ? request.headers['sec-fetch-site'] === 'same-origin'
      : origin === appOrigin;
  if (!allowed) {
    throw apiError(
      403,
      'ORIGIN_NOT_ALLOWED',
      'No se permite esta solicitud desde otro sitio.',
    );
  }
}

/**
 * Los cuerpos solo pueden ser JSON: un formulario de otro sitio no puede
 * enviarlo sin un preflight. Una solicitud sin cuerpo ni tipo es válida.
 *
 * @throws {ApiError} 415 `UNSUPPORTED_MEDIA_TYPE`.
 */
export function assertJsonContent(request: Request): void {
  const hasBody =
    request.headers['transfer-encoding'] !== undefined ||
    Number(request.headers['content-length'] ?? 0) > 0;
  if (request.headers['content-type'] === undefined && !hasBody) return;

  if (mediaTypeOf(request) !== 'application/json') {
    throw apiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'El contenido debe enviarse como JSON.',
    );
  }
}

/**
 * Lo que debe cumplir una ruta de imagen (R4), solo con las cabeceras: el lector
 * del cuerpo de Express lo drena entero antes de responder un 413 o un 415, así
 * que nada de esto se le puede dejar a él. Los tipos `image/*` tampoco salen de
 * otro sitio sin un preflight.
 *
 * @throws {ApiError} 415 `UNSUPPORTED_MEDIA_TYPE`, 400 `INVALID_REQUEST` sin
 * `Content-Length` o 413 `PAYLOAD_TOO_LARGE`.
 */
export function assertImageContent(request: Request): void {
  const mediaType = mediaTypeOf(request);
  const encoding = request.headers['content-encoding']?.toLowerCase();
  if (
    !(PHOTO_CONTENT_TYPES as readonly (string | undefined)[]).includes(
      mediaType,
    ) ||
    (encoding !== undefined && encoding !== 'identity')
  ) {
    throw apiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'La imagen debe ser JPG, PNG o WebP.',
    );
  }
  const length = request.headers['content-length'];
  if (length === undefined || request.headers['transfer-encoding']) {
    throw apiError(400, 'INVALID_REQUEST', 'La solicitud no es válida.');
  }
  if (Number(length) > PHOTO_MAX_BYTES) {
    throw apiError(
      413,
      'PAYLOAD_TOO_LARGE',
      'La imagen pesa más de 8 MB. Elige una más liviana.',
    );
  }
}
