/**
 * Cliente de Better Auth sobre el mismo origen (`/api/auth`). Las cookies de
 * sesión son `HttpOnly` y nunca quedan expuestas al código del navegador.
 */
import { createAuthClient } from 'better-auth/react';
import { ApiError, type ClientErrorCode } from './api';

export const authClient = createAuthClient({
  basePath: '/api/auth',
  fetchOptions: {
    credentials: 'same-origin',
  },
});

export interface BetterAuthClientError {
  readonly status?: number;
  readonly code?: string;
  readonly message?: string;
}

const KNOWN_ERRORS: Readonly<
  Record<
    string,
    {
      readonly status: number;
      readonly code: ClientErrorCode;
      readonly message: string;
    }
  >
> = {
  INVALID_EMAIL_OR_PASSWORD: {
    status: 401,
    code: 'INVALID_CREDENTIALS',
    message: 'El correo o la clave no son correctos.',
  },
  INVALID_PASSWORD: {
    status: 400,
    code: 'CURRENT_PASSWORD_INVALID',
    message: 'La clave actual no es correcta.',
  },
  PASSWORD_TOO_SHORT: {
    status: 400,
    code: 'WEAK_PASSWORD',
    message: 'La clave es demasiado corta.',
  },
  PASSWORD_TOO_LONG: {
    status: 400,
    code: 'WEAK_PASSWORD',
    message: 'La clave es demasiado larga.',
  },
  USER_NOT_FOUND: {
    status: 401,
    code: 'INVALID_CREDENTIALS',
    message: 'El correo o la clave no son correctos.',
  },
  SESSION_EXPIRED: {
    status: 401,
    code: 'UNAUTHENTICATED',
    message: 'Tu sesión terminó. Vuelve a ingresar.',
  },
  TOO_MANY_REQUESTS: {
    status: 429,
    code: 'TOO_MANY_REQUESTS',
    message:
      'Hiciste demasiados intentos. Espera un momento y vuelve a intentar.',
  },
};

/**
 * Traduce un error de Better Auth o de los guards de `/api/auth` al `ApiError`
 * en español que consumen los formularios.
 */
export function toBetterAuthApiError(
  error: BetterAuthClientError | null | undefined,
): ApiError {
  if (!error) {
    return new ApiError(
      0,
      'NETWORK_ERROR',
      'No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.',
    );
  }
  const status = typeof error.status === 'number' ? error.status : 0;
  if (status === 0 && !error.code) {
    return new ApiError(
      0,
      'NETWORK_ERROR',
      'No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.',
    );
  }
  const mapped = error.code ? KNOWN_ERRORS[error.code] : undefined;
  if (mapped) {
    return new ApiError(status || mapped.status, mapped.code, mapped.message);
  }
  // Los guards del ERP (`WEAK_PASSWORD`, `ACCOUNT_REQUIRED`, `ORIGIN_NOT_ALLOWED`, etc.)
  // ya devuelven código estable y mensaje en español.
  if (error.code && error.message && status >= 400 && status < 500) {
    return new ApiError(status, error.code as ClientErrorCode, error.message);
  }
  if (status === 502 || status === 503 || status === 504) {
    return new ApiError(
      status,
      'SERVICE_UNAVAILABLE',
      'El servicio no está disponible. Inténtalo en unos minutos.',
    );
  }
  if (status === 429) {
    return new ApiError(
      429,
      'TOO_MANY_REQUESTS',
      'Hiciste demasiados intentos. Espera un momento y vuelve a intentar.',
    );
  }
  if (status === 401) {
    return new ApiError(
      401,
      'UNAUTHENTICATED',
      'Tu sesión terminó. Vuelve a ingresar.',
    );
  }
  return new ApiError(
    status || 500,
    'INTERNAL_ERROR',
    'Algo salió mal. Inténtalo de nuevo.',
  );
}
