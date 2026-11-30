import type { MembershipSummary } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

export class MembershipRepository {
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
