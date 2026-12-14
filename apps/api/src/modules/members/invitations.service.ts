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
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { AuditService, memberActor } from '../audit/audit.service';
import { BusinessAccessService } from '../businesses/business-access.service';
import { BusinessRepository } from '../businesses/business.repository';
import { businessNotFound } from '../businesses/errors';
import { StoreRepository } from '../stores/store.repository';
import { InvitationRepository, type Invitation } from './invitation.repository';
import {
  InvitationIssuer,
  invitationPending,
  invitationUnavailable,
  type IssuedInvitation,
} from './invitation-issuer';
import { invitationNotFound } from './invitation-token';
import { assertAssignable, assertStores, staysWithin } from './member-scope';
import { MembershipsService } from './memberships.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function toDto(invitation: Invitation): InvitationDto {
  return {
    ...invitation,
    expiresAt: invitation.expiresAt.toISOString(),
    createdAt: invitation.createdAt.toISOString(),
  };
}

export class InvitationsService extends Context.Service<InvitationsService>()(
  '@app/api/InvitationsService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const issuer = yield* InvitationIssuer;
      const memberships = yield* MembershipsService;
      const audit = yield* AuditService;
      const invitations = new InvitationRepository();
      const stores = new StoreRepository();
      const businesses = new BusinessRepository();

      /** Las invitaciones abiertas que la persona puede ver. */
      const list = Effect.fn('InvitationsService.list')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<InvitationDto[], ServiceError> {
        const open = yield* db.runEffect(actor.businessId, (tx) =>
          dbEffect(() => invitations.listOpen(tx, actor.businessId)),
        );
        return open
          .filter((item) => staysWithin(actor, item.storeIds))
          .map(toDto);
      });

      /** La invitación abierta que la persona puede gestionar, bloqueada. */
      const requireOpen = Effect.fnUntraced(function* (
        tx: Tx,
        actor: BusinessContext,
        invitationId: string,
      ): Effect.fn.Return<Invitation, ServiceError> {
        const id = invitationId.toLowerCase();
        const invitation = UUID.test(id)
          ? yield* dbEffect(() =>
              invitations.lockById(tx, actor.businessId, id),
            )
          : null;
        if (!invitation || !staysWithin(actor, invitation.storeIds)) {
          return yield* invitationNotFound();
        }
        yield* assertAssignable(actor, invitation.roles);
        if (
          invitation.status === 'accepted' ||
          invitation.status === 'revoked'
        ) {
          return yield* invitationUnavailable(invitation.status);
        }
        return invitation;
      });

      /** Emite dentro de una escritura del negocio y encola tras el `COMMIT`. */
      const send = Effect.fnUntraced(function* (
        actor: BusinessContext,
        issue: (
          tx: Tx,
          current: BusinessContext,
        ) => Effect.Effect<IssuedInvitation, ServiceError>,
      ): Effect.fn.Return<InvitationSentResponse, ServiceError> {
        const sent = yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const issued = yield* issue(tx, current);
            const business = yield* dbEffect(() =>
              businesses.find(tx, current.businessId),
            );
            if (!business) return yield* businessNotFound();
            return { issued, business, inviterName: current.actorName };
          }),
        );
        const delivery = yield* issuer.deliver(
          sent.issued,
          sent.business,
          sent.inviterName,
        );
        return { invitation: toDto(sent.issued.invitation), delivery };
      });

      /**
       * Falla con 403 `FORBIDDEN_ROLE`, 404 `STORE_NOT_FOUND` o 409
       * `ALREADY_MEMBER` o `INVITATION_PENDING`.
       */
      const create = Effect.fn('InvitationsService.create')(function* (
        actor: BusinessContext,
        { email, roles, storeIds }: CreateInvitationRequest,
        requestId: string,
      ): Effect.fn.Return<InvitationSentResponse, ServiceError> {
        const sorted = ROLES.filter((role) => roles.includes(role));
        const unique = [
          ...new Set(storeIds.map((id) => id.toLowerCase())),
        ].sort();

        return yield* send(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId } = current;
            yield* assertAssignable(current, sorted);
            yield* assertStores(stores, tx, current, unique);
            if (yield* memberships.isActiveMember(tx, businessId, email)) {
              return yield* apiError(
                409,
                'ALREADY_MEMBER',
                'Esa persona ya es parte del negocio.',
              );
            }
            const pending = yield* dbEffect(() =>
              invitations.findOpenByEmail(tx, businessId, email),
            );
            if (pending) {
              return yield* invitationPending(
                staysWithin(current, pending.storeIds) ? pending.id : undefined,
              );
            }
            return yield* issuer.create(
              tx,
              { businessId, actor: memberActor(current), requestId },
              {
                email,
                roles: sorted,
                storeIds: unique,
                invitedByUserId: current.userId,
                invitedByName: current.actorName,
              },
            );
          }),
        );
      });

      /**
       * Falla con 404 `INVITATION_NOT_FOUND`, 403 `FORBIDDEN_ROLE` o 410
       * `INVITATION_UNAVAILABLE`.
       */
      const resend = Effect.fn('InvitationsService.resend')(function* (
        actor: BusinessContext,
        invitationId: string,
        requestId: string,
      ): Effect.fn.Return<InvitationSentResponse, ServiceError> {
        return yield* send(actor, (tx, current) =>
          Effect.gen(function* () {
            const invitation = yield* requireOpen(tx, current, invitationId);
            return yield* issuer.resend(
              tx,
              {
                businessId: current.businessId,
                actor: memberActor(current),
                requestId,
              },
              invitation,
            );
          }),
        );
      });

      /** Falla con lo mismo que `resend`. */
      const revoke = Effect.fn('InvitationsService.revoke')(function* (
        actor: BusinessContext,
        invitationId: string,
        requestId: string,
      ): Effect.fn.Return<void, ServiceError> {
        yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId, userId } = current;
            const invitation = yield* requireOpen(tx, current, invitationId);
            const revoked = yield* dbEffect(() =>
              invitations.revoke(tx, businessId, invitation.id, userId),
            );
            if (!revoked) return yield* invitationUnavailable('revoked');
            yield* audit.record(tx, {
              businessId,
              actor: memberActor(current),
              action: 'invitation.revoked',
              entity: 'invitation',
              entityId: invitation.id,
              before: { status: invitation.status },
              after: { status: 'revoked' },
              requestId,
            });
          }),
        );
      });

      return { list, create, resend, revoke };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
