import type { ApiErrorBody } from '@app/types';
import { Data } from 'effect';

/** Error que se responde tal cual al cliente: nada en él puede ser sensible. */
export class ApiError extends Data.TaggedError('ApiError')<{
  readonly statusCode: number;
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
}> {
  override readonly name = 'ApiError';

  constructor(
    statusCode: number,
    /** Código estable en inglés: el cliente decide a partir de él. */
    code: string,
    /** Mensaje en español que se muestra a la persona. */
    message: string,
    details?: unknown,
  ) {
    super({ statusCode, code, message, details });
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
