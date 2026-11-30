/**
 * Invitaciones desde el negocio (diseño de la fase 1, secciones 7.2 y 9.3):
 * listar, crear, reenviar y revocar. Un dueño o un administrador; solo el dueño
 * invita o gestiona a un dueño, y quien está limitado a ciertos locales solo
 * gestiona invitaciones que no salen de ellos.
 */
import {
  ROLES,
  type CreateInvitationRequest,
  type InvitationDto,
  type InvitationSentResponse,
  type Role,
} from '@app/types';
import { assignableRoles } from '@app/utils';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import { memberActor, type AuditService } from '../audit/audit.service';
import type { BusinessAccessService } from '../businesses/business-access.service';
import type { BusinessRepository } from '../businesses/business.repository';
import { businessNotFound, storeNotFound } from '../businesses/errors';
import type { StoreRepository } from '../stores/store.repository';
import type { Invitation, InvitationRepository } from './invitation.repository';
import {
  invitationPending,
  invitationUnavailable,
  type InvitationIssuer,
  type IssuedInvitation,
} from './invitation-issuer';
import { invitationNotFound } from './invitation-token';
import type { MembershipsService } from './memberships.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Quien está limitado a unos locales solo ve lo que no sale de ellos. */
function isVisible(actor: BusinessContext, { storeIds }: Invitation): boolean {
  if (actor.storeIds.length === 0) return true;
  return (
    storeIds.length > 0 && storeIds.every((id) => actor.storeIds.includes(id))
  );
}

function forbiddenRole() {
  return apiError(
    403,
    'FORBIDDEN_ROLE',
    'Tu rol no permite hacer esta acción.',
  );
}

/** @throws {ApiError} 403 `FORBIDDEN_ROLE` si alguno no lo puede asignar. */
function assertAssignable(actor: BusinessContext, roles: readonly Role[]) {
  const assignable = assignableRoles(actor.roles);
  if (!roles.every((role) => assignable.includes(role))) throw forbiddenRole();
}

function toDto(invitation: Invitation): InvitationDto {
  return {
    ...invitation,
    expiresAt: invitation.expiresAt.toISOString(),
    createdAt: invitation.createdAt.toISOString(),
  };
}

export interface InvitationsDependencies {
  readonly db: TenantDb;
  readonly access: Pick<BusinessAccessService, 'write'>;
  readonly invitations: InvitationRepository;
  readonly issuer: InvitationIssuer;
  readonly memberships: Pick<MembershipsService, 'isActiveMember'>;
  readonly stores: Pick<StoreRepository, 'list'>;
  readonly businesses: Pick<BusinessRepository, 'find'>;
  readonly audit: Pick<AuditService, 'record'>;
}

export class InvitationsService {
  constructor(private readonly deps: InvitationsDependencies) {}

  /** Las invitaciones abiertas que la persona puede ver. */
  async list(actor: BusinessContext): Promise<InvitationDto[]> {
    const { db, invitations } = this.deps;
    const open = await db.run(actor.businessId, (tx) =>
      invitations.listOpen(tx, actor.businessId),
    );
    return open.filter((item) => isVisible(actor, item)).map(toDto);
  }

  /**
   * @throws {ApiError} 403 `FORBIDDEN_ROLE`, 404 `STORE_NOT_FOUND` o 409
   * `ALREADY_MEMBER` o `INVITATION_PENDING`.
   */
  async create(
    actor: BusinessContext,
    { email, roles, storeIds }: CreateInvitationRequest,
    requestId: string,
  ): Promise<InvitationSentResponse> {
    const sorted = ROLES.filter((role) => roles.includes(role));
    const stores = [...new Set(storeIds.map((id) => id.toLowerCase()))].sort();

    return this.send(actor, async (tx, current) => {
      const { businessId } = current;
      assertAssignable(current, sorted);
      await this.assertStores(tx, current, stores);
      if (await this.deps.memberships.isActiveMember(tx, businessId, email)) {
        throw apiError(
          409,
          'ALREADY_MEMBER',
          'Esa persona ya es parte del negocio.',
        );
      }
      const pending = await this.deps.invitations.findOpenByEmail(
        tx,
        businessId,
        email,
      );
      if (pending) {
        throw invitationPending(
          isVisible(current, pending) ? pending.id : undefined,
        );
      }
      return this.deps.issuer.create(
        tx,
        { businessId, actor: memberActor(current), requestId },
        {
          email,
          roles: sorted,
          storeIds: stores,
          invitedByUserId: current.userId,
          invitedByName: current.actorName,
        },
      );
    });
  }

