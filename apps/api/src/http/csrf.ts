/**
 * Protección contra CSRF (diseño de la fase 1, sección 6.4), además de las
 * cookies `SameSite`. Solo se aplica a los métodos que cambian algo, también en
 * rutas públicas: así otro sitio no puede forzar un ingreso.
 */
import type { Request } from 'express';
import { apiError } from './api-error';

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
  const type = request.headers['content-type'];
  const hasBody =
    request.headers['transfer-encoding'] !== undefined ||
    Number(request.headers['content-length'] ?? 0) > 0;
  if (type === undefined && !hasBody) return;

  const mediaType = type?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw apiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'El contenido debe enviarse como JSON.',
    );
  }
}
