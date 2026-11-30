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
import { apiError } from '../../http/api-error';
import { normalizeEmail } from '../../http/email';
import type { SessionIdentity } from '../../http/routes';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import type { Logger } from '../../infra/logger/logger';
import type { BusinessAccessService } from '../businesses/business-access.service';
import type { MembershipsService } from '../members/memberships.service';
import type { Account, AccountRepository } from './account.repository';
import { assertStrongPassword, type PasswordHasher } from './password';
import type { SessionRepository } from './session.repository';
import {
  createRefreshToken,
  hashRefreshToken,
  type AccessTokens,
} from './tokens';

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

export interface AuthDependencies {
  readonly db: TenantDb;
  readonly accounts: AccountRepository;
  readonly sessions: SessionRepository;
  readonly memberships: Pick<MembershipsService, 'listOwn'>;
  /** Quien sabe describir al cajero activo de una sesión. */
  readonly cashiers: Pick<BusinessAccessService, 'describeCashier'>;
  readonly hasher: PasswordHasher;
  readonly accessTokens: AccessTokens;
  readonly logger: Logger;
}

export class AuthService {
  constructor(private readonly deps: AuthDependencies) {}

  /**
   * @throws {ApiError} 401 `INVALID_CREDENTIALS`, también si la cuenta no
   * existe, está desactivada o no tiene clave.
   */
  async login(
    { email, password }: LoginRequest,
    requestId: string,
  ): Promise<{ me: MeResponse; session: IssuedSession }> {
    const { db, accounts, hasher, logger } = this.deps;
    const found = await db.runGlobal((tx) =>
      accounts.findByEmail(tx, normalizeEmail(email)),
    );
    const account = found?.active ? found : null;
    // Fuera de la transacción: el hash tarda y no debe retener una conexión.
    const matches = await hasher.verify(
      account?.passwordHash ?? null,
      password,
    );
    if (!account || !matches) {
      logger.info({ requestId, userId: found?.id }, 'Sign-in rejected');
      throw invalidCredentials();
    }

    const opened = await db.runGlobal(async (tx) => {
      const current = await accounts.lock(tx, account.id, 'share');
      // La clave pudo cambiar mientras se comprobaba.
      if (!current?.active || current.passwordHash !== account.passwordHash) {
        throw invalidCredentials();
      }
      return this.openSession(tx, account.id);
    });
    logger.info({ requestId, userId: account.id }, 'Signed in');
    return this.signedIn(account, opened);
  }

  /** La respuesta y las cookies de una sesión abierta y ya confirmada. */
  async signedIn(
    account: Pick<Account, 'id' | 'name' | 'email' | 'isPlatformAdmin'>,
    opened: Opened,
  ): Promise<{ me: MeResponse; session: IssuedSession }> {
    return {
      me: await this.describe(account),
      session: await this.issue(account.id, opened),
    };
  }

  /**
   * Rota el token de renovación. Si el token ya se había usado, alguien tiene una
   * copia: se revoca la sesión entera.
   *
   * @throws {ApiError} 401 `UNAUTHENTICATED` ante cualquier problema.
   */
  async refresh(
    refreshToken: string | undefined,
    requestId: string,
  ): Promise<IssuedSession> {
    if (!refreshToken) throw unauthenticated();
    const { db, accounts, sessions, logger } = this.deps;
    const hash = hashRefreshToken(refreshToken);

    // La transacción devuelve el resultado en vez de lanzar: la revocación tiene
    // que quedar guardada aunque la respuesta sea 401.
    const outcome = await db.runGlobal(async (tx) => {
      const sessionId = await sessions.findIdByToken(tx, hash);
      const session = sessionId ? await sessions.lock(tx, sessionId) : null;
      if (!session) return { kind: 'unknown' as const };
      const { userId } = session;

      if (!(await sessions.consumeToken(tx, hash))) {
        const revoked = await sessions.revoke(tx, session.id, 'reuse');
        return { kind: 'reused' as const, userId, revoked: revoked !== null };
      }
      if (!session.open) return { kind: 'closed' as const, userId };

      const account = await accounts.findById(tx, userId);
      if (!account?.active) {
        await sessions.revoke(tx, session.id, 'user_deactivated');
        return { kind: 'closed' as const, userId };
      }
      await sessions.touch(tx, session.id);
      return {
        kind: 'rotated' as const,
        userId,
        opened: await this.addToken(tx, session.id, session.absoluteExpiresAt),
      };
    });

    if (outcome.kind === 'reused') {
      logger.warn(
        { requestId, userId: outcome.userId },
        outcome.revoked
          ? 'Refresh token reused; session revoked'
          : 'Refresh token reused on a closed session',
      );
    }
    if (outcome.kind !== 'rotated') throw unauthenticated();
    return this.issue(outcome.userId, outcome.opened);
  }

