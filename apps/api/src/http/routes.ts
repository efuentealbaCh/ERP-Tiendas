/**
 * Registro de rutas con sus controles de acceso (diseño de la fase 1, sección
 * 8). En cada solicitud, en este orden: límite por IP, origen y tipo de
 * contenido, sesión, requisitos de la ruta, límite por persona, lectura del
 * cuerpo, límite por correo y, al final, el controlador.
 */
import type { ModuleKey } from '@app/types';
import type { Action } from '@app/utils';
import express, {
  type Request,
  type RequestHandler,
  type Response,
  type Router,
} from 'express';
import { apiError } from './api-error';
import { assertJsonContent, assertSameOrigin } from './csrf';
import { normalizeEmail } from './email';
import {
  LIMITS,
  type LimitName,
  type LimitSubject,
  type RateLimiter,
} from './rate-limit';

/** Requisitos de una ruta de negocio. Se implementan en T1.8 y T1.11. */
export interface BusinessRequirement {
  /** Sin acción: cualquier miembro activo. */
  readonly action?: Action;
  /** La ruta tiene `:storeId`. */
  readonly store?: true;
  readonly module?: ModuleKey;
  /** Además exige la cuenta, no un cajero activo. */
  readonly account?: true;
}

/**
 * Qué exige una ruta. Se declara siempre, y solo una de estas formas:
 *
 * - `public`: sin sesión.
 * - `session: 'any'`: con sesión, también con un cajero activo.
 * - `session: 'account'`: acciones de la cuenta; no con un cajero activo.
 * - `platform`: solo el operador de la plataforma.
 * - `business`: de un negocio. Todavía no se admite (T1.8).
 */
export type RoutePolicy = { readonly limit?: LimitName } & (
  | { readonly public: true }
  | { readonly session: 'any' | 'account' }
  | { readonly platform: true }
  | { readonly business: BusinessRequirement }
);

/** La persona detrás de una sesión vigente, leída de la base en cada solicitud. */
export interface SessionIdentity {
  readonly sessionId: string;
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly isPlatformAdmin: boolean;
  /** Hay un cajero activo en el dispositivo (T1.10). */
  readonly hasActingCashier: boolean;
}

export interface RequestContext {
  readonly requestId: string;
  /** `null` solo en las rutas públicas, que no la comprueban. */
  readonly session: SessionIdentity | null;
}

export interface Route {
  readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Relativa a `/api`. */
  readonly path: `/${string}`;
  readonly policy: RoutePolicy;
  /** Express 5 envía al manejador de errores lo que lance o rechace. */
  readonly handler: (
    request: Request,
    response: Response,
    context: RequestContext,
  ) => void | Promise<void>;
}

/** Lo que necesitan los controles. */
export interface AccessControl {
  /** Origen de `APP_URL`. */
  readonly appOrigin: string;
  readonly limiter: Pick<RateLimiter, 'check'>;
  /** @returns `null` si la solicitud no trae una sesión vigente. */
  authenticate(request: Request): Promise<SessionIdentity | null>;
}

const MAX_BODY = '100kb';

/** Valores admitidos por cada forma de política que ya tiene control de acceso. */
const SUPPORTED: Readonly<Record<string, readonly unknown[]>> = {
  public: [true],
  session: ['any', 'account'],
  platform: [true],
};

/**
 * Falla cerrado: una política que no se entiende por completo no se registra,
 * así que ninguna ruta queda con menos controles de los que declara.
 *
 * @throws Si la ruta no tiene una política admitida.
 */
function assertSupportedPolicy(route: Route): void {
  const name = `${route.method.toUpperCase()} ${route.path}`;
  const policy = (route.policy ?? {}) as unknown as Record<string, unknown>;
  const { limit, ...rest } = policy;
  const [kind, ...others] = Object.keys(rest);
  if (kind === undefined || others.length > 0) {
    throw new Error(`Route ${name} needs exactly one access policy`);
  }
  if (
    !Object.hasOwn(SUPPORTED, kind) ||
    !SUPPORTED[kind]!.includes(rest[kind])
  ) {
    throw new Error(
      `Route ${name} has an access policy that is not supported yet`,
    );
  }
  if (limit !== undefined && !Object.hasOwn(LIMITS, limit as string)) {
    throw new Error(`Route ${name} uses an unknown request limit`);
  }
}

