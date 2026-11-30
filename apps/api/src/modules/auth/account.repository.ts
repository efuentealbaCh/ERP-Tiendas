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

const COLUMNS = `id, email, name, password_hash AS "passwordHash", active,
  is_platform_admin AS "isPlatformAdmin"`;
const SELECT = `SELECT ${COLUMNS} FROM users`;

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

  /**
   * Una cuenta que nace al aceptar una invitación: con su clave y con el correo
   * comprobado.
   */
  async createVerified(
    tx: Tx,
    data: {
      readonly email: string;
      readonly name: string;
      readonly passwordHash: string;
    },
  ): Promise<Account> {
    const { rows } = await tx.query<Account>(
      `INSERT INTO users (email, name, password_hash, password_changed_at,
         email_verified_at)
       VALUES ($1, $2, $3, now(), now()) RETURNING ${COLUMNS}`,
      [data.email, data.name, data.passwordHash],
    );
    return rows[0]!;
  }

  /**
   * Fija la clave con un enlace enviado por correo, que además comprueba el
   * correo. La activación de un operador trae también su nombre.
   */
  async resetPassword(
    tx: Tx,
    userId: string,
    data: { readonly passwordHash: string; readonly name: string },
  ): Promise<void> {
    await tx.query(
      `UPDATE users
       SET password_hash = $2, name = $3, password_changed_at = now(),
           email_verified_at = COALESCE(email_verified_at, now()),
           updated_at = now()
       WHERE id = $1`,
      [userId, data.passwordHash, data.name],
    );
  }

  /** Va con `PlatformDb`: solo la plataforma crea o marca operadores. */
  async createOperator(tx: Tx, email: string, name: string): Promise<string> {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO users (email, name, is_platform_admin)
       VALUES ($1, $2, true) RETURNING id`,
      [email, name],
    );
    return rows[0]!.id;
  }

  /** Va con `PlatformDb`. */
  async grantPlatformAdmin(tx: Tx, userId: string): Promise<void> {
    await tx.query(
      `UPDATE users SET is_platform_admin = true, updated_at = now()
       WHERE id = $1`,
      [userId],
    );
  }

  /** Los operadores que no están desactivados. */
  async listActiveOperators(tx: Tx): Promise<Account[]> {
    const { rows } = await tx.query<Account>(
      `${SELECT} WHERE is_platform_admin AND active ORDER BY created_at, id`,
    );
    return rows;
  }
}
