import type { ApiErrorBody } from '@app/types';

/** Error que se responde tal cual al cliente: nada en él puede ser sensible. */
export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly statusCode: number,
    /** Código estable en inglés: el cliente decide a partir de él. */
    readonly code: string,
    /** Mensaje en español que se muestra a la persona. */
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  toBody(): ApiErrorBody {
    return {
      statusCode: this.statusCode,
      code: this.code,
      message: this.message,
      ...(this.details === undefined ? {} : { details: this.details }),
    };
  }
}

/** Crea el error de una respuesta de la api. */
export function apiError(
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): ApiError {
  return new ApiError(statusCode, code, message, details);
}
