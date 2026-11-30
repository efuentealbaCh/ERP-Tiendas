/**
 * PIN y cambio de cajero (diseño de la fase 1, secciones 7.4 y 9.3, decisiones
 * D5 y D6). El PIN solo sirve para cambiar de cajero. Nunca se registran PIN,
 * claves ni sus hashes, ni en el log ni en la auditoría.
 */
import {
  PIN_MAX_ATTEMPTS,
  type CashierCandidate,
  type SetPinRequest,
  type SwitchCashierRequest,
  type SwitchCashierResponse,
} from '@app/types';
import { checkPin } from '@app/utils';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import type { Logger } from '../../infra/logger/logger';
import { memberActor, type AuditService } from '../audit/audit.service';
import type { AccountRepository } from '../auth/account.repository';
import type { PasswordHasher } from '../auth/password';
import type { SessionRepository } from '../auth/session.repository';
import type { BusinessAccessService } from '../businesses/business-access.service';
import { storeNotFound } from '../businesses/errors';
import { assertAssignable, canSee, memberNotFound } from './member-scope';
import type {
  MemberRecord,
  MembershipRepository,
} from './membership.repository';
import type { PinKey, PinRepository } from './pin.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const WEAK_PIN_MESSAGES = {
  format: 'El PIN debe tener de 4 a 6 números.',
  trivial: 'Ese PIN es muy fácil de adivinar. Elige otro.',
} as const;

function currentPasswordInvalid() {
  return apiError(
    403,
    'CURRENT_PASSWORD_INVALID',
    'La clave actual no es correcta.',
  );
}

function pinLocked() {
  return apiError(
    423,
    'PIN_LOCKED',
    'El PIN está bloqueado. Pide que lo restablezcan o crea uno nuevo desde tu cuenta.',
    { lockedUntil: null },
  );
}

/** Lo que dejó guardado un intento de cambio de cajero. */
type SwitchOutcome =
  | { readonly attemptsLeft: number }
  | { readonly cashier: SwitchCashierResponse };

export interface PinsDependencies {
  readonly db: TenantDb;
  readonly access: Pick<BusinessAccessService, 'write'>;
  readonly pins: PinRepository;
  readonly memberships: Pick<MembershipRepository, 'findRecord'>;
  readonly accounts: Pick<AccountRepository, 'findById'>;
  readonly sessions: Pick<SessionRepository, 'setCashier' | 'voidCashier'>;
  readonly hasher: PasswordHasher;
  readonly audit: Pick<AuditService, 'record'>;
  readonly logger: Logger;
}

export class PinsService {
  constructor(private readonly deps: PinsDependencies) {}

  /**
   * Fija el PIN propio en el local; también lo desbloquea.
   *
   * @param actor Con la cuenta: la ruta no admite un cajero activo.
   * @throws {ApiError} 403 `CURRENT_PASSWORD_INVALID` o 400 `WEAK_PIN`.
   */
  async setOwn(
    actor: BusinessContext,
    { pin, currentPassword }: SetPinRequest,
    requestId: string,
  ): Promise<void> {
    const { db, access, pins, accounts, hasher, audit, sessions } = this.deps;
    const account = await db.runGlobal((tx) =>
      accounts.findById(tx, actor.userId),
    );
    const stored = account?.passwordHash ?? null;
    // Los hashes van fuera de la transacción: tardan.
    if (!(await hasher.verify(stored, currentPassword))) {
      throw currentPasswordInvalid();
    }
    const weakness = checkPin(pin);
    if (weakness) {
      throw apiError(400, 'WEAK_PIN', WEAK_PIN_MESSAGES[weakness], {
        reason: weakness,
      });
    }
    const pinHash = await hasher.hash(pin);

    await access.write(actor, async (tx, current) => {
      // La clave pudo cambiar mientras se comprobaba.
      const latest = await accounts.findById(tx, current.userId);
      if (latest?.passwordHash !== stored) throw currentPasswordInvalid();
      const key = this.keyOf(current, current.membershipId);
      await pins.save(tx, key, pinHash);
      // Quien esté dentro con el PIN anterior tiene que ingresar con el nuevo.
      await sessions.voidCashier(
        tx,
        key.businessId,
        key.membershipId,
        key.storeId,
      );
      await audit.record(tx, {
        businessId: key.businessId,
        storeId: key.storeId,
        actor: memberActor(current),
        action: 'member_pin.set',
        entity: 'member_pin',
        entityId: key.membershipId,
        after: { ...key },
        requestId,
      });
    });
  }