  /**
   * Revoca la sesión de cualquiera de las dos cookies. No falla si no hay
   * ninguna.
   */
  async logout(tokens: PresentedTokens, requestId: string): Promise<void> {
    const { db, sessions, accessTokens, logger } = this.deps;
    const claims = tokens.accessToken
      ? await accessTokens.verify(tokens.accessToken)
      : null;

    const signedOut = await db.runGlobal(async (tx) => {
      const ids = new Set<string>();
      if (claims) ids.add(claims.sessionId);
      if (tokens.refreshToken) {
        const hash = hashRefreshToken(tokens.refreshToken);
        const id = await sessions.findIdByToken(tx, hash);
        if (id) ids.add(id);
      }
      const users = new Set<string>();
      for (const id of ids) {
        const userId = await sessions.revoke(tx, id, 'logout');
        if (userId) users.add(userId);
      }
      return users;
    });
    for (const userId of signedOut) {
      logger.info({ requestId, userId }, 'Signed out');
    }
  }

  /** La persona de un token de acceso, si su sesión sigue vigente. */
  async authenticate(
    accessToken: string | undefined,
  ): Promise<SessionIdentity | null> {
    if (!accessToken) return null;
    const claims = await this.deps.accessTokens.verify(accessToken);
    if (!claims) return null;
    return this.deps.db.runGlobal((tx) =>
      this.deps.sessions.findIdentity(tx, claims.sessionId, claims.userId),
    );
  }

  /**
   * Con un cajero activo, `user` sigue siendo quien abrió la sesión, pero sin lo
   * que el cajero no puede usar: no es operador y solo ve el negocio del
   * dispositivo, con los roles del cajero.
   */
  async me(identity: SessionIdentity): Promise<MeResponse> {
    const { acting, userId: id, name, email } = identity;
    if (!acting) return this.describe({ ...identity, id });
    return {
      user: { id, name, email, isPlatformAdmin: false },
      ...(await this.deps.cashiers.describeCashier(identity, acting)),
    };
  }

  /**
   * Cambia la clave, revoca las demás sesiones y rota la propia.
   *
   * @throws {ApiError} 403 `CURRENT_PASSWORD_INVALID`, 400 `WEAK_PASSWORD` o 401
   * `UNAUTHENTICATED` si la sesión se cerró mientras tanto.
   */
  async changePassword(
    identity: SessionIdentity,
    { currentPassword, newPassword }: ChangePasswordRequest,
    requestId: string,
  ): Promise<IssuedSession> {
    const { db, accounts, sessions, hasher, logger } = this.deps;
    const { userId, sessionId } = identity;
    const account = await db.runGlobal((tx) => accounts.findById(tx, userId));
    const stored = account?.passwordHash ?? null;
    if (!(await hasher.verify(stored, currentPassword)) || !account) {
      throw currentPasswordInvalid();
    }
    assertStrongPassword(newPassword, account);
    const newHash = await hasher.hash(newPassword);

    const opened = await db.runGlobal(async (tx) => {
      const current = await accounts.lock(tx, userId, 'update');
      const session = await sessions.lock(tx, sessionId);
      // Otro cambio simultáneo pudo cerrar esta sesión o cambiar la clave.
      if (!session?.open || !current?.active) throw unauthenticated();
      if (current.passwordHash !== stored) throw currentPasswordInvalid();

      await accounts.updatePassword(tx, userId, newHash);
      await sessions.revokeOthers(tx, userId, sessionId, 'password_changed');
      await sessions.consumeAllTokens(tx, sessionId);
      await sessions.touch(tx, sessionId);
      return this.addToken(tx, sessionId, session.absoluteExpiresAt);
    });
    logger.info({ requestId, userId }, 'Password changed');
    return this.issue(userId, opened);
  }

  /**
   * Abre una sesión en la transacción de quien llama, que ya comprobó quién es la
   * persona y dejó su cuenta fija.
   */
  async openSession(tx: Tx, userId: string): Promise<Opened> {
    const session = await this.deps.sessions.insert(tx, userId);
    return this.addToken(tx, session.id, session.absoluteExpiresAt);
  }

  private async addToken(
    tx: Tx,
    sessionId: string,
    absoluteExpiresAt: Date,
  ): Promise<Opened> {
    const { token, hash } = createRefreshToken();
    await this.deps.sessions.insertToken(tx, sessionId, hash);
    return { sessionId, refreshToken: token, absoluteExpiresAt };
  }

  private async issue(userId: string, opened: Opened): Promise<IssuedSession> {
    return {
      accessToken: await this.deps.accessTokens.sign({
        userId,
        sessionId: opened.sessionId,
      }),
      refreshToken: opened.refreshToken,
      refreshExpiresAt: opened.absoluteExpiresAt,
    };
  }

  private async describe(
    account: Pick<Account, 'id' | 'name' | 'email' | 'isPlatformAdmin'>,
  ): Promise<MeResponse> {
    const { id, name, email, isPlatformAdmin } = account;
    return {
      user: { id, name, email, isPlatformAdmin },
      memberships: await this.deps.memberships.listOwn(id),
      acting: null,
    };
  }
}
