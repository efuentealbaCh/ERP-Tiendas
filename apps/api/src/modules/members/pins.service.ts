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
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import {
  LoggerService,
  PasswordHasherService,
  TenantDbService,
} from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { AuditService, memberActor } from '../audit/audit.service';
import { AccountRepository } from '../auth/account.repository';
import { SessionRepository } from '../auth/session.repository';
import { BusinessAccessService } from '../businesses/business-access.service';
import { storeNotFound } from '../businesses/errors';
import { assertAssignable, canSee, memberNotFound } from './member-scope';
import {
  MembershipRepository,
  type MemberRecord,
} from './membership.repository';
import { PinRepository, type PinKey } from './pin.repository';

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

function keyOf(actor: BusinessContext, membershipId: string): PinKey {
  return {
    businessId: actor.businessId,
    storeId: actor.storeId!,
    membershipId,
  };
}

export class PinsService extends Context.Service<PinsService>()(
  '@app/api/PinsService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const hasher = yield* PasswordHasherService;
      const logger = yield* LoggerService;
      const pins = new PinRepository();
      const memberships = new MembershipRepository();
      const accounts = new AccountRepository();
      const sessions = new SessionRepository();

      /** La membresía del negocio, activa o no. */
      const requireMember = Effect.fnUntraced(function* (
        tx: Tx,
        actor: BusinessContext,
        membershipId: string,
      ): Effect.fn.Return<MemberRecord, ServiceError> {
        const id = membershipId.toLowerCase();
        const member = UUID.test(id)
          ? yield* dbEffect(() =>
              memberships.findRecord(tx, actor.businessId, id),
            )
          : null;
        if (!member) return yield* memberNotFound();
        return member;
      });

      /**
       * Fija el PIN propio en el local; también lo desbloquea. Falla con 403
       * `CURRENT_PASSWORD_INVALID` o 400 `WEAK_PIN`.
       *
       * @param actor Con la cuenta: la ruta no admite un cajero activo.
       */
      const setOwn = Effect.fn('PinsService.setOwn')(function* (
        actor: BusinessContext,
        { pin, currentPassword }: SetPinRequest,
        requestId: string,
      ): Effect.fn.Return<void, ServiceError> {
        const stored = yield* db.runGlobalEffect((tx) =>
          dbEffect(() => accounts.findPasswordHash(tx, actor.userId)),
        );
        // Los hashes van fuera de la transacción: tardan.
        if (
          !(yield* Effect.promise(() => hasher.verify(stored, currentPassword)))
        ) {
          return yield* currentPasswordInvalid();
        }
        const weakness = checkPin(pin);
        if (weakness) {
          return yield* apiError(400, 'WEAK_PIN', WEAK_PIN_MESSAGES[weakness], {
            reason: weakness,
          });
        }
        const pinHash = yield* Effect.promise(() => hasher.hash(pin));

        yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            // La clave pudo cambiar mientras se comprobaba.
            const latest = yield* dbEffect(() =>
              accounts.findPasswordHash(tx, current.userId),
            );
            if (latest !== stored) {
              return yield* currentPasswordInvalid();
            }
            const key = keyOf(current, current.membershipId);
            yield* dbEffect(() => pins.save(tx, key, pinHash));
            // Quien esté dentro con el PIN anterior tiene que ingresar con el
            // nuevo.
            yield* dbEffect(() =>
              sessions.voidCashier(
                tx,
                key.businessId,
                key.membershipId,
                key.storeId,
              ),
            );
            yield* audit.record(tx, {
              businessId: key.businessId,
              storeId: key.storeId,
              actor: memberActor(current),
              action: 'member_pin.set',
              entity: 'member_pin',
              entityId: key.membershipId,
              after: { ...key },
              requestId,
            });
          }),
        );
      });

      /**
       * Borra el PIN de alguien en el local; la persona fija uno nuevo. Sin PIN
       * no hace nada. Falla con 404 `MEMBER_NOT_FOUND` o 403 `FORBIDDEN_ROLE`.
       */
      const reset = Effect.fn('PinsService.reset')(function* (
        actor: BusinessContext,
        membershipId: string,
        requestId: string,
      ): Effect.fn.Return<void, ServiceError> {
        yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const member = yield* requireMember(tx, current, membershipId);
            if (!canSee(current, member)) return yield* memberNotFound();
            yield* assertAssignable(current, member.roles);
            const key = keyOf(current, member.membershipId);
            if (!(yield* dbEffect(() => pins.delete(tx, key)))) return;
            yield* dbEffect(() =>
              sessions.voidCashier(
                tx,
                key.businessId,
                key.membershipId,
                key.storeId,
              ),
            );
            yield* audit.record(tx, {
              businessId: key.businessId,
              storeId: key.storeId,
              actor: memberActor(current),
              action: 'member_pin.reset',
              entity: 'member_pin',
              entityId: key.membershipId,
              after: { ...key },
              requestId,
            });
          }),
        );
      });

      /** Quienes pueden entrar como cajero en el local. */
      const candidates = Effect.fn('PinsService.candidates')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<CashierCandidate[], ServiceError> {
        return yield* db.runEffect(actor.businessId, (tx) =>
          dbEffect(() =>
            pins.listCandidates(tx, actor.businessId, actor.storeId!),
          ),
        );
      });

      /**
       * Lo firma quien abrió la sesión: responde por el dispositivo. Sin el
       * local de un cajero activo, porque no es un cambio hecho con su PIN.
       */
      const auditLock = (
        tx: Tx,
        opener: BusinessContext,
        key: PinKey,
        requestId: string,
      ) =>
        audit.record(tx, {
          businessId: key.businessId,
          storeId: key.storeId,
          actor: memberActor({
            userId: opener.userId,
            actorName: opener.actorName,
          }),
          action: 'member_pin.locked',
          entity: 'member_pin',
          entityId: key.membershipId,
          after: { locked: true },
          requestId,
        });

      /**
       * Cambia el cajero de la sesión. El negocio y la fila del PIN quedan
       * bloqueados, así ningún intento simultáneo se salta la cuenta. Falla con
       * 404 `MEMBER_NOT_FOUND`, 409 `PIN_NOT_SET`, 423 `PIN_LOCKED`, 403
       * `INVALID_PIN`, o 404 `STORE_NOT_FOUND` si la sesión quedó atada a otro
       * local.
       */
      const switchCashier = Effect.fn('PinsService.switchCashier')(function* (
        actor: BusinessContext,
        { membershipId, pin }: SwitchCashierRequest,
        requestId: string,
      ): Effect.fn.Return<SwitchCashierResponse, ServiceError> {
        const { sessionId } = actor.session;

        // Un PIN equivocado devuelve el resultado en vez de fallar: la cuenta
        // de fallos tiene que quedar guardada.
        const outcome = yield* access.write(actor, (tx, current) =>
          Effect.gen(function* (): Effect.fn.Return<
            SwitchOutcome,
            ServiceError
          > {
            const member = yield* requireMember(tx, current, membershipId);
            const storeId = current.storeId!;
            const account = yield* dbEffect(() =>
              accounts.findById(tx, member.userId),
            );
            const hasAccess =
              member.storeIds.length === 0 || member.storeIds.includes(storeId);
            if (!member.active || !account?.active || !hasAccess) {
              return yield* memberNotFound();
            }
            const key = keyOf(current, member.membershipId);
            const stored = yield* dbEffect(() => pins.lock(tx, key));
            if (!stored) {
              return yield* apiError(
                409,
                'PIN_NOT_SET',
                'Esa persona todavía no tiene un PIN en este local.',
              );
            }
            if (stored.locked) return yield* pinLocked();

            if (
              !(yield* Effect.promise(() => hasher.verify(stored.pinHash, pin)))
            ) {
              const attempts = stored.failedAttempts + 1;
              const locked = attempts >= PIN_MAX_ATTEMPTS;
              yield* dbEffect(() =>
                pins.setAttempts(tx, key, attempts, locked),
              );
              if (locked) yield* auditLock(tx, current, key, requestId);
              return { attemptsLeft: PIN_MAX_ATTEMPTS - attempts };
            }

            yield* dbEffect(() => pins.setAttempts(tx, key, 0, false));
            const since = yield* dbEffect(() =>
              sessions.setCashier(tx, sessionId, key),
            );
            if (!since) return yield* storeNotFound();
            return {
              cashier: {
                ...key,
                name: account.name,
                roles: member.roles,
                storeIds: member.storeIds,
                since: since.toISOString(),
                valid: true,
              },
            };
          }),
        );

        const log = {
          requestId,
          userId: actor.session.userId,
          businessId: actor.businessId,
        };
        if ('attemptsLeft' in outcome) {
          const { attemptsLeft } = outcome;
          logger.info({ ...log, attemptsLeft }, 'Cashier PIN rejected');
          if (attemptsLeft <= 0) return yield* pinLocked();
          return yield* apiError(403, 'INVALID_PIN', 'El PIN no es correcto.', {
            attemptsLeft,
          });
        }
        const { cashier } = outcome;
        logger.info(
          { ...log, membershipId: cashier.membershipId },
          'Cashier switched',
        );
        return cashier;
      });

      return { setOwn, reset, candidates, switchCashier };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
