/**
 * Enlaces de un solo uso (`one_time_tokens`, tabla global): recuperación de
 * clave y activación de operadores. Va con `TenantDb.runGlobal` o, para la
 * activación, con `PlatformDb`. Todo vencimiento se compara con el reloj de la
 * base.
 */
import { INVITATION_TTL_HOURS, type OneTimeTokenPurpose } from '@app/types';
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
    const { rows } = await tx.query<{ id: string; expiresAt: Date }>(
      `INSERT INTO one_time_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(hours => $4))
       RETURNING id, expires_at AS "expiresAt"`,
      // El mismo plazo que las invitaciones: 24 horas.
      [userId, purpose, hash, INVITATION_TTL_HOURS],
    );
    return rows[0]!;
  }

  async findUsable(tx: Tx, hash: Buffer): Promise<UsableLink | null> {
    const { rows } = await tx.query<UsableLink & object>(
      `SELECT t.id, t.user_id AS "userId", t.purpose,
              t.expires_at AS "expiresAt", u.email, u.name,
              u.password_hash IS NOT NULL AS "hasPassword"
       FROM one_time_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > now()
         AND u.active`,
      [hash],
    );
    return rows[0] ?? null;
  }

  /** @returns `false` si ya se usó o venció. */
  async consume(tx: Tx, id: string): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE one_time_tokens SET used_at = now()
       WHERE id = $1 AND used_at IS NULL AND expires_at > now()`,
      [id],
    );
    return rowCount === 1;
  }

  /** Deja sin efecto los enlaces sin usar de la persona. */
  async invalidate(
    tx: Tx,
    userId: string,
    purpose?: OneTimeTokenPurpose,
  ): Promise<void> {
    await tx.query(
      `UPDATE one_time_tokens SET used_at = now()
       WHERE user_id = $1 AND used_at IS NULL
         AND ($2::text IS NULL OR purpose = $2)`,
      [userId, purpose ?? null],
    );
  }

  /** @returns Cuántos borró. */
  async deleteExpired(tx: Tx): Promise<number> {
    const { rowCount } = await tx.query(
      'DELETE FROM one_time_tokens WHERE expires_at <= now()',
    );
    return rowCount;
  }
}
