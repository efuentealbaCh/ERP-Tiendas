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
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { invitations } from '../../infra/database/schema';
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

const COLUMNS = {
  id: invitations.id,
  email: invitations.email,
  roles: invitations.roles,
  storeIds: invitations.storeIds,
  status: sql<InvitationStatus>`CASE WHEN ${invitations.acceptedAt} IS NOT NULL THEN 'accepted'
    WHEN ${invitations.revokedAt} IS NOT NULL THEN 'revoked'
    WHEN ${invitations.expiresAt} <= now() THEN 'expired'
    ELSE 'pending' END`,
  expiresAt: invitations.expiresAt,
  invitedByName: invitations.invitedByName,
  sentCount: invitations.sentCount,
  createdAt: invitations.createdAt,
};

/** Sin aceptar ni revocar; una vencida sigue abierta y se puede reenviar. */
const open = () =>
  and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt));

const byId = (businessId: string, invitationId: string) =>
  and(eq(invitations.businessId, businessId), eq(invitations.id, invitationId));

const expiry = () =>
  sql`now() + make_interval(hours => ${INVITATION_TTL_HOURS})`;

export class InvitationRepository {
  async insert(
    tx: Tx,
    businessId: string,
    data: NewInvitation,
  ): Promise<Invitation> {
    const rows = await tx.db
      .insert(invitations)
      .values({
        businessId,
        email: data.email,
        roles: [...data.roles],
        storeIds: [...data.storeIds],
        tokenHash: data.tokenHash,
        expiresAt: expiry(),
        lastSentAt: sql`now()`,
        invitedByUserId: data.invitedByUserId,
        invitedByName: data.invitedByName,
      })
      .returning(COLUMNS);
    return rows[0]!;
  }

  /** Las abiertas del negocio, de la más nueva a la más antigua. */
  async listOpen(tx: Tx, businessId: string): Promise<Invitation[]> {
    return tx.db
      .select(COLUMNS)
      .from(invitations)
      .where(and(eq(invitations.businessId, businessId), open()))
      .orderBy(desc(invitations.createdAt), desc(invitations.id));
  }

  async findOpenByEmail(
    tx: Tx,
    businessId: string,
    email: string,
  ): Promise<Invitation | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(invitations)
      .where(
        and(
          eq(invitations.businessId, businessId),
          eq(invitations.email, email),
          open(),
        ),
      );
    return rows[0] ?? null;
  }

  /** Deja la fila fija hasta el final de la transacción. */
  async lockById(
    tx: Tx,
    businessId: string,
    invitationId: string,
  ): Promise<Invitation | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(invitations)
      .where(byId(businessId, invitationId))
      .for('update');
    return rows[0] ?? null;
  }

  async findByTokenHash(
    tx: Tx,
    businessId: string,
    tokenHash: Buffer,
    { lock = false } = {},
  ): Promise<Invitation | null> {
    const query = tx.db
      .select(COLUMNS)
      .from(invitations)
      .where(
        and(
          eq(invitations.businessId, businessId),
          eq(invitations.tokenHash, tokenHash),
        ),
      );
    const rows = await (lock ? query.for('update') : query);
    return rows[0] ?? null;
  }

  /**
   * Cambia el secreto (el anterior deja de servir) y da otras 24 horas.
   *
   * @returns `null` si ya no está abierta.
   */
  async rotate(
    tx: Tx,
    businessId: string,
    invitationId: string,
    tokenHash: Buffer,
  ): Promise<Invitation | null> {
    const rows = await tx.db
      .update(invitations)
      .set({
        tokenHash,
        expiresAt: expiry(),
        sentCount: sql`${invitations.sentCount} + 1`,
        lastSentAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(and(byId(businessId, invitationId), open()))
      .returning(COLUMNS);
    return rows[0] ?? null;
  }

  /** @returns `false` si ya no está abierta. */
  async revoke(
    tx: Tx,
    businessId: string,
    invitationId: string,
    userId: string,
  ): Promise<boolean> {
    const { rowCount } = await tx.db
      .update(invitations)
      .set({
        revokedAt: sql`now()`,
        revokedByUserId: userId,
        updatedAt: sql`now()`,
      })
      .where(and(byId(businessId, invitationId), open()));
    return rowCount === 1;
  }

  /** @returns `false` si ya no está abierta o venció. */
  async accept(
    tx: Tx,
    businessId: string,
    invitationId: string,
    userId: string,
  ): Promise<boolean> {
    const { rowCount } = await tx.db
      .update(invitations)
      .set({
        acceptedAt: sql`now()`,
        acceptedUserId: userId,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          byId(businessId, invitationId),
          open(),
          gt(invitations.expiresAt, sql`now()`),
        ),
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
    const expired = sql<boolean>`${invitations.expiresAt} <= now()`;
    return tx.db
      .select({
        businessId: invitations.businessId,
        email: invitations.email,
        expired,
      })
      .from(invitations)
      .where(
        and(
          inArray(invitations.businessId, [...businessIds]),
          sql`'owner' = ANY (${invitations.roles})`,
          open(),
        ),
      )
      .orderBy(expired, desc(invitations.createdAt), desc(invitations.id));
  }
}