  /**
   * @throws {ApiError} 404 `INVITATION_NOT_FOUND`, 403 `FORBIDDEN_ROLE` o 410
   * `INVITATION_UNAVAILABLE`.
   */
  async resend(
    actor: BusinessContext,
    invitationId: string,
    requestId: string,
  ): Promise<InvitationSentResponse> {
    return this.send(actor, async (tx, current) => {
      const invitation = await this.requireOpen(tx, current, invitationId);
      return this.deps.issuer.resend(
        tx,
        {
          businessId: current.businessId,
          actor: memberActor(current),
          requestId,
        },
        invitation,
      );
    });
  }

  /** @throws {ApiError} Lo mismo que `resend`. */
  async revoke(
    actor: BusinessContext,
    invitationId: string,
    requestId: string,
  ): Promise<void> {
    const { access, invitations, audit } = this.deps;
    await access.write(actor, async (tx, current) => {
      const { businessId, userId } = current;
      const invitation = await this.requireOpen(tx, current, invitationId);
      if (!(await invitations.revoke(tx, businessId, invitation.id, userId))) {
        throw invitationUnavailable('revoked');
      }
      await audit.record(tx, {
        businessId,
        actor: memberActor(current),
        action: 'invitation.revoked',
        entity: 'invitation',
        entityId: invitation.id,
        before: { status: invitation.status },
        after: { status: 'revoked' },
        requestId,
      });
    });
  }

  /** Emite dentro de una escritura del negocio y encola tras el `COMMIT`. */
  private async send(
    actor: BusinessContext,
    issue: (tx: Tx, current: BusinessContext) => Promise<IssuedInvitation>,
  ): Promise<InvitationSentResponse> {
    const { access, businesses, issuer } = this.deps;
    const sent = await access.write(actor, async (tx, current) => {
      const issued = await issue(tx, current);
      const business = await businesses.find(tx, current.businessId);
      if (!business) throw businessNotFound();
      return { issued, business, inviterName: current.actorName };
    });
    const delivery = await issuer.deliver(
      sent.issued,
      sent.business,
      sent.inviterName,
    );
    return { invitation: toDto(sent.issued.invitation), delivery };
  }

  /** La invitación abierta que la persona puede gestionar, bloqueada. */
  private async requireOpen(
    tx: Tx,
    actor: BusinessContext,
    invitationId: string,
  ): Promise<Invitation> {
    const id = invitationId.toLowerCase();
    const invitation = UUID.test(id)
      ? await this.deps.invitations.lockById(tx, actor.businessId, id)
      : null;
    if (!invitation || !isVisible(actor, invitation)) {
      throw invitationNotFound();
    }
    assertAssignable(actor, invitation.roles);
    if (invitation.status === 'accepted' || invitation.status === 'revoked') {
      throw invitationUnavailable(invitation.status);
    }
    return invitation;
  }

  /**
   * Un arreglo no admite clave foránea: aquí se comprueba que cada local sea del
   * negocio y de los de quien invita.
   */
  private async assertStores(
    tx: Tx,
    actor: BusinessContext,
    storeIds: readonly string[],
  ): Promise<void> {
    const limited = actor.storeIds.length > 0;
    // Sin locales significa todos: más de lo que tiene quien está limitado.
    if (limited && storeIds.length === 0) throw forbiddenRole();
    if (storeIds.length === 0) return;
    const own = new Set(
      (await this.deps.stores.list(tx, actor.businessId)).map(({ id }) => id),
    );
    const allowed = storeIds.every(
      (id) => own.has(id) && (!limited || actor.storeIds.includes(id)),
    );
    if (!allowed) throw storeNotFound();
  }
}
