/**
 * Ingreso, renovación, cierre y cambio de clave (diseño de la fase 1, secciones
 * 6.2 y 6.3). Estos hechos no son de un negocio: no van a la auditoría, quedan
 * en el log con el id de la persona. Nunca se registran claves, tokens ni
 * correos.
 */
import type {
  ChangePasswordRequest,
  LoginRequest,
  MeResponse,
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError, apiTry } from '../../http/api-error';
import { normalizeEmail } from '../../http/email';
import type { SessionIdentity } from '../../http/routes';
import {
  AccessTokensService,
  LoggerService,
  PasswordHasherService,
  TenantDbService,
} from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { BusinessAccessService } from '../businesses/business-access.service';
import { MembershipsService } from '../members/memberships.service';
import { AccountRepository, type Account } from './account.repository';
import { assertStrongPassword } from './password';
import { SessionRepository } from './session.repository';
import { createRefreshToken, hashRefreshToken } from './tokens';

/** Lo que va en las cookies. Nunca en el cuerpo de una respuesta. */
export interface IssuedSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Hasta cuándo puede vivir la sesión. */
  readonly refreshExpiresAt: Date;
}

/** Las cookies que trae una solicitud. */
export interface PresentedTokens {
  readonly accessToken?: string;
  readonly refreshToken?: string;
}

/** Una sesión recién abierta, antes de firmar su token de acceso. */
export interface Opened {
  readonly sessionId: string;
  readonly refreshToken: string;
  readonly absoluteExpiresAt: Date;
}

export function unauthenticated() {
  return apiError(
    401,
    'UNAUTHENTICATED',
    'Tu sesión terminó. Vuelve a ingresar.',
  );
}

/** El mismo error exista o no la cuenta. */
export function invalidCredentials() {
  return apiError(
    401,
    'INVALID_CREDENTIALS',
    'El correo o la clave no son correctos.',
  );
}

function currentPasswordInvalid() {
  return apiError(
    403,
    'CURRENT_PASSWORD_INVALID',
    'La clave actual no es correcta.',
  );
}

type Profile = Pick<Account, 'id' | 'name' | 'email' | 'isPlatformAdmin'>;

