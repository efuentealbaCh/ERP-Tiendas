/**
 * Enlaces de un solo uso (`one_time_tokens`, tabla global): recuperación de
 * clave y activación de operadores. Va con `TenantDb.runGlobal` o, para la
 * activación, con `PlatformDb`. Todo vencimiento se compara con el reloj de la
 * base.
 */
import { INVITATION_TTL_HOURS, type OneTimeTokenPurpose } from '@app/types';
import { and, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { oneTimeTokens, users } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

/** Un enlace sin usar, vigente y de una cuenta activa. */
export interface UsableLink {
  readonly id: string;
  readonly userId: string;
  readonly purpose: OneTimeTokenPurpose;
  readonly expiresAt: Date;
  readonly email: string;
  readonly name: string;
  readonly hasPassword: boolean;
}

export class OneTimeTokenRepository {
  async insert(
    tx: Tx,
    userId: string,
    purpose: OneTimeTokenPurpose,
    hash: Buffer,
  ): Promise<{ id: string; expiresAt: Date }> {
    const rows = await tx.db
      .insert(oneTimeTokens)
      .values({
        userId,
        purpose,
        tokenHash: hash,
        // El mismo plazo que las invitaciones: 24 horas.
        expiresAt: sql`now() + make_interval(hours => ${INVITATION_TTL_HOURS})`,
      })
      .returning({
        id: oneTimeTokens.id,
        expiresAt: oneTimeTokens.expiresAt,
      });
    return rows[0]!;
  }

  async findUsable(tx: Tx, hash: Buffer): Promise<UsableLink | null> {
    const rows = await tx.db
      .select({
        id: oneTimeTokens.id,
        userId: oneTimeTokens.userId,
        purpose: oneTimeTokens.purpose,
        expiresAt: oneTimeTokens.expiresAt,
        email: users.email,
        name: users.name,
        hasPassword: sql<boolean>`${users.passwordChangedAt} IS NOT NULL`,
      })
      .from(oneTimeTokens)
      .innerJoin(users, eq(users.id, oneTimeTokens.userId))
      .where(
        and(
          eq(oneTimeTokens.tokenHash, hash),
          isNull(oneTimeTokens.usedAt),
          gt(oneTimeTokens.expiresAt, sql`now()`),
          eq(users.active, true),
        ),
      );
    return rows[0] ?? null;
  }

  /** @returns `false` si ya se usó o venció. */
  async consume(tx: Tx, id: string): Promise<boolean> {
    const { rowCount } = await tx.db
      .update(oneTimeTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(oneTimeTokens.id, id),
          isNull(oneTimeTokens.usedAt),
          gt(oneTimeTokens.expiresAt, sql`now()`),
        ),
      );
    return rowCount === 1;
  }

  /** Deja sin efecto los enlaces sin usar de la persona. */
  async invalidate(
    tx: Tx,
    userId: string,
    purpose?: OneTimeTokenPurpose,
  ): Promise<void> {
    await tx.db
      .update(oneTimeTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(oneTimeTokens.userId, userId),
          isNull(oneTimeTokens.usedAt),
          purpose === undefined
            ? undefined
            : eq(oneTimeTokens.purpose, purpose),
        ),
      );
  }

  /** @returns Cuántos borró. */
  async deleteExpired(tx: Tx): Promise<number> {
    const { rowCount } = await tx.db
      .delete(oneTimeTokens)
      .where(lte(oneTimeTokens.expiresAt, sql`now()`));
    return rowCount ?? 0;
  }
}
