/**
 * PIN por miembro y local (`member_pins`): va con `TenantDb.run`. Cada consulta
 * filtra además por `business_id`. El hash no sale de este módulo.
 */
import type { CashierCandidate, MemberPinStatus } from '@app/types';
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

const BY_KEY = 'business_id = $1 AND store_id = $2 AND membership_id = $3';

const keyOf = ({ businessId, storeId, membershipId }: PinKey) => [
  businessId,
  storeId,
  membershipId,
];

export class PinRepository {
  /** Deja la fila fija hasta el final de la transacción: nadie cuenta a la vez. */
  async lock(tx: Tx, key: PinKey): Promise<StoredPin | null> {
    const { rows } = await tx.query<StoredPin & object>(
      `SELECT pin_hash AS "pinHash", failed_attempts AS "failedAttempts",
              locked_at IS NOT NULL AS locked
       FROM member_pins WHERE ${BY_KEY} FOR UPDATE`,
      keyOf(key),
    );
    return rows[0] ?? null;
  }

  /** Fija el PIN y empieza a contar de nuevo, sin bloqueo. */
  async save(tx: Tx, key: PinKey, pinHash: string): Promise<void> {
    await tx.query(
      `INSERT INTO member_pins (business_id, store_id, membership_id, pin_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (business_id, store_id, membership_id) DO UPDATE
       SET pin_hash = EXCLUDED.pin_hash, failed_attempts = 0, locked_at = NULL,
           updated_at = now()`,
      [...keyOf(key), pinHash],
    );
  }

  async setAttempts(
    tx: Tx,
    key: PinKey,
    failedAttempts: number,
    locked: boolean,
  ): Promise<void> {
    await tx.query(
      `UPDATE member_pins
       SET failed_attempts = $4,
           locked_at = CASE WHEN $5::boolean THEN now() END, updated_at = now()
       WHERE ${BY_KEY}`,
      [...keyOf(key), failedAttempts, locked],
    );
  }

  /** @returns `false` si no había PIN. */
  async delete(tx: Tx, key: PinKey): Promise<boolean> {
    const { rowCount } = await tx.query(
      `DELETE FROM member_pins WHERE ${BY_KEY}`,
      keyOf(key),
    );
    return rowCount === 1;
  }

  /** El estado de todos los PIN del negocio, sin sus hashes. */
  async listByBusiness(tx: Tx, businessId: string): Promise<MemberPin[]> {
    const { rows } = await tx.query<MemberPin & object>(
      `SELECT membership_id AS "membershipId", store_id AS "storeId",
              locked_at IS NOT NULL AS locked
       FROM member_pins WHERE business_id = $1
       ORDER BY membership_id, store_id`,
      [businessId],
    );
    return rows;
  }

  /** Quienes pueden ser cajero en el local: activos y con acceso a él. */
  async listCandidates(
    tx: Tx,
    businessId: string,
    storeId: string,
  ): Promise<CashierCandidate[]> {
    const { rows } = await tx.query<CashierCandidate & object>(
      `SELECT m.id AS "membershipId", u.name,
              p.membership_id IS NOT NULL AS "hasPin",
              p.locked_at IS NOT NULL AS locked
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN member_pins p ON p.business_id = m.business_id
         AND p.membership_id = m.id AND p.store_id = $2
       WHERE m.business_id = $1 AND m.active AND u.active
         AND (cardinality(m.store_ids) = 0 OR $2 = ANY (m.store_ids))
       ORDER BY u.name, m.id`,
      [businessId, storeId],
    );
    return rows;
  }
}
