import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from '../infra/logger/logger';
import { ApiError, apiError } from './api-error';

/** Rutas que no existen. */
export const notFoundHandler: RequestHandler = (_request, _response, next) => {
  next(apiError(404, 'NOT_FOUND', 'No encontramos lo que buscas.'));
};

/**
 * Traduce los errores esperables. Los del lector del cuerpo y del enrutador traen
 * un estado 4xx; su mensaje original se descarta porque puede repetir lo enviado.
 *
 * @returns `null` si el error es inesperado.
 */
function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  const { type, status } = (error ?? {}) as {
    type?: unknown;
    status?: unknown;
  };
  if (type === 'entity.parse.failed') {
    return apiError(400, 'INVALID_JSON', 'El cuerpo no es un JSON válido.');
  }
  if (type === 'entity.too.large') {
    return apiError(
      413,
      'PAYLOAD_TOO_LARGE',
      'La solicitud es demasiado grande.',
    );
  }
  if (type === 'charset.unsupported' || type === 'encoding.unsupported') {
    return apiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'El cuerpo debe ser JSON en UTF-8.',
    );
  }
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return apiError(status, 'INVALID_REQUEST', 'La solicitud no es válida.');
  }
  return null;
}

/**
 * Responde todos los errores como `{ statusCode, code, message, details? }`. Los
 * inesperados se registran y salen como un 500 sin detalles.
 */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, request, response, next) => {
    const expected = toApiError(error);
    if (!expected) {
      // La ruta va sin la cadena de consulta, que puede traer datos personales.
      logger.error(
        {
          err: error,
          requestId: response.locals.requestId as string | undefined,
          method: request.method,
          path: request.path,
        },
        'Unhandled request error',
      );
    }
    if (response.headersSent) {
      // Solo queda cortar la respuesta: lo hace el manejador de Express.
      next(error);
      return;
    }
    const reply =
      expected ??
      apiError(
        500,
        'INTERNAL_ERROR',
        'Ocurrió un error inesperado. Intenta de nuevo.',
      );
    response.status(reply.statusCode).json(reply.toBody());
  };
}
