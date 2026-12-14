/** Valores de un solo uso de Better Auth (`verifications`, tabla global). */
import { lte, sql } from 'drizzle-orm';
import { verifications } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export class VerificationRepository {
  /** @returns Cuántas borró. */
  async deleteExpired(tx: Tx): Promise<number> {
    const { rowCount } = await tx.db
      .delete(verifications)
      .where(lte(verifications.expiresAt, sql`now()`));
    return rowCount ?? 0;
  }
}
