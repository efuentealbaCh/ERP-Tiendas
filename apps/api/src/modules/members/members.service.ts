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
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import { memberActor, type AuditService } from '../audit/audit.service';
import type { SessionRepository } from '../auth/session.repository';
import type { BusinessAccessService } from '../businesses/business-access.service';
import { storeNotFound } from '../businesses/errors';
import type { StoreRepository } from '../stores/store.repository';
import {
  assertAssignable,
  canSee,
  forbiddenRole,
  memberNotFound,
  staysWithin,
} from './member-scope';
import type {
  MemberRecord,
  MembershipRepository,
} from './membership.repository';
import type { MemberPin, PinRepository } from './pin.repository';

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

export interface MembersDependencies {
  readonly db: TenantDb;
  readonly access: Pick<BusinessAccessService, 'write'>;
  readonly memberships: MembershipRepository;
  readonly pins: Pick<PinRepository, 'listByBusiness'>;
  readonly stores: Pick<StoreRepository, 'list'>;
  readonly sessions: Pick<SessionRepository, 'voidCashier'>;
  readonly audit: Pick<AuditService, 'record'>;
}

export class MembersService {
  constructor(private readonly deps: MembersDependencies) {}

  /** El equipo que la persona puede ver, activo o no. */
  async list(actor: BusinessContext): Promise<MemberDto[]> {
    const { db, memberships, pins } = this.deps;
    const { businessId } = actor;
    return db.run(businessId, async (tx) => {
      const records = await memberships.listRecords(tx, businessId);
      const allPins = await pins.listByBusiness(tx, businessId);
      return records
        .filter((member) => canSee(actor, member))
        .map((member) => toDto(actor, member, allPins));
    });
  }

  /**
   * @throws {ApiError} 403 `MEMBER_SELF_CHANGE` o `FORBIDDEN_ROLE`, 404
   * `MEMBER_NOT_FOUND` o `STORE_NOT_FOUND`, o 409 `MEMBER_CHANGED` o
   * `LAST_OWNER`.
   */
  async update(
    actor: BusinessContext,
    membershipId: string,
    changes: UpdateMemberRequest,
    requestId: string,
  ): Promise<MemberDto> {
    const { access, memberships, pins, sessions, audit } = this.deps;
    const id = membershipId.toLowerCase();
    const roles =
      changes.roles && ROLES.filter((role) => changes.roles!.includes(role));
    const storeIds =
      changes.storeIds &&
      [...new Set(changes.storeIds.map((store) => store.toLowerCase()))].sort();

    return access.write(actor, async (tx, current) => {
      const { businessId } = current;
      if (id === current.membershipId) {
        throw apiError(
          403,
          'MEMBER_SELF_CHANGE',
          'No puedes cambiar tus propios roles, locales ni estado.',
        );
      }
      const member = await this.requireVisible(tx, current, id);
      // Roles y estado valen en todos sus locales: quien está limitado solo
      // gestiona a quien no sale de los suyos.
      assertAssignable(current, member.roles);
      if (!staysWithin(current, member.storeIds)) throw forbiddenRole();

      const changed = () =>
        apiError(
          409,
          'MEMBER_CHANGED',
          'Otra persona cambió a este miembro. Vuelve a cargarlo.',
          { currentRevision: member.revision },
        );
      if (member.revision !== changes.revision) throw changed();

      const next = {
        roles: roles ?? member.roles,
        storeIds: storeIds ?? member.storeIds,
        active: changes.active ?? member.active,
      };
      const newStores = !sameList(next.storeIds, member.storeIds);
      const allPins = () => pins.listByBusiness(tx, businessId);
      if (
        sameList(next.roles, member.roles) &&
        !newStores &&
        next.active === member.active
      ) {
        return toDto(current, member, await allPins());
      }
      assertAssignable(current, next.roles);
      if (newStores) await this.assertStores(tx, current, next.storeIds);

      const saved = await memberships.update(tx, businessId, id, {
        ...next,
        revision: member.revision,
      });
      if (!saved) throw changed();
      // Se cuenta con el cambio ya hecho y el negocio bloqueado.
      if ((await memberships.countActiveOwners(tx, businessId)) < 1) {
        throw apiError(
          409,
          'LAST_OWNER',
          'El negocio necesita al menos un dueño activo.',
        );
      }
      if (member.active && !next.active) {
        await sessions.voidCashier(tx, businessId, id);
      }
      await audit.record(tx, {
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
        await allPins(),
      );
    });
  }

  private async requireVisible(
    tx: Tx,
    actor: BusinessContext,
    membershipId: string,
  ): Promise<MemberRecord> {
    const member = UUID.test(membershipId)
      ? await this.deps.memberships.findRecord(
          tx,
          actor.businessId,
          membershipId,
        )
      : null;
    if (!member || !canSee(actor, member)) throw memberNotFound();
    return member;
  }

  /** Cada local es del negocio y de quien gestiona. */
  private async assertStores(
    tx: Tx,
    actor: BusinessContext,
    storeIds: readonly string[],
  ): Promise<void> {
    // Sin locales significa todos: más de lo que tiene quien está limitado.
    if (actor.storeIds.length > 0 && storeIds.length === 0) {
      throw forbiddenRole();
    }
    if (storeIds.length === 0) return;
    const own = new Set(
      (await this.deps.stores.list(tx, actor.businessId)).map(({ id }) => id),
    );
    const allowed = storeIds.every(
      (id) => own.has(id) && staysWithin(actor, [id]),
    );
    if (!allowed) throw storeNotFound();
  }
}
