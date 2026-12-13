/**
 * Sesiones y sus tokens de renovación (tablas globales: van con
 * `TenantDb.runGlobal`). Todo vencimiento se fija y se compara con el reloj de la
 * base.
 *
 * Para no trabarse entre sí, quien toca una sesión y sus tokens bloquea primero
 * la fila de la sesión.
 */
import { and, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { ActingScope, SessionIdentity } from '../../http/routes';
import { sessions, sessionTokens, users } from '../../infra/database/schema';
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

/** Ni revocada ni vencida. */
const open = () =>
  and(
    isNull(sessions.revokedAt),
    gt(sessions.idleExpiresAt, sql`now()`),
    gt(sessions.absoluteExpiresAt, sql`now()`),
  );

const daysFromNow = (days: number) =>
  sql`now() + make_interval(days => ${days})`;

export class SessionRepository {
  async insert(
    tx: Tx,
    userId: string,
  ): Promise<{ id: string; absoluteExpiresAt: Date }> {
    const rows = await tx.db
      .insert(sessions)
      .values({
        userId,
        idleExpiresAt: daysFromNow(SESSION_IDLE_DAYS),
        absoluteExpiresAt: daysFromNow(SESSION_ABSOLUTE_DAYS),
      })
      .returning({
        id: sessions.id,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
      });
    return rows[0]!;
  }

  async insertToken(tx: Tx, sessionId: string, hash: Buffer): Promise<void> {
    await tx.db.insert(sessionTokens).values({ sessionId, tokenHash: hash });
  }

  /** La sesión de un token, usado o no. No bloquea nada. */
  async findIdByToken(tx: Tx, hash: Buffer): Promise<string | null> {
    const rows = await tx.db
      .select({ sessionId: sessionTokens.sessionId })
      .from(sessionTokens)
      .where(eq(sessionTokens.tokenHash, hash));
    return rows[0]?.sessionId ?? null;
  }

  async lock(tx: Tx, sessionId: string): Promise<LockedSession | null> {
    const rows = await tx.db
      .select({
        id: sessions.id,
        userId: sessions.userId,
        open: sql<boolean>`(${open()})`,
        absoluteExpiresAt: sessions.absoluteExpiresAt,
      })
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .for('update');
    return rows[0] ?? null;
  }

  /**
   * Marca el token como usado. Con la sesión bloqueada, dos intentos con el
   * mismo token no pueden ganar los dos.
   *
   * @returns `false` si ya estaba usado: es un reuso.
   */
  async consumeToken(tx: Tx, hash: Buffer): Promise<boolean> {
    const { rowCount } = await tx.db
      .update(sessionTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(eq(sessionTokens.tokenHash, hash), isNull(sessionTokens.usedAt)),
      );
    return rowCount === 1;
  }

  /** Marca como usados los tokens vigentes de la sesión. */
  async consumeAllTokens(tx: Tx, sessionId: string): Promise<void> {
    await tx.db
      .update(sessionTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(sessionTokens.sessionId, sessionId),
          isNull(sessionTokens.usedAt),
        ),
      );
  }

  /** Corre el vencimiento por falta de uso, sin pasar del absoluto. */
  async touch(tx: Tx, sessionId: string): Promise<void> {
    await tx.db
      .update(sessions)
      .set({
        lastUsedAt: sql`now()`,
        idleExpiresAt: sql`least(${daysFromNow(SESSION_IDLE_DAYS)}, ${sessions.absoluteExpiresAt})`,
      })
      .where(eq(sessions.id, sessionId));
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
    const rows = await tx.db
      .update(sessions)
      .set({ revokedAt: sql`now()`, revokedReason: reason })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
      .returning({ userId: sessions.userId });
    return rows[0]?.userId ?? null;
  }

  async revokeOthers(
    tx: Tx,
    userId: string,
    keepSessionId: string,
    reason: RevokedReason,
  ): Promise<void> {
    await tx.db
      .update(sessions)
      .set({ revokedAt: sql`now()`, revokedReason: reason })
      .where(
        and(
          eq(sessions.userId, userId),
          ne(sessions.id, keepSessionId),
          isNull(sessions.revokedAt),
        ),
      );
  }

  /** Todas las sesiones abiertas de la persona. */
  async revokeAll(
    tx: Tx,
    userId: string,
    reason: RevokedReason,
  ): Promise<void> {
    await tx.db
      .update(sessions)
      .set({ revokedAt: sql`now()`, revokedReason: reason })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  /**
   * Borra las sesiones que dejaron de servir (vencidas o revocadas) hace más de
   * `days` días, junto con sus tokens.
   *
   * @returns Cuántas borró.
   */
  async deleteEnded(tx: Tx, days: number): Promise<number> {
    const { rowCount } = await tx.db
      .delete(sessions)
      .where(
        lt(
          sql`least(${sessions.idleExpiresAt}, ${sessions.absoluteExpiresAt}, ${sessions.revokedAt})`,
          sql`now() - make_interval(days => ${days})`,
        ),
      );
    return rowCount ?? 0;
  }

  /**
   * Deja la sesión como un cajero. Una sesión que ya tiene cajero queda atada a
   * su negocio y su local: la condición va en el `UPDATE`, así dos cambios
   * simultáneos no la mueven.
   *
   * @returns Desde cuándo, o `null` si la sesión se cerró o es de otro local.
   */
  async setCashier(
    tx: Tx,
    sessionId: string,
    cashier: Pick<ActingScope, 'businessId' | 'storeId' | 'membershipId'>,
  ): Promise<Date | null> {
    const rows = await tx.db
      .update(sessions)
      .set({
        actingBusinessId: cashier.businessId,
        actingStoreId: cashier.storeId,
        actingMembershipId: cashier.membershipId,
        actingSince: sql`now()`,
      })
      .where(
        and(
          eq(sessions.id, sessionId),
          isNull(sessions.revokedAt),
          or(
            isNull(sessions.actingBusinessId),
            and(
              eq(sessions.actingBusinessId, cashier.businessId),
              eq(sessions.actingStoreId, cashier.storeId),
            ),
          ),
        ),
      )
      .returning({ since: sessions.actingSince });
    return rows[0]?.since ?? null;
  }

  /**
   * Anula para siempre al cajero de esa membresía en las sesiones que lo tengan:
   * hará falta otro PIN, aunque se reactive. Las columnas del cajero no se
   * vacían, porque la sesión volvería a los permisos de quien la abrió. La marca
   * es `acting_since = 'epoch'`.
   */
  async voidCashier(
    tx: Tx,
    businessId: string,
    membershipId: string,
    storeId: string | null = null,
  ): Promise<void> {
    await tx.db
      .update(sessions)
      .set({ actingSince: sql`'epoch'` })
      .where(
        and(
          eq(sessions.actingBusinessId, businessId),
          eq(sessions.actingMembershipId, membershipId),
          storeId === null ? undefined : eq(sessions.actingStoreId, storeId),
        ),
      );
  }

  /** La sesión vigente de una cuenta activa. Se consulta en cada solicitud. */
  async findIdentity(
    tx: Tx,
    sessionId: string,
    userId: string,
  ): Promise<SessionIdentity | null> {
    const rows = await tx.db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        isPlatformAdmin: users.isPlatformAdmin,
        actingBusinessId: sessions.actingBusinessId,
        actingStoreId: sessions.actingStoreId,
        actingMembershipId: sessions.actingMembershipId,
        actingSince: sessions.actingSince,
        actingVoided: sql<boolean | null>`${sessions.actingSince} = 'epoch'`,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(sessions.userId, userId),
          eq(users.active, true),
          open(),
        ),
      );
    const row = rows[0];
    if (!row) return null;
    const {
      actingBusinessId,
      actingStoreId,
      actingMembershipId,
      actingSince,
      actingVoided,
      ...identity
    } = row;
    return {
      ...identity,
      // La base exige las cuatro o ninguna (`sessions_acting_check`).
      acting: actingMembershipId
        ? {
            businessId: actingBusinessId!,
            storeId: actingStoreId!,
            membershipId: actingMembershipId,
            since: actingSince!,
            voided: actingVoided!,
          }
        : null,
    };
  }
}
