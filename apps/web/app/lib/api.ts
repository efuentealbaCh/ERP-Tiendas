/**
 * Único acceso a la api del dominio (mismo origen, `/api/...`). Las cookies de
 * sesión las administra Better Auth (`HttpOnly`, renovación deslizante en el
 * servidor); ante un 401 `UNAUTHENTICATED` en una ruta protegida se avisa a
 * `AuthProvider`.
 */
import type { ApiErrorBody, ApiErrorCode } from '@app/types';

/** `NETWORK_ERROR` solo existe en el navegador: no hubo respuesta. */
export type ClientErrorCode = ApiErrorCode | 'NETWORK_ERROR';

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    /** 0 si no hubo respuesta. */
    readonly status: number,
    /** Código estable: la interfaz decide por él. */
    readonly code: ClientErrorCode,
    /** Mensaje en español para mostrar. */
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Se envía como JSON; un `Blob` (una foto) se envía tal cual, con su tipo. */
  body?: unknown;
  /** Los valores vacíos o ausentes no se envían. */
  query?: Record<string, string | number | undefined>;
  /** Plazo de la solicitud. Por defecto, 20 s. */
  timeoutMs?: number;
}

const TIMEOUT_MS = 20_000;

/** Rutas públicas de acceso: un 401 allí no significa que expiró una sesión activa. */
const PUBLIC_AUTH_PREFIXES = [
  '/auth/sign-in/',
  '/auth/sign-out',
  '/auth/invitations/',
  '/auth/password-reset/',
];

const FALLBACK = {
  network: 'No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.',
  unavailable: 'El servicio no está disponible. Inténtalo en unos minutos.',
  internal: 'Algo salió mal. Inténtalo de nuevo.',
};

function isErrorBody(body: unknown): body is ApiErrorBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as ApiErrorBody).code === 'string' &&
    typeof (body as ApiErrorBody).message === 'string'
  );
}

/** El error de una respuesta que no es de la api (un proxy, por ejemplo). */
function unknownError(status: number): ApiError {
  return status === 502 || status === 503 || status === 504
    ? new ApiError(status, 'SERVICE_UNAVAILABLE', FALLBACK.unavailable)
    : new ApiError(status, 'INTERNAL_ERROR', FALLBACK.internal);
}

/** El cuerpo de la solicitud y el tipo con el que se declara. */
function encodeBody(body: unknown): Pick<RequestInit, 'body' | 'headers'> {
  if (body === undefined) return { headers: {} };
  if (body instanceof Blob) {
    return { headers: { 'Content-Type': body.type }, body };
  }
  return {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function buildUrl(path: string, query: RequestOptions['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const search = params.toString();
  return `/api${path}${search ? `?${search}` : ''}`;
}

type Listener = () => void;

function emitter() {
  const listeners = new Set<Listener>();
  return {
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit() {
      for (const listener of listeners) listener();
    },
  };
}

export type Fetch = (
  ...args: Parameters<typeof fetch>
) => ReturnType<typeof fetch>;

export interface ApiClientDependencies {
  fetch?: Fetch;
}

export function createApiClient(dependencies: ApiClientDependencies = {}) {
  const doFetch: Fetch =
    dependencies.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const sessionLost = emitter();
  const cashierRequired = emitter();

  return {
    /**
     * @param path Ruta bajo `/api`, por ejemplo `/auth/me`.
     * @returns El cuerpo de la respuesta; `undefined` si no trae (202, 204).
     * @throws {ApiError}
     */
    async request<T = void>(
      path: string,
      options: RequestOptions = {},
    ): Promise<T> {
      let response: Response;
      let text: string;
      try {
        response = await doFetch(buildUrl(path, options.query), {
          method: options.method ?? 'GET',
          credentials: 'same-origin',
          ...encodeBody(options.body),
          signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
        });
        text = await response.text();
      } catch {
        throw new ApiError(0, 'NETWORK_ERROR', FALLBACK.network);
      }

      let body: unknown;
      let parsed = true;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        parsed = false;
      }
      if (response.ok) {
        if (!parsed) throw unknownError(response.status);
        return body as T;
      }
      if (!isErrorBody(body)) throw unknownError(response.status);
      if (body.code === 'CASHIER_SWITCH_REQUIRED') cashierRequired.emit();
      const isPublicAuth = PUBLIC_AUTH_PREFIXES.some((prefix) =>
        path.startsWith(prefix),
      );
      if (!isPublicAuth && body.code === 'UNAUTHENTICATED') {
        sessionLost.emit();
      }
      throw new ApiError(
        response.status,
        body.code as ClientErrorCode,
        body.message,
        body.details,
      );
    },
    /** La sesión ya no sirve. @returns Para dejar de escuchar. */
    onSessionLost: (listener: Listener) => sessionLost.subscribe(listener),
    /** El cajero activo dejó de ser válido. */
    onCashierSwitchRequired: (listener: Listener) =>
      cashierRequired.subscribe(listener),
  };
}

/** El cliente de la aplicación. */
export const api = createApiClient();
