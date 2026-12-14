/**
 * El equipo de un negocio (diseño de la fase 1, secciones 7.5 y 9.3): verlo y
 * cambiar roles, locales y estado. Los cambios corren con el negocio bloqueado
 * (`BusinessAccessService.write`), así dos simultáneos no pueden dejarlo sin
 * dueño ni usar un permiso que ya se quitó.
 */
import {
  ROLES,
  type AuditAction,
  type MemberDto,
  type UpdateMemberRequest,
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { AuditService, memberActor } from '../audit/audit.service';
import { SessionRepository } from '../auth/session.repository';
import { BusinessAccessService } from '../businesses/business-access.service';
import { StoreRepository } from '../stores/store.repository';
import {
  assertAssignable,
  assertStores,
  canSee,
  forbiddenRole,
  memberNotFound,
  staysWithin,
} from './member-scope';
import {
  MembershipRepository,
  type MemberRecord,
} from './membership.repository';
import { PinRepository, type MemberPin } from './pin.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item) => b.includes(item));
}

function updateAction(before: boolean, after: boolean): AuditAction {
  if (before === after) return 'member.updated';
  return after ? 'member.reactivated' : 'member.deactivated';
}

/** Con los PIN de los locales a los que llega quien consulta. */
function toDto(
  actor: BusinessContext,
  member: MemberRecord,
  pins: readonly MemberPin[],
): MemberDto {
  return {
    membershipId: member.membershipId,
    userId: member.userId,
    name: member.name,
    email: member.email,
    roles: member.roles,
    storeIds: member.storeIds,
    active: member.active,
    revision: member.revision,
    isSelf: member.membershipId === actor.membershipId,
    pins: pins
      .filter(
        (pin) =>
          pin.membershipId === member.membershipId &&
          (actor.storeIds.length === 0 || actor.storeIds.includes(pin.storeId)),
      )
      .map(({ storeId, locked }) => ({ storeId, locked })),
  };
}

export class MembersService extends Context.Service<MembersService>()(
  '@app/api/MembersService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const memberships = new MembershipRepository();
      const pins = new PinRepository();
      const stores = new StoreRepository();
      const sessions = new SessionRepository();

      /** El equipo que la persona puede ver, activo o no. */
      const list = Effect.fn('MembersService.list')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<MemberDto[], ServiceError> {
        const { businessId } = actor;
        return yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            const records = yield* dbEffect(() =>
              memberships.listRecords(tx, businessId),
            );
            const allPins = yield* dbEffect(() =>
              pins.listByBusiness(tx, businessId),
            );
            return records
              .filter((member) => canSee(actor, member))
              .map((member) => toDto(actor, member, allPins));
          }),
        );
      });

      const requireVisible = Effect.fnUntraced(function* (
        tx: Tx,
        actor: BusinessContext,
        membershipId: string,
      ): Effect.fn.Return<MemberRecord, ServiceError> {
        const member = UUID.test(membershipId)
          ? yield* dbEffect(() =>
              memberships.findRecord(tx, actor.businessId, membershipId),
            )
          : null;
        if (!member || !canSee(actor, member)) return yield* memberNotFound();
        return member;
      });

      /**
       * Falla con 403 `MEMBER_SELF_CHANGE` o `FORBIDDEN_ROLE`, 404
       * `MEMBER_NOT_FOUND` o `STORE_NOT_FOUND`, o 409 `MEMBER_CHANGED` o
       * `LAST_OWNER`.
       */
      const update = Effect.fn('MembersService.update')(function* (
        actor: BusinessContext,
        membershipId: string,
        changes: UpdateMemberRequest,
        requestId: string,
      ): Effect.fn.Return<MemberDto, ServiceError> {
        const id = membershipId.toLowerCase();
        const roles =
          changes.roles &&
          ROLES.filter((role) => changes.roles!.includes(role));
        const storeIds =
          changes.storeIds &&
          [
            ...new Set(changes.storeIds.map((store) => store.toLowerCase())),
          ].sort();

        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId } = current;
            if (id === current.membershipId) {
              return yield* apiError(
                403,
                'MEMBER_SELF_CHANGE',
                'No puedes cambiar tus propios roles, locales ni estado.',
              );
            }
            const member = yield* requireVisible(tx, current, id);
            // Roles y estado valen en todos sus locales: quien está limitado
            // solo gestiona a quien no sale de los suyos.
            yield* assertAssignable(current, member.roles);
            if (!staysWithin(current, member.storeIds)) {
              return yield* forbiddenRole();
            }

            const changed = apiError(
              409,
              'MEMBER_CHANGED',
              'Otra persona cambió a este miembro. Vuelve a cargarlo.',
              { currentRevision: member.revision },
            );
            if (member.revision !== changes.revision) return yield* changed;

            const next = {
              roles: roles ?? member.roles,
              storeIds: storeIds ?? member.storeIds,
              active: changes.active ?? member.active,
            };
            const newStores = !sameList(next.storeIds, member.storeIds);
            const allPins = dbEffect(() => pins.listByBusiness(tx, businessId));
            if (
              sameList(next.roles, member.roles) &&
              !newStores &&
              next.active === member.active
            ) {
              return toDto(current, member, yield* allPins);
            }
            yield* assertAssignable(current, next.roles);
            if (newStores) {
              yield* assertStores(stores, tx, current, next.storeIds);
            }

            const saved = yield* dbEffect(() =>
              memberships.update(tx, businessId, id, {
                ...next,
                revision: member.revision,
              }),
            );
            if (!saved) return yield* changed;
            // Se cuenta con el cambio ya hecho y el negocio bloqueado.
            const owners = yield* dbEffect(() =>
              memberships.countActiveOwners(tx, businessId),
            );
            if (owners < 1) {
              return yield* apiError(
                409,
                'LAST_OWNER',
                'El negocio necesita al menos un dueño activo.',
              );
            }
            if (member.active && !next.active) {
              yield* dbEffect(() => sessions.voidCashier(tx, businessId, id));
            }
            yield* audit.record(tx, {
              businessId,
              actor: memberActor(current),
              action: updateAction(member.active, next.active),
              entity: 'membership',
              entityId: id,
              before: {
                roles: member.roles,
                storeIds: member.storeIds,
                active: member.active,
              },
              after: { ...next },
              requestId,
            });
            return toDto(
              current,
              { ...member, ...next, revision: member.revision + 1 },
              yield* allPins,
            );
          }),
        );
      });

      return { list, update };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