export class AuthService extends Context.Service<AuthService>()(
  '@app/api/AuthService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const memberships = yield* MembershipsService;
      const cashiers = yield* BusinessAccessService;
      const hasher = yield* PasswordHasherService;
      const accessTokens = yield* AccessTokensService;
      const logger = yield* LoggerService;
      const accounts = new AccountRepository();
      const sessions = new SessionRepository();

      const addToken = Effect.fnUntraced(function* (
        tx: Tx,
        sessionId: string,
        absoluteExpiresAt: Date,
      ): Effect.fn.Return<Opened, ServiceError> {
        const { token, hash } = createRefreshToken();
        yield* dbEffect(() => sessions.insertToken(tx, sessionId, hash));
        return { sessionId, refreshToken: token, absoluteExpiresAt };
      });

      const issue = (
        userId: string,
        opened: Opened,
      ): Effect.Effect<IssuedSession> =>
        Effect.map(
          Effect.promise(() =>
            accessTokens.sign({ userId, sessionId: opened.sessionId }),
          ),
          (accessToken) => ({
            accessToken,
            refreshToken: opened.refreshToken,
            refreshExpiresAt: opened.absoluteExpiresAt,
          }),
        );

      const describe = Effect.fnUntraced(function* (
        account: Profile,
      ): Effect.fn.Return<MeResponse, ServiceError> {
        const { id, name, email, isPlatformAdmin } = account;
        return {
          user: { id, name, email, isPlatformAdmin },
          memberships: yield* memberships.listOwn(id),
          acting: null,
        };
      });

      /**
       * Abre una sesión en la transacción de quien llama, que ya comprobó quién
       * es la persona y dejó su cuenta fija.
       */
      const openSession = Effect.fn('AuthService.openSession')(function* (
        tx: Tx,
        userId: string,
      ): Effect.fn.Return<Opened, ServiceError> {
        const session = yield* dbEffect(() => sessions.insert(tx, userId));
        return yield* addToken(tx, session.id, session.absoluteExpiresAt);
      });

      /** La respuesta y las cookies de una sesión abierta y ya confirmada. */
      const signedIn = Effect.fn('AuthService.signedIn')(function* (
        account: Profile,
        opened: Opened,
      ): Effect.fn.Return<
        { me: MeResponse; session: IssuedSession },
        ServiceError
      > {
        return {
          me: yield* describe(account),
          session: yield* issue(account.id, opened),
        };
      });

      /**
       * Falla con 401 `INVALID_CREDENTIALS`, también si la cuenta no existe,
       * está desactivada o no tiene clave.
       */
      const login = Effect.fn('AuthService.login')(function* (
        { email, password }: LoginRequest,
        requestId: string,
      ): Effect.fn.Return<
        { me: MeResponse; session: IssuedSession },
        ServiceError
      > {
        const found = yield* db.runGlobalEffect((tx) =>
          dbEffect(() => accounts.findByEmail(tx, normalizeEmail(email))),
        );
        const account = found?.active ? found : null;
        // Fuera de la transacción: el hash tarda y no debe retener una
        // conexión.
        const matches = yield* Effect.promise(() =>
          hasher.verify(account?.passwordHash ?? null, password),
        );
        if (!account || !matches) {
          logger.info({ requestId, userId: found?.id }, 'Sign-in rejected');
          return yield* invalidCredentials();
        }

        const opened = yield* db.runGlobalEffect((tx) =>
          Effect.gen(function* () {
            const current = yield* dbEffect(() =>
              accounts.lock(tx, account.id, 'share'),
            );
            // La clave pudo cambiar mientras se comprobaba.
            if (
              !current?.active ||
              current.passwordHash !== account.passwordHash
            ) {
              return yield* invalidCredentials();
            }
            return yield* openSession(tx, account.id);
          }),
        );
        logger.info({ requestId, userId: account.id }, 'Signed in');
        return yield* signedIn(account, opened);
      });

      /**
       * Rota el token de renovación. Si el token ya se había usado, alguien
       * tiene una copia: se revoca la sesión entera. Falla con 401
       * `UNAUTHENTICATED` ante cualquier problema.
       */
      const refresh = Effect.fn('AuthService.refresh')(function* (
        refreshToken: string | undefined,
        requestId: string,
      ): Effect.fn.Return<IssuedSession, ServiceError> {
        if (!refreshToken) return yield* unauthenticated();
        const hash = hashRefreshToken(refreshToken);

        // La transacción devuelve el resultado en vez de fallar: la revocación
        // tiene que quedar guardada aunque la respuesta sea 401.
        const outcome = yield* db.runGlobalEffect((tx) =>
          Effect.gen(function* () {
            const sessionId = yield* dbEffect(() =>
              sessions.findIdByToken(tx, hash),
            );
            const session = sessionId
              ? yield* dbEffect(() => sessions.lock(tx, sessionId))
              : null;
            if (!session) return { kind: 'unknown' as const };
            const { userId } = session;

            if (!(yield* dbEffect(() => sessions.consumeToken(tx, hash)))) {
              const revoked = yield* dbEffect(() =>
                sessions.revoke(tx, session.id, 'reuse'),
              );
              return {
                kind: 'reused' as const,
                userId,
                revoked: revoked !== null,
              };
            }
            if (!session.open) return { kind: 'closed' as const, userId };

            const account = yield* dbEffect(() =>
              accounts.findById(tx, userId),
            );
            if (!account?.active) {
              yield* dbEffect(() =>
                sessions.revoke(tx, session.id, 'user_deactivated'),
              );
              return { kind: 'closed' as const, userId };
            }
            yield* dbEffect(() => sessions.touch(tx, session.id));
            return {
              kind: 'rotated' as const,
              userId,
              opened: yield* addToken(
                tx,
                session.id,
                session.absoluteExpiresAt,
              ),
            };
          }),
        );

        if (outcome.kind === 'reused') {
          logger.warn(
            { requestId, userId: outcome.userId },
            outcome.revoked
              ? 'Refresh token reused; session revoked'
              : 'Refresh token reused on a closed session',
          );
        }
        if (outcome.kind !== 'rotated') return yield* unauthenticated();
        return yield* issue(outcome.userId, outcome.opened);
      });

      /**
       * Revoca la sesión de cualquiera de las dos cookies. No falla si no hay
       * ninguna.
       */
      const logout = Effect.fn('AuthService.logout')(function* (
        tokens: PresentedTokens,
        requestId: string,
      ): Effect.fn.Return<void, ServiceError> {
        const { accessToken } = tokens;
        const claims = accessToken
          ? yield* Effect.promise(() => accessTokens.verify(accessToken))
          : null;

        const signedOut = yield* db.runGlobalEffect((tx) =>
          Effect.gen(function* () {
            const ids = new Set<string>();
            if (claims) ids.add(claims.sessionId);
            if (tokens.refreshToken) {
              const hash = hashRefreshToken(tokens.refreshToken);
              const id = yield* dbEffect(() =>
                sessions.findIdByToken(tx, hash),
              );
              if (id) ids.add(id);
            }
            const users = new Set<string>();
            for (const id of ids) {
              const userId = yield* dbEffect(() =>
                sessions.revoke(tx, id, 'logout'),
              );
              if (userId) users.add(userId);
            }
            return users;
          }),
        );
        for (const userId of signedOut) {
          logger.info({ requestId, userId }, 'Signed out');
        }
      });

      /** La persona de un token de acceso, si su sesión sigue vigente. */
      const authenticate = Effect.fn('AuthService.authenticate')(function* (
        accessToken: string | undefined,
      ): Effect.fn.Return<SessionIdentity | null, ServiceError> {
        if (!accessToken) return null;
        const claims = yield* Effect.promise(() =>
          accessTokens.verify(accessToken),
        );
        if (!claims) return null;
        return yield* db.runGlobalEffect((tx) =>
          dbEffect(() =>
            sessions.findIdentity(tx, claims.sessionId, claims.userId),
          ),
        );
      });

      /**
       * Con un cajero activo, `user` sigue siendo quien abrió la sesión, pero
       * sin lo que el cajero no puede usar: no es operador y solo ve el negocio
       * del dispositivo, con los roles del cajero.
       */
      const me = Effect.fn('AuthService.me')(function* (
        identity: SessionIdentity,
      ): Effect.fn.Return<MeResponse, ServiceError> {
        const { acting, userId: id, name, email } = identity;
        if (!acting) return yield* describe({ ...identity, id });
        return {
          user: { id, name, email, isPlatformAdmin: false },
          ...(yield* cashiers.describeCashier(identity, acting)),
        };
      });

      /**
       * Cambia la clave, revoca las demás sesiones y rota la propia. Falla con
       * 403 `CURRENT_PASSWORD_INVALID`, 400 `WEAK_PASSWORD` o 401
       * `UNAUTHENTICATED` si la sesión se cerró mientras tanto.
       */
      const changePassword = Effect.fn('AuthService.changePassword')(function* (
        identity: SessionIdentity,
        { currentPassword, newPassword }: ChangePasswordRequest,
        requestId: string,
      ): Effect.fn.Return<IssuedSession, ServiceError> {
        const { userId, sessionId } = identity;
        const account = yield* db.runGlobalEffect((tx) =>
          dbEffect(() => accounts.findById(tx, userId)),
        );
        const stored = account?.passwordHash ?? null;
        const matches = yield* Effect.promise(() =>
          hasher.verify(stored, currentPassword),
        );
        if (!matches || !account) return yield* currentPasswordInvalid();
        yield* apiTry(() => assertStrongPassword(newPassword, account));
        const newHash = yield* Effect.promise(() => hasher.hash(newPassword));

        const opened = yield* db.runGlobalEffect((tx) =>
          Effect.gen(function* () {
            const current = yield* dbEffect(() =>
              accounts.lock(tx, userId, 'update'),
            );
            const session = yield* dbEffect(() => sessions.lock(tx, sessionId));
            // Otro cambio simultáneo pudo cerrar esta sesión o cambiar la
            // clave.
            if (!session?.open || !current?.active) {
              return yield* unauthenticated();
            }
            if (current.passwordHash !== stored) {
              return yield* currentPasswordInvalid();
            }

            yield* dbEffect(() => accounts.updatePassword(tx, userId, newHash));
            yield* dbEffect(() =>
              sessions.revokeOthers(tx, userId, sessionId, 'password_changed'),
            );
            yield* dbEffect(() => sessions.consumeAllTokens(tx, sessionId));
            yield* dbEffect(() => sessions.touch(tx, sessionId));
            return yield* addToken(tx, sessionId, session.absoluteExpiresAt);
          }),
        );
        logger.info({ requestId, userId }, 'Password changed');
        return yield* issue(userId, opened);
      });

      return {
        login,
        signedIn,
        refresh,
        logout,
        authenticate,
        me,
        changePassword,
        openSession,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
