/**
 * Sesiones y sus tokens de renovación (tablas globales: van con
 * `TenantDb.runGlobal`). Todo vencimiento se fija y se compara con el reloj de la
 * base.
 *
 * Para no trabarse entre sí, quien toca una sesión y sus tokens bloquea primero
 * la fila de la sesión.
 */
import type { SessionIdentity } from '../../http/routes';
import type { Tx } from '../../infra/database/tenant-db';
import { SESSION_ABSOLUTE_DAYS, SESSION_IDLE_DAYS } from './session-policy';

/** Motivos que admite la restricción `sessions_revoked_reason_check`. */
export type RevokedReason =
  | 'logout'
  | 'reuse'
  | 'password_changed'
  | 'password_reset'
  | 'user_deactivated';

export interface LockedSession {
  readonly id: string;
  readonly userId: string;
  /** Ni revocada ni vencida. */
  readonly open: boolean;
  readonly absoluteExpiresAt: Date;
}

interface ActingColumns {
  readonly actingBusinessId: string | null;
  readonly actingStoreId: string | null;
  readonly actingMembershipId: string | null;
}

const OPEN = `s.revoked_at IS NULL AND s.idle_expires_at > now()
  AND s.absolute_expires_at > now()`;

export class SessionRepository {
  async insert(
    tx: Tx,
    userId: string,
  ): Promise<{ id: string; absoluteExpiresAt: Date }> {
    const { rows } = await tx.query<{ id: string; absoluteExpiresAt: Date }>(
      `INSERT INTO sessions (user_id, idle_expires_at, absolute_expires_at)
       VALUES ($1, now() + make_interval(days => $2),
               now() + make_interval(days => $3))
       RETURNING id, absolute_expires_at AS "absoluteExpiresAt"`,
      [userId, SESSION_IDLE_DAYS, SESSION_ABSOLUTE_DAYS],
    );
    return rows[0]!;
  }

  async insertToken(tx: Tx, sessionId: string, hash: Buffer): Promise<void> {
    await tx.query(
      'INSERT INTO session_tokens (session_id, token_hash) VALUES ($1, $2)',
      [sessionId, hash],
    );
  }

  /** La sesión de un token, usado o no. No bloquea nada. */
  async findIdByToken(tx: Tx, hash: Buffer): Promise<string | null> {
    const { rows } = await tx.query<{ sessionId: string }>(
      `SELECT session_id AS "sessionId" FROM session_tokens
       WHERE token_hash = $1`,
      [hash],
    );
    return rows[0]?.sessionId ?? null;
  }

  async lock(tx: Tx, sessionId: string): Promise<LockedSession | null> {
    const { rows } = await tx.query<LockedSession>(
      `SELECT s.id, s.user_id AS "userId", (${OPEN}) AS open,
              s.absolute_expires_at AS "absoluteExpiresAt"
       FROM sessions s WHERE s.id = $1 FOR UPDATE`,
      [sessionId],
    );
    return rows[0] ?? null;
  }

  /**
   * Marca el token como usado. Con la sesión bloqueada, dos intentos con el
   * mismo token no pueden ganar los dos.
   *
   * @returns `false` si ya estaba usado: es un reuso.
   */
  async consumeToken(tx: Tx, hash: Buffer): Promise<boolean> {
    const { rowCount } = await tx.query(
      `UPDATE session_tokens SET used_at = now()
       WHERE token_hash = $1 AND used_at IS NULL`,
      [hash],
    );
    return rowCount === 1;
  }

  /** Marca como usados los tokens vigentes de la sesión. */
  async consumeAllTokens(tx: Tx, sessionId: string): Promise<void> {
    await tx.query(
      `UPDATE session_tokens SET used_at = now()
       WHERE session_id = $1 AND used_at IS NULL`,
      [sessionId],
    );
  }

  /** Corre el vencimiento por falta de uso, sin pasar del absoluto. */
  async touch(tx: Tx, sessionId: string): Promise<void> {
    await tx.query(
      `UPDATE sessions
       SET last_used_at = now(),
           idle_expires_at =
             LEAST(now() + make_interval(days => $2), absolute_expires_at)
       WHERE id = $1`,
      [sessionId, SESSION_IDLE_DAYS],
    );
  }

  /**
   * Revoca la sesión si seguía abierta; una ya revocada conserva su motivo.
   *
   * @returns De quién era, o `null` si no se revocó nada.
   */
  async revoke(
    tx: Tx,
    sessionId: string,
    reason: RevokedReason,
  ): Promise<string | null> {
    const { rows } = await tx.query<{ userId: string }>(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = $2
       WHERE id = $1 AND revoked_at IS NULL
       RETURNING user_id AS "userId"`,
      [sessionId, reason],
    );
    return rows[0]?.userId ?? null;
  }

  async revokeOthers(
    tx: Tx,
    userId: string,
    keepSessionId: string,
    reason: RevokedReason,
  ): Promise<void> {
    await tx.query(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = $3
       WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [userId, keepSessionId, reason],
    );
  }

  /** Todas las sesiones abiertas de la persona. */
  async revokeAll(
    tx: Tx,
    userId: string,
    reason: RevokedReason,
  ): Promise<void> {
    await tx.query(
      `UPDATE sessions SET revoked_at = now(), revoked_reason = $2
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, reason],
    );
  }

  /**
   * Borra las sesiones que dejaron de servir (vencidas o revocadas) hace más de
   * `days` días, junto con sus tokens.
   *
   * @returns Cuántas borró.
   */
  async deleteEnded(tx: Tx, days: number): Promise<number> {
    const { rowCount } = await tx.query(
      `DELETE FROM sessions
       WHERE LEAST(idle_expires_at, absolute_expires_at, revoked_at)
             < now() - make_interval(days => $1)`,
      [days],
    );
    return rowCount;
  }

  /** La sesión vigente de una cuenta activa. Se consulta en cada solicitud. */
  async findIdentity(
    tx: Tx,
    sessionId: string,
    userId: string,
  ): Promise<SessionIdentity | null> {
    const { rows } = await tx.query<
      Omit<SessionIdentity, 'acting'> & ActingColumns
    >(
      `SELECT s.id AS "sessionId", u.id AS "userId", u.name, u.email,
              u.is_platform_admin AS "isPlatformAdmin",
              s.acting_business_id AS "actingBusinessId",
              s.acting_store_id AS "actingStoreId",
              s.acting_membership_id AS "actingMembershipId"
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2 AND u.active AND ${OPEN}`,
      [sessionId, userId],
    );
    const row = rows[0];
    if (!row) return null;
    const { actingBusinessId, actingStoreId, actingMembershipId, ...identity } =
      row;
    return {
      ...identity,
      // La base exige las tres o ninguna (`sessions_acting_check`).
      acting: actingMembershipId
        ? {
            businessId: actingBusinessId!,
            storeId: actingStoreId!,
            membershipId: actingMembershipId,
          }
        : null,
    };
  }
}