const CHANGES_STATE: ReadonlySet<Route['method']> = new Set([
  'post',
  'put',
  'patch',
  'delete',
]);

/** Todo lo que pasa antes del controlador. */
function guardsFor(route: Route, access: AccessControl): RequestHandler[] {
  const { policy, method, path } = route;
  const limit = policy.limit ?? 'default';
  // Sin contador no se puede frenar a quien prueba claves: las rutas de acceso
  // se cierran; las demás siguen atendiendo.
  const failClosed = path.startsWith('/auth/');
  const changesState = CHANGES_STATE.has(method);

  const throttle = async (
    response: Response,
    by: LimitSubject,
    subject: string,
  ) => {
    const exceeded = await access.limiter.check({
      limit,
      route: `${method.toUpperCase()} ${path}`,
      by,
      subject,
      failClosed,
    });
    if (!exceeded) return;
    response.setHeader('Retry-After', String(exceeded.retryAfterSeconds));
    throw apiError(
      429,
      'TOO_MANY_REQUESTS',
      'Hiciste demasiados intentos. Espera un momento y vuelve a intentar.',
      { retryAfterSeconds: exceeded.retryAfterSeconds },
    );
  };

  const gate: RequestHandler = async (request, response, next) => {
    // Respuestas ligadas a una sesión: no se guardan en ningún caché.
    if (!('public' in policy) || failClosed) {
      response.setHeader('Cache-Control', 'no-store');
    }
    await throttle(response, 'ip', request.ip ?? 'unknown');
    if (changesState) {
      assertSameOrigin(request, access.appOrigin);
      assertJsonContent(request);
    }
    if (!('public' in policy)) {
      const session = await access.authenticate(request);
      if (!session) {
        throw apiError(
          401,
          'UNAUTHENTICATED',
          'Tu sesión terminó. Vuelve a ingresar.',
        );
      }
      // Quien no es operador no sabe que estas rutas existen.
      if (
        'platform' in policy &&
        (!session.isPlatformAdmin || session.hasActingCashier)
      ) {
        throw apiError(404, 'NOT_FOUND', 'No encontramos lo que buscas.');
      }
      if (
        'session' in policy &&
        policy.session === 'account' &&
        session.hasActingCashier
      ) {
        throw apiError(
          403,
          'ACCOUNT_REQUIRED',
          'Esta acción necesita que ingreses con tu cuenta.',
        );
      }
      response.locals.session = session;
      await throttle(response, 'user', session.userId);
    }
    next();
  };

  if (!changesState) return [gate];
  const byEmail: RequestHandler = async (request, response, next) => {
    const email = (request.body as { email?: unknown } | undefined)?.email;
    if (typeof email === 'string') {
      await throttle(response, 'email', normalizeEmail(email));
    }
    next();
  };
  // El cuerpo se lee solo después de los controles anteriores.
  return [gate, express.json({ limit: MAX_BODY }), byEmail];
}

/**
 * Registra las rutas de los controladores con los controles de su política.
 *
 * @throws Si alguna ruta no declara una política admitida.
 */
export function registerRoutes(
  router: Router,
  routes: readonly Route[],
  access: AccessControl,
): void {
  for (const route of routes) {
    assertSupportedPolicy(route);
    router[route.method](
      route.path,
      ...guardsFor(route, access),
      (request: Request, response: Response) =>
        route.handler(request, response, {
          requestId: response.locals.requestId as string,
          session:
            (response.locals.session as SessionIdentity | undefined) ?? null,
        }),
    );
  }
}
