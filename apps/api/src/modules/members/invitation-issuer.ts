/**
 * Emitir una invitación: crearla o reenviarla (con su registro de auditoría, en
 * la transacción de quien llama) y, **después del `COMMIT`**, encolar el correo.
 * Lo usan las rutas del negocio y el operador de la plataforma.
 */
import { EMAIL_JOBS, type EmailDelivery } from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import { AppConfigService, EmailSenderService } from '../../infra/context';
import { dbEffect, onUniqueViolation } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { AuditService, type AuditEntry } from '../audit/audit.service';
import { createSecretToken } from '../auth/secret-token';
import {
  InvitationRepository,
  type Invitation,
  type NewInvitation,
} from './invitation.repository';
import { formatInvitationToken } from './invitation-token';

/** La invitación recién emitida. El secreto solo sirve para armar el enlace. */
export interface IssuedInvitation {
  readonly invitation: Invitation;
  readonly secret: string;
}

export interface InvitationIssue {
  readonly businessId: string;
  /** Quién queda en el registro de auditoría. */
  readonly actor: AuditEntry['actor'];
  readonly requestId: string | null;
}

/** @param invitationId Solo si quien consulta puede verla. */
export function invitationPending(invitationId?: string) {
  return apiError(
    409,
    'INVITATION_PENDING',
    'Ya hay una invitación pendiente para ese correo.',
    invitationId ? { invitationId } : undefined,
  );
}

export function invitationUnavailable(
  reason: 'expired' | 'accepted' | 'revoked',
) {
  const messages = {
    expired: 'La invitación venció. Pide que te la envíen de nuevo.',
    accepted: 'La invitación ya se usó.',
    revoked: 'La invitación ya no está disponible.',
  };
  return apiError(410, 'INVITATION_UNAVAILABLE', messages[reason], { reason });
}

export class InvitationIssuer extends Context.Service<InvitationIssuer>()(
  '@app/api/InvitationIssuer',
  {
    make: Effect.gen(function* () {
      const audit = yield* AuditService;
      const emails = yield* EmailSenderService;
      const { appUrl } = yield* AppConfigService;
      const invitations = new InvitationRepository();

      /** Falla con 409 `INVITATION_PENDING`, sin su id. */
      const create = Effect.fn('InvitationIssuer.create')(function* (
        tx: Tx,
        { businessId, actor, requestId }: InvitationIssue,
        data: Omit<NewInvitation, 'tokenHash'>,
      ): Effect.fn.Return<IssuedInvitation, ServiceError> {
        const { token, hash } = createSecretToken();
        const invitation = yield* dbEffect(() =>
          invitations.insert(tx, businessId, { ...data, tokenHash: hash }),
        ).pipe(
          onUniqueViolation('invitations_open_email_key', () =>
            invitationPending(),
          ),
        );
        yield* audit.record(tx, {
          businessId,
          actor,
          action: 'invitation.created',
          entity: 'invitation',
          entityId: invitation.id,
          after: {
            roles: invitation.roles,
            storeIds: invitation.storeIds,
            expiresAt: invitation.expiresAt,
          },
          requestId,
        });
        return { invitation, secret: token };
      });

      /**
       * Falla con 410 `INVITATION_UNAVAILABLE` si dejó de estar abierta.
       *
       * @param current La invitación abierta, ya bloqueada o con el negocio
       * bloqueado.
       */
      const resend = Effect.fn('InvitationIssuer.resend')(function* (
        tx: Tx,
        { businessId, actor, requestId }: InvitationIssue,
        current: Invitation,
      ): Effect.fn.Return<IssuedInvitation, ServiceError> {
        const { token, hash } = createSecretToken();
        const invitation = yield* dbEffect(() =>
          invitations.rotate(tx, businessId, current.id, hash),
        );
        if (!invitation) return yield* invitationUnavailable('revoked');
        const sending = ({ expiresAt, sentCount }: Invitation) => ({
          expiresAt,
          sentCount,
        });
        yield* audit.record(tx, {
          businessId,
          actor,
          action: 'invitation.resent',
          entity: 'invitation',
          entityId: invitation.id,
          before: sending(current),
          after: sending(invitation),
          requestId,
        });
        return { invitation, secret: token };
      });

      /** Encola el correo. Va **fuera** de la transacción. Nunca falla. */
      const deliver = (
        { invitation, secret }: IssuedInvitation,
        business: { readonly id: string; readonly name: string },
        inviterName: string,
      ): Effect.Effect<EmailDelivery> => {
        // El token va en el fragmento: el navegador no lo envía al servidor.
        const token = formatInvitationToken(business.id, secret);
        return Effect.promise(() =>
          emails.send({
            name: EMAIL_JOBS.invitation,
            jobId: `email-invitation-${invitation.id}-${invitation.sentCount}`,
            data: {
              to: invitation.email,
              link: `${appUrl}/invitacion#token=${token}`,
              expiresAt: invitation.expiresAt.toISOString(),
              businessName: business.name,
              inviterName,
              roles: invitation.roles,
            },
          }),
        );
      };

      return { create, resend, deliver };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
