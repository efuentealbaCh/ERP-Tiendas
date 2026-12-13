/**
 * Recuperación de clave y activación de operadores (diseño de la fase 1, sección
 * 7.3). No son hechos de un negocio: quedan en el log con el id de la persona.
 * Nunca se registran claves, tokens, enlaces ni correos.
 */
import type {
  PasswordResetConfirmRequest,
  PasswordResetPreviewResponse,
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError, apiTry } from '../../http/api-error';
import { normalizeEmail } from '../../http/email';
import {
  AppConfigService,
  EmailSenderService,
  LoggerService,
  PasswordHasherService,
  TenantDbService,
} from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import { originalError, type ServiceError } from '../../infra/effect';
import { AccountRepository } from './account.repository';
import { passwordResetEmail } from './one-time-link';
import {
  OneTimeTokenRepository,
  type UsableLink,
} from './one-time-token.repository';
import { assertStrongPassword } from './password';
import { SessionRepository } from './session.repository';
import { createSecretToken, hashSecretToken } from './secret-token';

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

export class PasswordResetService extends Context.Service<PasswordResetService>()(
  '@app/api/PasswordResetService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const hasher = yield* PasswordHasherService;
      const emails = yield* EmailSenderService;
      const { appUrl } = yield* AppConfigService;
      const logger = yield* LoggerService;
      const accounts = new AccountRepository();
      const sessions = new SessionRepository();
      const tokens = new OneTimeTokenRepository();

      const requireLink = Effect.fnUntraced(function* (
        token: string,
      ): Effect.fn.Return<UsableLink, ServiceError> {
        const link = yield* db.runGlobalEffect((tx) =>
          dbEffect(() => tokens.findUsable(tx, hashSecretToken(token))),
        );
        if (!link) return yield* invalidLink();
        return link;
      });

      const sendLink = Effect.fnUntraced(function* (
        email: string,
        requestId: string,
      ) {
        const issued = yield* db.runGlobalEffect((tx) =>
          Effect.gen(function* () {
            const found = yield* dbEffect(() =>
              accounts.findByEmail(tx, normalizeEmail(email)),
            );
            if (!found) return null;
            // Con la cuenta bloqueada, dos pedidos no dejan dos enlaces
            // vigentes.
            const account = yield* dbEffect(() =>
              accounts.lock(tx, found.id, 'update'),
            );
            if (!account?.active) return null;
            yield* dbEffect(() =>
              tokens.invalidate(tx, account.id, 'password_reset'),
            );
            const { token, hash } = createSecretToken();
            const row = yield* dbEffect(() =>
              tokens.insert(tx, account.id, 'password_reset', hash),
            );
            return { account, link: { ...row, token } };
          }),
        );
        if (!issued) return;
        const delivery = yield* Effect.promise(() =>
          emails.send(passwordResetEmail(appUrl, issued.account, issued.link)),
        );
        logger.info(
          { requestId, userId: issued.account.id, delivery },
          'Password reset requested',
        );
      });

      /**
       * Si la cuenta existe y está activa, deja sin efecto los enlaces
       * anteriores y envía uno nuevo. Quien llama ya respondió, así que nunca
       * falla: ni la respuesta ni su demora dicen si la cuenta existe.
       */
      const request = (email: string, requestId: string): Effect.Effect<void> =>
        sendLink(email, requestId).pipe(
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              logger.error(
                { err: originalError(cause), requestId },
                'Password reset request failed',
              );
            }),
          ),
        );

      /** Falla con 410 `RESET_LINK_INVALID`. */
      const preview = Effect.fn('PasswordResetService.preview')(function* (
        token: string,
      ): Effect.fn.Return<PasswordResetPreviewResponse, ServiceError> {
        const link = yield* requireLink(token);
        return {
          purpose: link.purpose,
          email: link.email,
          nameRequired: needsName(link),
          expiresAt: link.expiresAt.toISOString(),
        };
      });

      /**
       * Fija la clave, usa el enlace y revoca todas las sesiones de la persona,
       * que vuelve a ingresar. Los demás enlaces de la cuenta dejan de servir.
       * Falla con 410 `RESET_LINK_INVALID`, 400 `WEAK_PASSWORD` o
       * `VALIDATION_FAILED` si falta el nombre.
       */
      const confirm = Effect.fn('PasswordResetService.confirm')(function* (
        { token, password, name }: PasswordResetConfirmRequest,
        requestId: string,
      ): Effect.fn.Return<void, ServiceError> {
        const link = yield* requireLink(token);
        const required = needsName(link);
        if (required && !name) {
          return yield* apiError(
            400,
            'VALIDATION_FAILED',
            'Revisa los datos enviados.',
            { fields: [{ path: 'name', message: 'Es obligatorio.' }] },
          );
        }
        const finalName = required ? name! : link.name;
        yield* apiTry(() =>
          assertStrongPassword(password, {
            email: link.email,
            name: finalName,
          }),
        );
        // Fuera de la transacción: el hash tarda y no debe retener una
        // conexión.
        const passwordHash = yield* Effect.promise(() => hasher.hash(password));

        yield* db.runGlobalEffect((tx) =>
          Effect.gen(function* () {
            // La cuenta primero, como en el cambio de clave; luego sus
            // sesiones.
            const account = yield* dbEffect(() =>
              accounts.lock(tx, link.userId, 'update'),
            );
            if (
              !account?.active ||
              !(yield* dbEffect(() => tokens.consume(tx, link.id)))
            ) {
              return yield* invalidLink();
            }
            yield* dbEffect(() =>
              accounts.resetPassword(tx, link.userId, {
                passwordHash,
                name: finalName,
              }),
            );
            yield* dbEffect(() => tokens.invalidate(tx, link.userId));
            yield* dbEffect(() =>
              sessions.revokeAll(tx, link.userId, 'password_reset'),
            );
          }),
        );
        logger.info({ requestId, userId: link.userId }, 'Password reset');
      });

      return { request, preview, confirm };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
