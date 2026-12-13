/**
 * PIN por miembro y local (`member_pins`): va con `TenantDb.run`. Cada consulta
 * filtra además por `business_id`. El hash no sale de este módulo.
 */
import type { CashierCandidate, MemberPinStatus } from '@app/types';
import { and, asc, eq, or, sql } from 'drizzle-orm';
import { memberPins, memberships, users } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export interface PinKey {
  readonly businessId: string;
  readonly storeId: string;
  readonly membershipId: string;
}

export interface StoredPin {
  readonly pinHash: string;
  readonly failedAttempts: number;
  readonly locked: boolean;
}

export type MemberPin = MemberPinStatus & { readonly membershipId: string };

const byKey = ({ businessId, storeId, membershipId }: PinKey) =>
  and(
    eq(memberPins.businessId, businessId),
    eq(memberPins.storeId, storeId),
    eq(memberPins.membershipId, membershipId),
  );

const locked = sql<boolean>`${memberPins.lockedAt} IS NOT NULL`;

export class PinRepository {
  /** Deja la fila fija hasta el final de la transacción: nadie cuenta a la vez. */
  async lock(tx: Tx, key: PinKey): Promise<StoredPin | null> {
    const rows = await tx.db
      .select({
        pinHash: memberPins.pinHash,
        failedAttempts: memberPins.failedAttempts,
        locked,
      })
      .from(memberPins)
      .where(byKey(key))
      .for('update');
    return rows[0] ?? null;
  }

  /** Fija el PIN y empieza a contar de nuevo, sin bloqueo. */
  async save(tx: Tx, key: PinKey, pinHash: string): Promise<void> {
    await tx.db
      .insert(memberPins)
      .values({
        businessId: key.businessId,
        storeId: key.storeId,
        membershipId: key.membershipId,
        pinHash,
      })
      .onConflictDoUpdate({
        target: [
          memberPins.businessId,
          memberPins.storeId,
          memberPins.membershipId,
        ],
        set: {
          pinHash,
          failedAttempts: 0,
          lockedAt: null,
          updatedAt: sql`now()`,
        },
      });
  }

  async setAttempts(
    tx: Tx,
    key: PinKey,
    failedAttempts: number,
    locked: boolean,
  ): Promise<void> {
    await tx.db
      .update(memberPins)
      .set({
        failedAttempts,
        lockedAt: locked ? sql`now()` : null,
        updatedAt: sql`now()`,
      })
      .where(byKey(key));
  }

  /** @returns `false` si no había PIN. */
  async delete(tx: Tx, key: PinKey): Promise<boolean> {
    const { rowCount } = await tx.db.delete(memberPins).where(byKey(key));
    return rowCount === 1;
  }

  /** El estado de todos los PIN del negocio, sin sus hashes. */
  async listByBusiness(tx: Tx, businessId: string): Promise<MemberPin[]> {
    return tx.db
      .select({
        membershipId: memberPins.membershipId,
        storeId: memberPins.storeId,
        locked,
      })
      .from(memberPins)
      .where(eq(memberPins.businessId, businessId))
      .orderBy(asc(memberPins.membershipId), asc(memberPins.storeId));
  }

  /** Quienes pueden ser cajero en el local: activos y con acceso a él. */
  async listCandidates(
    tx: Tx,
    businessId: string,
    storeId: string,
  ): Promise<CashierCandidate[]> {
    return tx.db
      .select({
        membershipId: memberships.id,
        name: users.name,
        hasPin: sql<boolean>`${memberPins.membershipId} IS NOT NULL`,
        locked,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(
        memberPins,
        and(
          eq(memberPins.businessId, memberships.businessId),
          eq(memberPins.membershipId, memberships.id),
          eq(memberPins.storeId, storeId),
        ),
      )
      .where(
        and(
          eq(memberships.businessId, businessId),
          eq(memberships.active, true),
          eq(users.active, true),
          or(
            sql`cardinality(${memberships.storeIds}) = 0`,
            sql`${storeId} = ANY (${memberships.storeIds})`,
          ),
        ),
      )
      .orderBy(asc(users.name), asc(memberships.id));
  }
}
