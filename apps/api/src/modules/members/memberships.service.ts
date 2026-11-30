import type { MembershipSummary } from '@app/types';
import type { TenantDb } from '../../infra/database/tenant-db';
import type { MembershipRepository } from './membership.repository';

export class MembershipsService {
  constructor(
    private readonly db: TenantDb,
    private readonly repository: MembershipRepository,
  ) {}

  /** Los negocios de la persona, para que elija uno. */
  listOwn(userId: string): Promise<MembershipSummary[]> {
    return this.db.runAsUser(userId, (tx) =>
      this.repository.listOwn(tx, userId),
    );
  }
}
