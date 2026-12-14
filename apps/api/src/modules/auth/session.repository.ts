/**
 * Lo que el ERP guarda de las sesiones de Better Auth (tabla global: va con
 * `TenantDb.runGlobal`). Better Auth abre, renueva y cierra la sesión; aquí
 * están el cajero con PIN, la revocación por el ERP y la lectura de quién es la
 * persona en cada solicitud. Todo vencimiento se compara con el reloj de la
 * base.
 */
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import type { ActingScope, SessionIdentity } from '../../http/routes';
import { sessions, users } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

/** Motivos que admite la restricción `sessions_revoked_reason_check`. */
export type RevokedReason = 'password_reset' | 'user_deactivated';

export class SessionRepository {
  /**
   * Revoca todas las sesiones abiertas de la persona. Además las vence: para
   * Better Auth una sesión vencida no existe, ni siquiera en `get-session`.
   */
  async revokeAll(
    tx: Tx,
    userId: string,
    reason: RevokedReason,
  ): Promise<void> {
    await tx.db
      .update(sessions)
      .set({
        revokedAt: sql`now()`,
        revokedReason: reason,
        expiresAt: sql`least(${sessions.expiresAt}, now())`,
      })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  /**
   * Borra las sesiones que dejaron de servir (vencidas o revocadas) hace más de
   * `days` días.
   *
   * @returns Cuántas borró.
   */
  async deleteEnded(tx: Tx, days: number): Promise<number> {
    const { rowCount } = await tx.db
      .delete(sessions)
      .where(
        lt(
          sql`least(${sessions.expiresAt}, ${sessions.revokedAt})`,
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
          gt(sessions.expiresAt, sql`now()`),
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
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, sql`now()`),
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
