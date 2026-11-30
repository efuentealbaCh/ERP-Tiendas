/**
 * Recuperación de clave y activación de operadores (diseño de la fase 1, sección
 * 7.3). No son hechos de un negocio: quedan en el log con el id de la persona.
 * Nunca se registran claves, tokens, enlaces ni correos.
 */
import type {
  PasswordResetConfirmRequest,
  PasswordResetPreviewResponse,
} from '@app/types';
import { apiError } from '../../http/api-error';
import { normalizeEmail } from '../../http/email';
import type { TenantDb } from '../../infra/database/tenant-db';
import type { Logger } from '../../infra/logger/logger';
import type { EmailSender } from '../../infra/queue/email-queue';
import type { AccountRepository } from './account.repository';
import { passwordResetEmail } from './one-time-link';
import type {
  OneTimeTokenRepository,
  UsableLink,
} from './one-time-token.repository';
import { assertStrongPassword, type PasswordHasher } from './password';
import type { SessionRepository } from './session.repository';
import { createSecretToken, hashSecretToken } from './tokens';

/** El mismo error si no existe, venció, ya se usó o la cuenta no sirve. */
function invalidLink() {
  return apiError(
    410,
    'RESET_LINK_INVALID',
    'El enlace no es válido o ya venció. Pide uno nuevo.',
  );
}

/** Un operador que se activa todavía no tiene su nombre. */
const needsName = ({ purpose, hasPassword }: UsableLink) =>
  purpose === 'account_setup' && !hasPassword;

export interface PasswordResetDependencies {
  readonly db: TenantDb;
  readonly accounts: AccountRepository;
  readonly sessions: Pick<SessionRepository, 'revokeAll'>;
  readonly tokens: OneTimeTokenRepository;
  readonly hasher: PasswordHasher;
  readonly emails: EmailSender;
  readonly appUrl: string;
  readonly logger: Logger;
}

export class PasswordResetService {
  constructor(private readonly deps: PasswordResetDependencies) {}

  /**
   * Si la cuenta existe y está activa, deja sin efecto los enlaces anteriores y
   * envía uno nuevo. Quien llama ya respondió, así que nunca rechaza: ni la
   * respuesta ni su demora dicen si la cuenta existe.
   */
  async request(email: string, requestId: string): Promise<void> {
    const { db, accounts, tokens, emails, appUrl, logger } = this.deps;
    try {
      const issued = await db.runGlobal(async (tx) => {
        const found = await accounts.findByEmail(tx, normalizeEmail(email));
        if (!found) return null;
        // Con la cuenta bloqueada, dos pedidos no dejan dos enlaces vigentes.
        const account = await accounts.lock(tx, found.id, 'update');
        if (!account?.active) return null;
        await tokens.invalidate(tx, account.id, 'password_reset');
        const { token, hash } = createSecretToken();
        const row = await tokens.insert(tx, account.id, 'password_reset', hash);
        return { account, link: { ...row, token } };
      });
      if (!issued) return;
      const delivery = await emails.send(
        passwordResetEmail(appUrl, issued.account, issued.link),
      );
      logger.info(
        { requestId, userId: issued.account.id, delivery },
        'Password reset requested',
      );
    } catch (err) {
      logger.error({ err, requestId }, 'Password reset request failed');
    }
  }

  /** @throws {ApiError} 410 `RESET_LINK_INVALID`. */
  async preview(token: string): Promise<PasswordResetPreviewResponse> {
    const link = await this.require(token);
    return {
      purpose: link.purpose,
      email: link.email,
      nameRequired: needsName(link),
      expiresAt: link.expiresAt.toISOString(),
    };
  }

  /**
   * Fija la clave, usa el enlace y revoca todas las sesiones de la persona, que
   * vuelve a ingresar. Los demás enlaces de la cuenta dejan de servir.
   *
   * @throws {ApiError} 410 `RESET_LINK_INVALID`, 400 `WEAK_PASSWORD` o
   * `VALIDATION_FAILED` si falta el nombre.
   */
  async confirm(
    { token, password, name }: PasswordResetConfirmRequest,
    requestId: string,
  ): Promise<void> {
    const { db, accounts, sessions, tokens, hasher, logger } = this.deps;
    const link = await this.require(token);
    const required = needsName(link);
    if (required && !name) {
      throw apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
        fields: [{ path: 'name', message: 'Es obligatorio.' }],
      });
    }
    const finalName = required ? name! : link.name;
    assertStrongPassword(password, { email: link.email, name: finalName });
    // Fuera de la transacción: el hash tarda y no debe retener una conexión.
    const passwordHash = await hasher.hash(password);

    await db.runGlobal(async (tx) => {
      // La cuenta primero, como en el cambio de clave; luego sus sesiones.
      const account = await accounts.lock(tx, link.userId, 'update');
      if (!account?.active || !(await tokens.consume(tx, link.id))) {
        throw invalidLink();
      }
      await accounts.resetPassword(tx, link.userId, {
        passwordHash,
        name: finalName,
      });
      await tokens.invalidate(tx, link.userId);
      await sessions.revokeAll(tx, link.userId, 'password_reset');
    });
    logger.info({ requestId, userId: link.userId }, 'Password reset');
  }

  private async require(token: string): Promise<UsableLink> {
    const link = await this.deps.db.runGlobal((tx) =>
      this.deps.tokens.findUsable(tx, hashSecretToken(token)),
    );
    if (!link) throw invalidLink();
    return link;
  }
}
