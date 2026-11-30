/**
 * Invitaciones (`invitations`): va con `TenantDb.run` o con `PlatformDb` (que
 * solo ve las de dueño). Cada consulta filtra además por `business_id`. Solo se
 * guarda el hash del secreto. Todo vencimiento se compara con el reloj de la
 * base.
 */
import {
  INVITATION_TTL_HOURS,
  type InvitationStatus,
  type Role,
} from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

export interface Invitation {
  readonly id: string;
  readonly email: string;
  readonly roles: Role[];
  /** Vacío: todos los locales. */
  readonly storeIds: string[];
  readonly status: InvitationStatus;
  readonly expiresAt: Date;
  readonly invitedByName: string;
  readonly sentCount: number;
  readonly createdAt: Date;
}

export interface NewInvitation {
  readonly email: string;
  readonly roles: readonly Role[];
  readonly storeIds: readonly string[];
  readonly tokenHash: Buffer;
  readonly invitedByUserId: string;
  readonly invitedByName: string;
}

const COLUMNS = `
  id, email, roles, store_ids AS "storeIds",
  CASE WHEN accepted_at IS NOT NULL THEN 'accepted'
       WHEN revoked_at IS NOT NULL THEN 'revoked'
       WHEN expires_at <= now() THEN 'expired'
       ELSE 'pending' END AS status,
  expires_at AS "expiresAt", invited_by_name AS "invitedByName",
  sent_count AS "sentCount", created_at AS "createdAt"`;

/** Sin aceptar ni revocar; una vencida sigue abierta y se puede reenviar. */
const OPEN = 'accepted_at IS NULL AND revoked_at IS NULL';

export class InvitationRepository {
  private async one(
    tx: Tx,
    text: string,
    params: readonly unknown[],
  ): Promise<Invitation | null> {
    const { rows } = await tx.query<Invitation & object>(text, params);
    return rows[0] ?? null;
  }

  async insert(
    tx: Tx,
    businessId: string,
    data: NewInvitation,
  ): Promise<Invitation> {
    const invitation = await this.one(
      tx,
      `INSERT INTO invitations (business_id, email, roles, store_ids,
         token_hash, expires_at, last_sent_at, invited_by_user_id,
         invited_by_name)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(hours => $6), now(),
         $7, $8)
       RETURNING ${COLUMNS}`,
      [
        businessId,
        data.email,
        data.roles,
        data.storeIds,
        data.tokenHash,
        INVITATION_TTL_HOURS,
        data.invitedByUserId,
        data.invitedByName,
      ],
    );
    return invitation!;
  }

  /** Las abiertas del negocio, de la más nueva a la más antigua. */
  async listOpen(tx: Tx, businessId: string): Promise<Invitation[]> {
    const { rows } = await tx.query<Invitation & object>(
      `SELECT ${COLUMNS} FROM invitations
       WHERE business_id = $1 AND ${OPEN}
       ORDER BY created_at DESC, id DESC`,
      [businessId],
    );
    return rows;
  }

  findOpenByEmail(
    tx: Tx,
    businessId: string,
    email: string,
  ): Promise<Invitation | null> {
    return this.one(
      tx,
      `SELECT ${COLUMNS} FROM invitations
       WHERE business_id = $1 AND email = $2 AND ${OPEN}`,
      [businessId, email],
    );
  }

  /** Deja la fila fija hasta el final de la transacción. */
  lockById(
    tx: Tx,
    businessId: string,
    invitationId: string,
  ): Promise<Invitation | null> {
    return this.one(
      tx,
      `SELECT ${COLUMNS} FROM invitations
       WHERE business_id = $1 AND id = $2 FOR UPDATE`,
      [businessId, invitationId],
    );
  }

  findByTokenHash(
    tx: Tx,
    businessId: string,
    tokenHash: Buffer,
    { lock = false } = {},
  ): Promise<Invitation | null> {
    return this.one(
      tx,
      `SELECT ${COLUMNS} FROM invitations
       WHERE business_id = $1 AND token_hash = $2${lock ? ' FOR UPDATE' : ''}`,
      [businessId, tokenHash],
    );
  }

  /**
   * Cambia el secreto (el anterior deja de servir) y da otras 24 horas.
   *
   * @returns `null` si ya no está abierta.
   */
  rotate(
    tx: Tx,
    businessId: string,
    invitationId: string,
    tokenHash: Buffer,
  ): Promise<Invitation | null> {
    return this.one(
      tx,
      `UPDATE invitations
       SET token_hash = $3, expires_at = now() + make_interval(hours => $4),
           sent_count = sent_count + 1, last_sent_at = now(), updated_at = now()
       WHERE business_id = $1 AND id = $2 AND ${OPEN}
       RETURNING ${COLUMNS}`,
      [businessId, invitationId, tokenHash, INVITATION_TTL_HOURS],
    );
  }

  /** @returns `false` si ya no está abierta. */
  async revoke(
    tx: Tx,
    businessId: string,
    invitationId: string,
    userId: string,
  ): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE invitations
       SET revoked_at = now(), revoked_by_user_id = $3, updated_at = now()
       WHERE business_id = $1 AND id = $2 AND ${OPEN}`,
      [businessId, invitationId, userId],
    );
    return rowCount === 1;
  }

  /** @returns `false` si ya no está abierta o venció. */
  async accept(
    tx: Tx,
    businessId: string,
    invitationId: string,
    userId: string,
  ): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE invitations
       SET accepted_at = now(), accepted_user_id = $3, updated_at = now()
       WHERE business_id = $1 AND id = $2 AND ${OPEN} AND expires_at > now()`,
      [businessId, invitationId, userId],
    );
    return rowCount === 1;
  }

  /**
   * Las invitaciones de dueño abiertas de varios negocios, para la plataforma:
   * primero las vigentes y, entre ellas, la más nueva.
   */
  async listOpenOwnerInvitations(
    tx: Tx,
    businessIds: readonly string[],
  ): Promise<{ businessId: string; email: string; expired: boolean }[]> {
    const { rows } = await tx.query<{
      businessId: string;
      email: string;
      expired: boolean;
    }>(
      `SELECT business_id AS "businessId", email,
              expires_at <= now() AS expired
       FROM invitations
       WHERE business_id = ANY ($1::uuid[]) AND 'owner' = ANY (roles)
         AND ${OPEN}
       ORDER BY expired, created_at DESC, id DESC`,
      [businessIds],
    );
    return rows;
  }
}
