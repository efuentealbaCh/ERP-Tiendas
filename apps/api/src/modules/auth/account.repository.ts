/** Cuentas (`users`, tabla global): va con `TenantDb.runGlobal`. */
import type { Tx } from '../../infra/database/tenant-db';

export interface Account {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  /** `null` mientras la cuenta no se activa. */
  readonly passwordHash: string | null;
  readonly active: boolean;
  readonly isPlatformAdmin: boolean;
}

const SELECT = `
  SELECT id, email, name, password_hash AS "passwordHash", active,
         is_platform_admin AS "isPlatformAdmin"
  FROM users`;

export class AccountRepository {
  async findByEmail(tx: Tx, email: string): Promise<Account | null> {
    const { rows } = await tx.query<Account>(`${SELECT} WHERE email = $1`, [
      email,
    ]);
    return rows[0] ?? null;
  }

  async findById(tx: Tx, userId: string): Promise<Account | null> {
    const { rows } = await tx.query<Account>(`${SELECT} WHERE id = $1`, [
      userId,
    ]);
    return rows[0] ?? null;
  }

  /**
   * Lee la cuenta dejándola fija hasta el final de la transacción.
   *
   * Quien abre una sesión usa `share` y quien cambia la clave `update`: así una
   * sesión no puede nacer de una clave que se está cambiando, y escapar de la
   * revocación. Ninguno bloquea las claves foráneas hacia la cuenta.
   */
  async lock(
    tx: Tx,
    userId: string,
    mode: 'share' | 'update',
  ): Promise<Account | null> {
    const { rows } = await tx.query<Account>(
      `${SELECT} WHERE id = $1 FOR ${mode === 'share' ? 'SHARE' : 'NO KEY UPDATE'}`,
      [userId],
    );
    return rows[0] ?? null;
  }

  async updatePassword(tx: Tx, userId: string, hash: string): Promise<void> {
    await tx.query(
      `UPDATE users
       SET password_hash = $2, password_changed_at = now(), updated_at = now()
       WHERE id = $1`,
      [userId, hash],
    );
  }
}
