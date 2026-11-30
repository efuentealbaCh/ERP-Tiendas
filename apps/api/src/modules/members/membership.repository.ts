import type { MembershipSummary, Role } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

/** Una membresía activa dentro de su negocio. */
export interface Membership {
  readonly membershipId: string;
  readonly userId: string;
  readonly roles: Role[];
  /** Vacío: todos los locales. */
  readonly storeIds: string[];
}

const SELECT_ACTIVE = `
  SELECT id AS "membershipId", user_id AS "userId", roles,
         store_ids AS "storeIds"
  FROM memberships WHERE business_id = $1 AND active`;

export class MembershipRepository {
  /** Va con `TenantDb.run`. */
  async findActiveByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<Membership | null> {
    const { rows } = await tx.query<Membership & object>(
      `${SELECT_ACTIVE} AND user_id = $2`,
      [businessId, userId],
    );
    return rows[0] ?? null;
  }

  /** Va con `TenantDb.run`. */
  async findActiveById(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<Membership | null> {
    const { rows } = await tx.query<Membership & object>(
      `${SELECT_ACTIVE} AND id = $2`,
      [businessId, membershipId],
    );
    return rows[0] ?? null;
  }

  /**
   * Las membresías activas de una persona con su negocio. Solo funciona con
   * `TenantDb.runAsUser`: las políticas `own_memberships` y `member_read` no
   * muestran nada con un negocio fijado.
   */
  async listOwn(tx: Tx, userId: string): Promise<MembershipSummary[]> {
    const { rows } = await tx.query<MembershipSummary & object>(
      `SELECT m.id AS "membershipId", b.id AS "businessId",
              b.name AS "businessName", b.status AS "businessStatus",
              m.roles, m.store_ids AS "storeIds"
       FROM memberships m JOIN businesses b ON b.id = m.business_id
       WHERE m.user_id = $1 AND m.active
       ORDER BY b.name, b.id`,
      [userId],
    );
    return rows;
  }
}
