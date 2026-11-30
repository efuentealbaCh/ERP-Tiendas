import type { MembershipSummary } from '@app/types';
import type { TenantDb, Tx } from '../../infra/database/tenant-db';
import type { Membership, MembershipRepository } from './membership.repository';

export class MembershipsService {
  constructor(
    private readonly db: TenantDb,
    private readonly repository: MembershipRepository,
  ) {}

  /** La membresía activa de una persona, en la transacción del negocio. */
  findByUser(
    tx: Tx,
    businessId: string,
    userId: string,
  ): Promise<Membership | null> {
    return this.repository.findActiveByUser(tx, businessId, userId);
  }

  /** La membresía activa con ese id, en la transacción del negocio. */
  findById(
    tx: Tx,
    businessId: string,
    membershipId: string,
  ): Promise<Membership | null> {
    return this.repository.findActiveById(tx, businessId, membershipId);
  }

  /** Los negocios de la persona, para que elija uno. */
  listOwn(userId: string): Promise<MembershipSummary[]> {
    return this.db.runAsUser(userId, (tx) =>
      this.repository.listOwn(tx, userId),
    );
  }
}
