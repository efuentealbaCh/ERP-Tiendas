/**
 * Único acceso a la api (mismo origen, `/api/...`). La sesión va en cookies que
 * este código no ve. Ante un 401 `UNAUTHENTICATED` renueva la sesión, de a una
 * a la vez entre todas las pestañas (diseño de la fase 1, sección 6.2).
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
  /** Se envía como JSON. */
  body?: unknown;
  /** Los valores vacíos o ausentes no se envían. */
  query?: Record<string, string | number | undefined>;
  /**
   * Para solicitudes que rotan el token de renovación (cambio de clave): corren
   * enteras bajo el mismo candado que la renovación.
   */
  sessionLock?: boolean;
}

/** Ejecuta `work` sin que otra renovación corra al mismo tiempo. */
export type SessionLock = <T>(work: () => Promise<T>) => Promise<T>;

const LOCK_NAME = 'erp-refresh';
/** Una solicitud colgada no puede retener el candado de todas las pestañas. */
const TIMEOUT_MS = 20_000;

/** Rutas de acceso sin sesión: un 401 suyo no se arregla renovando. */
const NEVER_REFRESH = [
  '/auth/login',
  '/auth/logout',
  '/auth/refresh',
  '/auth/invitations/',
  '/auth/password-reset/',
];

/**
 * Candado `erp-refresh` con la Web Locks API, que coordina las pestañas del mismo
 * origen. Donde no existe (contexto no seguro), al menos ordena esta pestaña.
 */
export function createSessionLock(
  locks: LockManager | undefined = globalThis.navigator?.locks,
): SessionLock {
  if (locks) {
    return <T>(work: () => Promise<T>) =>
      locks.request(LOCK_NAME, work) as Promise<T>;
  }
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>) => {
    const result = queue.then(work);
    // El fallo lo recibe quien llamó; la cola solo necesita saber que terminó.
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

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

function buildUrl(path: string, query: RequestOptions['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const search = params.toString();
  return `/api${path}${search ? `?${search}` : ''}`;
}

const isUnauthenticated = (error: unknown) =>
  error instanceof ApiError && error.code === 'UNAUTHENTICATED';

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
  lock?: SessionLock;
}

export function createApiClient(dependencies: ApiClientDependencies = {}) {
  const doFetch: Fetch =
    dependencies.fetch ?? ((input, init) => globalThis.fetch(input, init));
  let lock = dependencies.lock;
  const withLock: SessionLock = (work) => {
    lock ??= createSessionLock();
    return lock(work);
  };
  const sessionLost = emitter();
  const cashierRequired = emitter();

  async function send<T>(path: string, options: RequestOptions): Promise<T> {
    const hasBody = options.body !== undefined;
    let response: Response;
    let text: string;
    try {
      response = await doFetch(buildUrl(path, options.query), {
        method: options.method ?? 'GET',
        credentials: 'same-origin',
        headers: hasBody ? { 'Content-Type': 'application/json' } : {},
        body: hasBody ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch {
      // No hubo respuesta completa: red caída, plazo vencido o corte.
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
    throw new ApiError(
      response.status,
      body.code as ClientErrorCode,
      body.message,
      body.details,
    );
  }

  /** Con el candado tomado: otra pestaña no puede estar renovando. */
  async function sendRenewing<T>(
    path: string,
    options: RequestOptions,
  ): Promise<T> {
    // Se reintenta primero: quien tenía el candado pudo haber renovado.
    try {
      return await send<T>(path, options);
    } catch (error) {
      if (!isUnauthenticated(error)) throw error;
    }
    try {
      // Solo un 401 de la renovación significa que la sesión terminó: con un
      // 429, un 5xx o sin red el error sube y la persona sigue dentro.
      await send('/auth/refresh', { method: 'POST' });
      return await send<T>(path, options);
    } catch (error) {
      if (isUnauthenticated(error)) sessionLost.emit();
      throw error;
    }
  }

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
      const refreshable = !NEVER_REFRESH.some((prefix) =>
        path.startsWith(prefix),
      );
      if (options.sessionLock) {
        return withLock(() => sendRenewing<T>(path, options));
      }
      try {
        return await send<T>(path, options);
      } catch (error) {
        if (!refreshable || !isUnauthenticated(error)) throw error;
        return withLock(() => sendRenewing<T>(path, options));
      }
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
