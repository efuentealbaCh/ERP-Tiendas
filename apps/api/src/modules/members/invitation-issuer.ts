/**
 * Emitir una invitación: crearla o reenviarla (con su registro de auditoría, en
 * la transacción de quien llama) y, **después del `COMMIT`**, encolar el correo.
 * Lo usan las rutas del negocio y el operador de la plataforma.
 */
import { EMAIL_JOBS, type EmailDelivery } from '@app/types';
import { apiError } from '../../http/api-error';
import { isUniqueViolation } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { EmailSender } from '../../infra/queue/email-queue';
import type { AuditEntry, AuditService } from '../audit/audit.service';
import { createSecretToken } from '../auth/tokens';
import type {
  Invitation,
  InvitationRepository,
  NewInvitation,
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

export class InvitationIssuer {
  constructor(
    private readonly invitations: InvitationRepository,
    private readonly audit: Pick<AuditService, 'record'>,
    private readonly emails: EmailSender,
    private readonly appUrl: string,
  ) {}

  /** @throws {ApiError} 409 `INVITATION_PENDING`, sin su id. */
  async create(
    tx: Tx,
    { businessId, actor, requestId }: InvitationIssue,
    data: Omit<NewInvitation, 'tokenHash'>,
  ): Promise<IssuedInvitation> {
    const { token, hash } = createSecretToken();
    let invitation: Invitation;
    try {
      invitation = await this.invitations.insert(tx, businessId, {
        ...data,
        tokenHash: hash,
      });
    } catch (error) {
      if (isUniqueViolation(error, 'invitations_open_email_key')) {
        throw invitationPending();
      }
      throw error;
    }
    await this.audit.record(tx, {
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
  }

  /**
   * @param current La invitación abierta, ya bloqueada o con el negocio
   * bloqueado.
   * @throws {ApiError} 410 `INVITATION_UNAVAILABLE` si dejó de estar abierta.
   */
  async resend(
    tx: Tx,
    { businessId, actor, requestId }: InvitationIssue,
    current: Invitation,
  ): Promise<IssuedInvitation> {
    const { token, hash } = createSecretToken();
    const invitation = await this.invitations.rotate(
      tx,
      businessId,
      current.id,
      hash,
    );
    if (!invitation) throw invitationUnavailable('revoked');
    const sending = ({ expiresAt, sentCount }: Invitation) => ({
      expiresAt,
      sentCount,
    });
    await this.audit.record(tx, {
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
  }

  /** Encola el correo. Va **fuera** de la transacción. Nunca rechaza. */
  deliver(
    { invitation, secret }: IssuedInvitation,
    business: { readonly id: string; readonly name: string },
    inviterName: string,
  ): Promise<EmailDelivery> {
    // El token va en el fragmento: el navegador no lo envía al servidor.
    const token = formatInvitationToken(business.id, secret);
    return this.emails.send({
      name: EMAIL_JOBS.invitation,
      jobId: `email-invitation-${invitation.id}-${invitation.sentCount}`,
      data: {
        to: invitation.email,
        link: `${this.appUrl}/invitacion#token=${token}`,
        expiresAt: invitation.expiresAt.toISOString(),
        businessName: business.name,
        inviterName,
        roles: invitation.roles,
      },
    });
  }
}
