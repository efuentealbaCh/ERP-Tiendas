/**
 * Registro de rutas con sus controles de acceso (diseño de la fase 1, sección
 * 8). En cada solicitud, en este orden: origen y tipo de contenido (si cambia
 * algo), límite por IP, sesión, requisitos de la ruta (plataforma, cuenta o
 * negocio), límites por persona y por negocio, lectura del cuerpo, límite por
 * correo y, al final, el controlador.
 */
import {
  MODULE_KEYS,
  PHOTO_CONTENT_TYPES,
  PHOTO_MAX_BYTES,
  type ModuleKey,
  type Role,
} from '@app/types';
import { isAction, type Action } from '@app/utils';
import { Effect } from 'effect';
import express, {
  type Request,
  type RequestHandler,
  type Response,
  type Router,
} from 'express';
import { runDomain, type ServiceError } from '../infra/effect';
import { apiError } from './api-error';
import {
  assertImageContent,
  assertJsonContent,
  assertSameOrigin,
} from './csrf';
import { normalizeEmail } from './email';
import {
  FAIL_CLOSED_LIMITS,
  LIMITS,
  type LimitName,
  type LimitSubject,
  type RateLimiter,
} from './rate-limit';

/** Requisitos de una ruta de negocio (los comprueba `authorizeBusiness`). */
export interface BusinessRequirement {
  /** Sin acción: cualquier miembro activo. */
  readonly action?: Action;
  /** La ruta tiene `:storeId`. */
  readonly store?: true;
  /** Solo la ruta que edita el local: puede escribir aunque esté inactivo. */
  readonly allowInactiveStore?: true;
  /**
   * Solo listar cajeros y cambiar de cajero (decisión D5): quien abrió la sesión
   * o, con un cajero activo (aunque ya no sirva), el local del dispositivo. El
   * local debe estar activo y se permite con el negocio suspendido, porque no
   * cambia datos del negocio.
   */
  readonly cashierSwitch?: true;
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
 * - `business`: de un negocio (ruta bajo `/businesses/:businessId`).
 *
 * El cuerpo es JSON, salvo con `body: 'image'`: los bytes de un JPEG, PNG o WebP
 * de hasta `PHOTO_MAX_BYTES`, que el controlador obtiene con `imageOf`. Solo en
 * rutas de negocio que reciben un cuerpo, así nadie sin acceso lo envía.
 */
export type RoutePolicy = { readonly limit?: LimitName } & (
  | { readonly public: true }
  | { readonly session: 'any' | 'account' }
  | { readonly platform: true }
  | { readonly business: BusinessRequirement; readonly body?: 'image' }
);

/** La persona detrás de una sesión vigente, leída de la base en cada solicitud. */
export interface SessionIdentity {
  readonly sessionId: string;
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly isPlatformAdmin: boolean;
  /** Cajero activo en el dispositivo, o `null`. */
  readonly acting: ActingScope | null;
}

/** A qué quedó limitada la sesión al entrar un cajero con su PIN. */
export interface ActingScope {
  readonly businessId: string;
  readonly storeId: string;
  readonly membershipId: string;
  readonly since: Date;
  /** Se desactivó su membresía: no vuelve a servir sin otro PIN. */
  readonly voided: boolean;
}

/** Lo que una solicitud pide hacer en un negocio. Los ids llegan sin validar. */
export interface BusinessTarget {
  readonly businessId: string;
  /** `null` si la ruta no tiene `:storeId`. */
  readonly storeId: string | null;
  /** El método cambia algo. */
  readonly writes: boolean;
  readonly requirement: BusinessRequirement;
}

/**
 * La identidad efectiva en el negocio, ya autorizada: la de quien ingresó o,
 * con un cajero activo, la de ese cajero.
 */
export interface BusinessContext {
  readonly session: SessionIdentity;
  /** Lo que se autorizó, para volver a comprobarlo al escribir. */
  readonly target: BusinessTarget;
  readonly userId: string;
  readonly actorName: string;
  readonly membershipId: string;
  readonly roles: readonly Role[];
  /** Locales a los que alcanza. Vacío: todos. */
  readonly storeIds: readonly string[];
  /**
   * Los locales de la membresía efectiva: con un cajero activo, los de su
   * membresía, no el del dispositivo. Solo para `canManageCatalog` (D3, D4).
   */
  readonly membershipStoreIds: readonly string[];
  readonly businessId: string;
  readonly storeId: string | null;
  /** Hay un cajero activo: `storeIds` trae solo su local. */
  readonly acting: boolean;
}

export interface RequestContext {
  readonly requestId: string;
  /** `null` solo en las rutas públicas, que no la comprueban. */
  readonly session: SessionIdentity | null;
  /** Solo en las rutas con política `business`. */
  readonly business: BusinessContext | null;
  /** Solo en las rutas con `body: 'image'`. */
  readonly image: Buffer | null;
}

export interface Route {
  readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Relativa a `/api`. */
  readonly path: `/${string}`;
  readonly policy: RoutePolicy;
  /**
   * Si devuelve un Effect se ejecuta aquí. Express 5 envía al manejador de
   * errores lo que lance, rechace o falle.
   */
  readonly handler: (
    request: Request,
    response: Response,
    context: RequestContext,
  ) => void | Promise<void> | Effect.Effect<void, ServiceError>;
}

/**
 * El acceso al negocio de una ruta con política `business`.
 *
 * @throws Si la ruta no la declara: es un error de programación.
 */
export function businessOf({ business }: RequestContext): BusinessContext {
  if (!business) throw new Error('This route has no business policy');
  return business;
}

/**
 * Los bytes recibidos por una ruta de imagen, sin validar: el formato lo decide
 * `MediaStorage.encodePhoto`.
 *
 * @throws Si la ruta no declara `body: 'image'`: es un error de programación.
 */
export function imageOf({ image }: RequestContext): Buffer {
  if (!image) throw new Error('This route has no image body');
  return image;
}

const readsImage = ({ policy }: Route) =>
  'body' in policy && policy.body === 'image';

/** Lo que necesitan los controles. */
export interface AccessControl {
  /** Origen de `APP_URL`. */
  readonly appOrigin: string;
  readonly limiter: Pick<RateLimiter, 'check'>;
  /**
   * Puede renovar la cookie de sesión en `response`.
   *
   * @returns `null` si la solicitud no trae una sesión vigente.
   */
  authenticate(
    request: Request,
    response: Response,
  ): Promise<SessionIdentity | null>;
  /** @throws {ApiError} Si la persona no puede hacer eso en el negocio. */
  authorizeBusiness(
    session: SessionIdentity,
    target: BusinessTarget,
  ): Promise<BusinessContext>;
}

const MAX_BODY = '100kb';

/** Valores admitidos por cada forma de política que ya tiene control de acceso. */
const SUPPORTED: Readonly<Record<string, readonly unknown[]>> = {
  public: [true],
  session: ['any', 'account'],
  platform: [true],
};

/** Cada requisito admitido y los valores que acepta. */
const BUSINESS_REQUIREMENTS: Readonly<
  Record<keyof BusinessRequirement, (value: unknown) => boolean>
> = {
  action: isAction,
  store: (value) => value === true,
  allowInactiveStore: (value) => value === true,
  cashierSwitch: (value) => value === true,
  module: (value) => (MODULE_KEYS as readonly unknown[]).includes(value),
  account: (value) => value === true,
};

const BUSINESS_PATH = '/businesses/:businessId';

function isBusinessRequirement(value: unknown): value is BusinessRequirement {
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).every(
    ([key, required]) =>
      Object.hasOwn(BUSINESS_REQUIREMENTS, key) &&
      BUSINESS_REQUIREMENTS[key as keyof BusinessRequirement](required),
  );
}

