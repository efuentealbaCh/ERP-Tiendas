/**
 * Los operadores de la plataforma, para los comandos `platform:create` y
 * `business:create` (diseño de la fase 1, sección 7.1). Va con `PlatformDb`.
 */
import type { EmailDelivery } from '@app/types';
import type { PlatformDb } from '../../infra/database/tenant-db';
import type { EmailSender } from '../../infra/queue/email-queue';
import type { AuditService } from '../audit/audit.service';
import type { AccountRepository } from '../auth/account.repository';
import { accountSetupEmail } from '../auth/one-time-link';
import type { OneTimeTokenRepository } from '../auth/one-time-token.repository';
import { createSecretToken } from '../auth/tokens';
import { platformActor } from './platform.service';

/** Nombre mientras la persona no activa su cuenta y pone el suyo. */
export const PROVISIONAL_OPERATOR_NAME = 'Operador';

/** Un problema que se le explica a quien ejecuta el comando, sin datos. */
export class OperatorError extends Error {
  override readonly name = 'OperatorError';
}

export interface OperatorsDependencies {
  readonly db: PlatformDb;
  readonly accounts: AccountRepository;
  readonly tokens: OneTimeTokenRepository;
  readonly audit: Pick<AuditService, 'record'>;
  readonly emails: EmailSender;
  readonly appUrl: string;
}

export interface GrantedOperator {
  readonly userId: string;
  /** `false` si ya era operador. */
  readonly granted: boolean;
  /** `null` si la cuenta ya tiene clave: no necesita activarse. */
  readonly delivery: EmailDelivery | null;
}

export class OperatorsService {
  constructor(private readonly deps: OperatorsDependencies) {}

  /**
   * Hace operador a la persona de ese correo, creando la cuenta si no existe. A
   * quien no tiene clave le envía un enlace para activarla. Repetirlo no duplica
   * nada: queda un solo enlace vigente.
   *
   * @param email Ya normalizado y válido.
   * @throws {OperatorError} Si la cuenta está desactivada.
   */
  async grant(email: string): Promise<GrantedOperator> {
    const { db, accounts, tokens, audit, emails, appUrl } = this.deps;
    const result = await db.run(async (tx) => {
      const found = await accounts.findByEmail(tx, email);
      // Bloqueada: dos ejecuciones no dejan dos enlaces vigentes.
      const account = found
        ? await accounts.lock(tx, found.id, 'update')
        : null;
      if (account && !account.active) {
        throw new OperatorError('Esa cuenta está desactivada.');
      }
      const userId =
        account?.id ??
        (await accounts.createOperator(tx, email, PROVISIONAL_OPERATOR_NAME));
      const granted = !account?.isPlatformAdmin;
      if (account && granted) await accounts.grantPlatformAdmin(tx, userId);
      if (granted) {
        await audit.record(tx, {
          businessId: null,
          actor: platformActor(null),
          action: 'platform.admin_granted',
          entity: 'user',
          entityId: userId,
          after: { isPlatformAdmin: true },
        });
      }
      if (account?.passwordHash) return { userId, granted, link: null };
      await tokens.invalidate(tx, userId, 'account_setup');
      const { token, hash } = createSecretToken();
      const row = await tokens.insert(tx, userId, 'account_setup', hash);
      return { userId, granted, link: { ...row, token } };
    });
    const { userId, granted, link } = result;
    return {
      userId,
      granted,
      delivery: link
        ? await emails.send(accountSetupEmail(appUrl, email, link))
        : null,
    };
  }

  /**
   * El operador que firma un alta hecha por comando.
   *
   * @param email El de `--operator`, ya normalizado; sin él vale el único
   * operador activo.
   * @throws {OperatorError} Si no se puede elegir uno. El mensaje no repite el
   * correo.
   */
  async resolve(email: string | null): Promise<string> {
    const { db, accounts } = this.deps;
    const operators = await db.run((tx) => accounts.listActiveOperators(tx));
    if (email !== null) {
      const chosen = operators.find((operator) => operator.email === email);
      if (!chosen) {
        throw new OperatorError(
          'El correo de --operator no es un operador activo.',
        );
      }
      return chosen.id;
    }
    const [only, ...others] = operators;
    if (!only) {
      throw new OperatorError(
        'No hay ningún operador activo. Créalo con pnpm platform:create <email>.',
      );
    }
    if (others.length > 0) {
      throw new OperatorError(
        'Hay varios operadores activos. Indica cuál con --operator <email>.',
      );
    }
    return only.id;
  }
}
