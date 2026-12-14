/**
 * Los operadores de la plataforma, para los comandos `platform:create` y
 * `business:create` (diseño de la fase 1, sección 7.1). Va con `PlatformDb`.
 */
import type { EmailDelivery } from '@app/types';
import { Context, Data, Effect, Layer } from 'effect';
import {
  AppConfigService,
  EmailSenderService,
  PlatformDbService,
} from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { AuditService } from '../audit/audit.service';
import { AccountRepository } from '../auth/account.repository';
import { accountSetupEmail } from '../auth/one-time-link';
import { OneTimeTokenRepository } from '../auth/one-time-token.repository';
import { createSecretToken } from '../auth/secret-token';
import { platformActor } from './platform.service';

/** Nombre mientras la persona no activa su cuenta y pone el suyo. */
export const PROVISIONAL_OPERATOR_NAME = 'Operador';

/** Un problema que se le explica a quien ejecuta el comando, sin datos. */
export class OperatorError extends Data.TaggedError('OperatorError')<{
  readonly message: string;
}> {}

export interface GrantedOperator {
  readonly userId: string;
  /** `false` si ya era operador. */
  readonly granted: boolean;
  /** `null` si la cuenta ya tiene clave: no necesita activarse. */
  readonly delivery: EmailDelivery | null;
}

export class OperatorsService extends Context.Service<OperatorsService>()(
  '@app/api/OperatorsService',
  {
    make: Effect.gen(function* () {
      const db = yield* PlatformDbService;
      const audit = yield* AuditService;
      const emails = yield* EmailSenderService;
      const { appUrl } = yield* AppConfigService;
      const accounts = new AccountRepository();
      const tokens = new OneTimeTokenRepository();

      /**
       * Hace operador a la persona de ese correo, creando la cuenta si no
       * existe. A quien no tiene clave le envía un enlace para activarla.
       * Repetirlo no duplica nada: queda un solo enlace vigente. Falla con
       * `OperatorError` si la cuenta está desactivada.
       *
       * @param email Ya normalizado y válido.
       */
      const grant = Effect.fn('OperatorsService.grant')(function* (
        email: string,
      ): Effect.fn.Return<GrantedOperator, ServiceError | OperatorError> {
        const result = yield* db.runEffect((tx) =>
          Effect.gen(function* () {
            const found = yield* dbEffect(() =>
              accounts.findByEmail(tx, email),
            );
            // Bloqueada: dos ejecuciones no dejan dos enlaces vigentes.
            const account = found
              ? yield* dbEffect(() => accounts.lock(tx, found.id, 'update'))
              : null;
            if (account && !account.active) {
              return yield* new OperatorError({
                message: 'Esa cuenta está desactivada.',
              });
            }
            const userId =
              account?.id ??
              (yield* dbEffect(() =>
                accounts.createOperator(tx, email, PROVISIONAL_OPERATOR_NAME),
              ));
            const granted = !account?.isPlatformAdmin;
            if (account && granted) {
              yield* dbEffect(() => accounts.grantPlatformAdmin(tx, userId));
            }
            if (granted) {
              yield* audit.record(tx, {
                businessId: null,
                actor: platformActor(null),
                action: 'platform.admin_granted',
                entity: 'user',
                entityId: userId,
                after: { isPlatformAdmin: true },
              });
            }
            if (account?.hasPassword) return { userId, granted, link: null };
            yield* dbEffect(() =>
              tokens.invalidate(tx, userId, 'account_setup'),
            );
            const { token, hash } = createSecretToken();
            const row = yield* dbEffect(() =>
              tokens.insert(tx, userId, 'account_setup', hash),
            );
            return { userId, granted, link: { ...row, token } };
          }),
        );
        const { userId, granted, link } = result;
        return {
          userId,
          granted,
          delivery: link
            ? yield* Effect.promise(() =>
                emails.send(accountSetupEmail(appUrl, email, link)),
              )
            : null,
        };
      });

      /**
       * El operador que firma un alta hecha por comando. Falla con
       * `OperatorError` si no se puede elegir uno; el mensaje no repite el
       * correo.
       *
       * @param email El de `--operator`, ya normalizado; sin él vale el único
       * operador activo.
       */
      const resolve = Effect.fn('OperatorsService.resolve')(function* (
        email: string | null,
      ): Effect.fn.Return<string, ServiceError | OperatorError> {
        const operators = yield* db.runEffect((tx) =>
          dbEffect(() => accounts.listActiveOperators(tx)),
        );
        const reject = (message: string) => new OperatorError({ message });
        if (email !== null) {
          const chosen = operators.find((operator) => operator.email === email);
          if (!chosen) {
            return yield* reject(
              'El correo de --operator no es un operador activo.',
            );
          }
          return chosen.id;
        }
        const [only, ...others] = operators;
        if (!only) {
          return yield* reject(
            'No hay ningún operador activo. Créalo con pnpm platform:create <email>.',
          );
        }
        if (others.length > 0) {
          return yield* reject(
            'Hay varios operadores activos. Indica cuál con --operator <email>.',
          );
        }
        return only.id;
      });

      return { grant, resolve };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