/**
 * La ruta y los requisitos deben decir lo mismo: así ningún `:storeId` queda
 * sin comprobar y ninguna ruta bajo un negocio queda sin su membresía.
 */
function matchesBusinessPath(path: string, policy: object): boolean {
  const underBusiness =
    path === BUSINESS_PATH || path.startsWith(`${BUSINESS_PATH}/`);
  if (!('business' in policy)) return !underBusiness;
  const { store, allowInactiveStore, cashierSwitch } =
    policy.business as BusinessRequirement;
  return (
    underBusiness &&
    /\/:storeId(\/|$)/.test(path) === (store === true) &&
    (store === true || (!allowInactiveStore && !cashierSwitch))
  );
}

/**
 * Falla cerrado: una política que no se entiende por completo no se registra,
 * así que ninguna ruta queda con menos controles de los que declara.
 *
 * @throws Si la ruta no tiene una política admitida.
 */
function assertSupportedPolicy(route: Route): void {
  const name = `${route.method.toUpperCase()} ${route.path}`;
  const policy = (route.policy ?? {}) as unknown as Record<string, unknown>;
  const { limit, body, ...rest } = policy;
  const [kind, ...others] = Object.keys(rest);
  if (kind === undefined || others.length > 0) {
    throw new Error(`Route ${name} needs exactly one access policy`);
  }
  const supported =
    kind === 'business'
      ? isBusinessRequirement(rest[kind])
      : Object.hasOwn(SUPPORTED, kind) && SUPPORTED[kind]!.includes(rest[kind]);
  if (!supported) {
    throw new Error(`Route ${name} has an unsupported access policy`);
  }
  if (!matchesBusinessPath(route.path, rest)) {
    throw new Error(`Route ${name} has a policy that does not match its path`);
  }
  if (limit !== undefined && !Object.hasOwn(LIMITS, limit as string)) {
    throw new Error(`Route ${name} uses an unknown request limit`);
  }
  if (
    body !== undefined &&
    (body !== 'image' ||
      kind !== 'business' ||
      !['post', 'put', 'patch'].includes(route.method))
  ) {
    throw new Error(`Route ${name} has an unsupported body`);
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
  // Sin contador no se puede frenar a quien prueba claves o PIN: las rutas de
  // acceso y de PIN se cierran; las demás siguen atendiendo.
  const failClosed = path.startsWith('/auth/') || FAIL_CLOSED_LIMITS.has(limit);
  const changesState = CHANGES_STATE.has(method);
  const image = readsImage(route);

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
    // Antes de contar: lo que otro sitio puede hacer enviar a un navegador se
    // rechaza aquí y no gasta el cupo de la IP, que comparte todo un local.
    if (changesState) {
      assertSameOrigin(request, access.appOrigin);
      if (image) assertImageContent(request);
      else assertJsonContent(request);
    }
    await throttle(response, 'ip', request.ip ?? 'unknown');
    if (!('public' in policy)) {
      const session = await access.authenticate(request, response);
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
        (!session.isPlatformAdmin || session.acting)
      ) {
        throw apiError(404, 'NOT_FOUND', 'No encontramos lo que buscas.');
      }
      if (
        'session' in policy &&
        policy.session === 'account' &&
        session.acting
      ) {
        throw apiError(
          403,
          'ACCOUNT_REQUIRED',
          'Esta acción necesita que ingreses con tu cuenta.',
        );
      }
      response.locals.session = session;
      if ('business' in policy) {
        const { businessId, storeId } = request.params;
        const business = await access.authorizeBusiness(session, {
          businessId: String(businessId),
          storeId: policy.business.store ? String(storeId) : null,
          writes: changesState,
          requirement: policy.business,
        });
        response.locals.business = business;
        // Solo cuenta quien tiene acceso: nadie de fuera gasta el cupo ajeno.
        await throttle(response, 'business', business.businessId);
      }
      await throttle(response, 'user', session.userId);
      await throttle(response, 'session', session.sessionId);
    }
    next();
  };

  if (!changesState) return [gate];
  // El cuerpo se lee solo después de los controles anteriores.
  if (image) {
    return [
      gate,
      express.raw({
        type: [...PHOTO_CONTENT_TYPES],
        limit: PHOTO_MAX_BYTES,
        inflate: false,
      }),
    ];
  }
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
      (request: Request, response: Response) => {
        const result = route.handler(request, response, {
          requestId: response.locals.requestId as string,
          session:
            (response.locals.session as SessionIdentity | undefined) ?? null,
          business:
            (response.locals.business as BusinessContext | undefined) ?? null,
          image: readsImage(route) ? (request.body as Buffer) : null,
        });
        // No pasa por el `ManagedRuntime`: al apagar, lo que está en curso
        // termina durante el drenaje en vez de interrumpirse.
        return Effect.isEffect(result) ? runDomain(result) : result;
      },
    );
  }
}
