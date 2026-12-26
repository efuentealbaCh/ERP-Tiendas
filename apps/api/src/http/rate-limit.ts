/**
 * Límites de solicitudes (diseño de la fase 1, sección 6.5): contadores de
 * ventana fija compartidos entre réplicas.
 */
import { createHash } from 'node:crypto';
import { createLogThrottle } from '../infra/log-throttle';
import type { Logger } from '../infra/logger/logger';
import { withDeadline } from '../infra/with-deadline';
import { apiError } from './api-error';

/**
 * Contra qué se cuenta: la IP, el correo enviado, la persona con sesión, la
 * sesión (el dispositivo) o el negocio (solo después de autorizar el acceso a
 * él).
 */
export type LimitSubject = 'ip' | 'email' | 'user' | 'session' | 'business';

export interface LimitRule {
  readonly by: LimitSubject;
  readonly max: number;
  readonly windowMs: number;
  /** Un solo contador para todas las rutas que usan este límite. */
  readonly shared?: true;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** El límite de las rutas que no declaran otro: por IP y ruta. */
const DEFAULT_RULE: LimitRule = { by: 'ip', max: 300, windowMs: MINUTE };

/** Una regla como mucho por tipo. */
export const LIMITS = {
  default: [DEFAULT_RULE],
  health: [{ by: 'ip', max: 60, windowMs: MINUTE }],
  login: [
    { by: 'ip', max: 30, windowMs: 15 * MINUTE },
    { by: 'email', max: 10, windowMs: 15 * MINUTE },
  ],
  refresh: [{ by: 'ip', max: 60, windowMs: MINUTE }],
  // El límite por IP frena además a quien no tiene sesión.
  password: [DEFAULT_RULE, { by: 'user', max: 5, windowMs: 15 * MINUTE }],
  /** Pedir el enlace de recuperación. */
  reset: [
    { by: 'ip', max: 10, windowMs: HOUR },
    { by: 'email', max: 3, windowMs: HOUR },
  ],
  /** Ver y usar un enlace de un solo uso o de invitación. */
  token: [{ by: 'ip', max: 20, windowMs: 15 * MINUTE }],
  /** Crear o reenviar invitaciones. */
  invitations: [
    DEFAULT_RULE,
    { by: 'business', max: 30, windowMs: HOUR, shared: true },
  ],
  /** Fijar el PIN propio: pide la clave. */
  pin: [DEFAULT_RULE, { by: 'user', max: 5, windowMs: 15 * MINUTE }],
  /** Subir una foto o el logo: cada subida vuelve a codificar la imagen. */
  photos: [
    DEFAULT_RULE,
    { by: 'user', max: 30, windowMs: 15 * MINUTE },
    { by: 'business', max: 120, windowMs: HOUR, shared: true },
  ],
  /** Entrar con un PIN; cada PIN se bloquea además al quinto fallo. */
  cashier: [DEFAULT_RULE, { by: 'session', max: 20, windowMs: 15 * MINUTE }],
} as const satisfies Record<string, readonly LimitRule[]>;

export type LimitName = keyof typeof LIMITS;

/**
 * Límites de las rutas que prueban una clave o un PIN: sin contador no se puede
 * frenar a quien adivina, así que se cierran. Lo mismo vale para todo `/auth/`.
 */
export const FAIL_CLOSED_LIMITS: ReadonlySet<LimitName> = new Set([
  'pin',
  'cashier',
]);

export interface RateLimitStore {
  /** Suma uno a la ventana de `key` y dice cuánto le queda. */
  hit(key: string, windowMs: number): Promise<{ count: number; ttlMs: number }>;
}

export interface LimitAttempt {
  readonly limit: LimitName;
  /** Método y patrón de la ruta (`GET /things/:id`), nunca la ruta pedida. */
  readonly route: string;
  readonly by: LimitSubject;
  readonly subject: string;
  /** Si el contador no responde: rechazar (`true`) o dejar pasar. */
  readonly failClosed: boolean;
}

export interface LimitExceeded {
  readonly retryAfterSeconds: number;
}

const WARN_INTERVAL_MS = MINUTE;

export class RateLimiter {
  private readonly timeoutMs: number;
  private readonly shouldWarn: (key: string) => boolean;
  private readonly unlimited: ReadonlySet<LimitName>;

  constructor(
    private readonly store: RateLimitStore,
    private readonly logger: Logger,
    options: {
      timeoutMs: number;
      now?: () => number;
      /** Límites que no se aplican. Solo para desarrollo. */
      unlimited?: readonly LimitName[];
    },
  ) {
    this.timeoutMs = options.timeoutMs;
    this.unlimited = new Set(options.unlimited);
    this.shouldWarn = createLogThrottle(WARN_INTERVAL_MS, options.now);
  }

  /**
   * Cuenta un intento contra la regla de ese tipo, si el límite la tiene.
   *
   * @returns `null` si puede seguir; si no, cuánto falta para volver a intentar.
   * @throws {ApiError} 503 si el contador no responde y la ruta falla cerrada.
   */
  async check(attempt: LimitAttempt): Promise<LimitExceeded | null> {
    if (this.unlimited.has(attempt.limit)) return null;
    const rules: readonly LimitRule[] = LIMITS[attempt.limit];
    const rule = rules.find((candidate) => candidate.by === attempt.by);
    if (!rule) return null;

    let hit: { count: number; ttlMs: number };
    try {
      // Con plazo propio: Valkey congelado no puede dejar colgada la solicitud.
      hit = await withDeadline(
        this.store.hit(keyOf(attempt, rule), rule.windowMs),
        this.timeoutMs,
        'The rate limit counter',
      );
    } catch (err) {
      if (this.shouldWarn('store')) {
        this.logger.warn({ err }, 'Rate limit counter unavailable');
      }
      if (!attempt.failClosed) return null;
      throw apiError(
        503,
        'SERVICE_UNAVAILABLE',
        'El servicio no está disponible. Intenta de nuevo en unos minutos.',
      );
    }

    if (hit.count <= rule.max) return null;
    return { retryAfterSeconds: Math.max(1, Math.ceil(hit.ttlMs / 1_000)) };
  }
}

/** Un correo nunca queda en Valkey: se guarda su SHA-256. */
function keyOf(
  { limit, route, by, subject }: LimitAttempt,
  { shared }: LimitRule,
): string {
  const value =
    by === 'email'
      ? createHash('sha256').update(subject).digest('hex')
      : subject;
  const scope = shared ? limit : `${limit}:${route}`;
  return `throttle:${scope}:${by}:${value}`;
}
