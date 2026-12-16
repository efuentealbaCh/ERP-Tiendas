import { LIMITS, type LimitAttempt } from '../../src/http/rate-limit';
import type {
  AccessControl,
  BusinessContext,
  BusinessTarget,
  SessionIdentity,
} from '../../src/http/routes';

export const APP_ORIGIN = 'https://app.example';

export function identity(
  overrides: Partial<SessionIdentity> = {},
): SessionIdentity {
  return {
    sessionId: '0193f1a2-0000-7000-8000-0000000000aa',
    userId: '0193f1a2-0000-7000-8000-0000000000bb',
    name: 'Dueña',
    email: 'duena@ejemplo.cl',
    isPlatformAdmin: false,
    acting: null,
    ...overrides,
  };
}

/** Control de acceso de prueba: sin sesión y sin límites salvo que se indique. */
export function fakeAccess() {
  const access = {
    identity: null as SessionIdentity | null,
    /** Tipo de regla que se responde como superada. */
    blocked: null as LimitAttempt['by'] | null,
    attempts: [] as LimitAttempt[],
    /** Negocios que se pidió autorizar, en orden. */
    targets: [] as BusinessTarget[],
    /** Si se define, la autorización del negocio falla con esto. */
    businessError: null as Error | null,
    reset() {
      access.identity = null;
      access.blocked = null;
      access.attempts.length = 0;
      access.targets.length = 0;
      access.businessError = null;
    },
    appOrigin: APP_ORIGIN,
    limiter: {
      async check(attempt: LimitAttempt) {
        // Como el real: sin una regla de ese tipo, no cuenta nada.
        if (!LIMITS[attempt.limit].some((rule) => rule.by === attempt.by)) {
          return null;
        }
        access.attempts.push(attempt);
        return access.blocked === attempt.by ? { retryAfterSeconds: 42 } : null;
      },
    },
    authenticate: async () => access.identity,
    async authorizeBusiness(
      session: SessionIdentity,
      target: BusinessTarget,
    ): Promise<BusinessContext> {
      access.targets.push(target);
      if (access.businessError) throw access.businessError;
      return {
        session,
        target,
        userId: session.userId,
        actorName: session.name,
        membershipId: '0193f1a2-0000-7000-8000-0000000000cc',
        roles: ['owner'],
        storeIds: [],
        membershipStoreIds: [],
        businessId: target.businessId,
        storeId: target.storeId,
        acting: false,
      };
    },
  };
  return access satisfies AccessControl;
}