  /**
   * Borra el PIN de alguien en el local; la persona fija uno nuevo. Sin PIN no
   * hay nada que registrar.
   *
   * @throws {ApiError} 404 `MEMBER_NOT_FOUND` o 403 `FORBIDDEN_ROLE` (un
   * administrador con el PIN de un dueño).
   */
  async reset(
    actor: BusinessContext,
    membershipId: string,
    requestId: string,
  ): Promise<void> {
    const { access, pins, audit, sessions } = this.deps;
    await access.write(actor, async (tx, current) => {
      const member = await this.requireMember(tx, current, membershipId);
      if (!canSee(current, member)) throw memberNotFound();
      assertAssignable(current, member.roles);
      const key = this.keyOf(current, member.membershipId);
      if (!(await pins.delete(tx, key))) return;
      await sessions.voidCashier(
        tx,
        key.businessId,
        key.membershipId,
        key.storeId,
      );
      await audit.record(tx, {
        businessId: key.businessId,
        storeId: key.storeId,
        actor: memberActor(current),
        action: 'member_pin.reset',
        entity: 'member_pin',
        entityId: key.membershipId,
        after: { ...key },
        requestId,
      });
    });
  }

  /** Quienes pueden entrar como cajero en el local. */
  async candidates(actor: BusinessContext): Promise<CashierCandidate[]> {
    const { db, pins } = this.deps;
    return db.run(actor.businessId, (tx) =>
      pins.listCandidates(tx, actor.businessId, actor.storeId!),
    );
  }

  /**
   * Cambia el cajero de la sesión. El negocio y la fila del PIN quedan
   * bloqueados, así ningún intento simultáneo se salta la cuenta.
   *
   * @throws {ApiError} 404 `MEMBER_NOT_FOUND`, 409 `PIN_NOT_SET`, 423
   * `PIN_LOCKED`, 403 `INVALID_PIN`, o 404 `STORE_NOT_FOUND` si la sesión quedó
   * atada a otro local.
   */
  async switchCashier(
    actor: BusinessContext,
    { membershipId, pin }: SwitchCashierRequest,
    requestId: string,
  ): Promise<SwitchCashierResponse> {
    const { access, pins, accounts, sessions, hasher, logger } = this.deps;
    const { sessionId } = actor.session;

    // Un PIN equivocado devuelve el resultado en vez de lanzar: la cuenta de
    // fallos tiene que quedar guardada.
    const outcome = await access.write<SwitchOutcome>(
      actor,
      async (tx, current) => {
        const member = await this.requireMember(tx, current, membershipId);
        const storeId = current.storeId!;
        const account = await accounts.findById(tx, member.userId);
        const hasAccess =
          member.storeIds.length === 0 || member.storeIds.includes(storeId);
        if (!member.active || !account?.active || !hasAccess) {
          throw memberNotFound();
        }
        const key = this.keyOf(current, member.membershipId);
        const stored = await pins.lock(tx, key);
        if (!stored) {
          throw apiError(
            409,
            'PIN_NOT_SET',
            'Esa persona todavía no tiene un PIN en este local.',
          );
        }
        if (stored.locked) throw pinLocked();

        if (!(await hasher.verify(stored.pinHash, pin))) {
          const attempts = stored.failedAttempts + 1;
          const locked = attempts >= PIN_MAX_ATTEMPTS;
          await pins.setAttempts(tx, key, attempts, locked);
          if (locked) await this.auditLock(tx, current, key, requestId);
          return { attemptsLeft: PIN_MAX_ATTEMPTS - attempts };
        }

        await pins.setAttempts(tx, key, 0, false);
        const since = await sessions.setCashier(tx, sessionId, key);
        if (!since) throw storeNotFound();
        return {
          cashier: {
            ...key,
            name: account.name,
            roles: member.roles,
            since: since.toISOString(),
            valid: true,
          },
        };
      },
    );

    const log = {
      requestId,
      userId: actor.session.userId,
      businessId: actor.businessId,
    };
    if ('attemptsLeft' in outcome) {
      const { attemptsLeft } = outcome;
      logger.info({ ...log, attemptsLeft }, 'Cashier PIN rejected');
      if (attemptsLeft <= 0) throw pinLocked();
      throw apiError(403, 'INVALID_PIN', 'El PIN no es correcto.', {
        attemptsLeft,
      });
    }
    const { cashier } = outcome;
    logger.info(
      { ...log, membershipId: cashier.membershipId },
      'Cashier switched',
    );
    return cashier;
  }

  /** Lo firma quien abrió la sesión: es quien responde por el dispositivo. */
  private async auditLock(
    tx: Tx,
    opener: BusinessContext,
    key: PinKey,
    requestId: string,
  ): Promise<void> {
    await this.deps.audit.record(tx, {
      businessId: key.businessId,
      storeId: key.storeId,
      actor: memberActor(opener),
      action: 'member_pin.locked',
      entity: 'member_pin',
      entityId: key.membershipId,
      after: { locked: true },
      requestId,
    });
  }

  private keyOf(actor: BusinessContext, membershipId: string): PinKey {
    return {
      businessId: actor.businessId,
      storeId: actor.storeId!,
      membershipId,
    };
  }

  /** La membresía del negocio, activa o no. */
  private async requireMember(
    tx: Tx,
    actor: BusinessContext,
    membershipId: string,
  ): Promise<MemberRecord> {
    const id = membershipId.toLowerCase();
    const member = UUID.test(id)
      ? await this.deps.memberships.findRecord(tx, actor.businessId, id)
      : null;
    if (!member) throw memberNotFound();
    return member;
  }
}
