/** Cuentas (`users`, tabla global): va con `TenantDb.runGlobal`. */
import { and, asc, eq, sql } from 'drizzle-orm';
import { boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { users } from '../../infra/database/schema';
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

const COLUMNS = {
  id: users.id,
  email: users.email,
  name: users.name,
  passwordHash: users.passwordHash,
  active: users.active,
  isPlatformAdmin: users.isPlatformAdmin,
};

/*
 * Drizzle nombra en un INSERT todas las columnas de la tabla, y PostgreSQL exige
 * permiso sobre cada una aunque vaya `default`. Como el `GRANT INSERT` de
 * `users` es por columna, cada rol inserta con una definición de las suyas.
 */
const time = (name: string) => timestamp(name, { withTimezone: true });
const appInsert = pgTable('users', {
  email: text('email').notNull(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  passwordChangedAt: time('password_changed_at'),
  emailVerifiedAt: time('email_verified_at'),
});
const platformInsert = pgTable('users', {
  email: text('email').notNull(),
  name: text('name').notNull(),
  isPlatformAdmin: boolean('is_platform_admin').notNull(),
});

export class AccountRepository {
  async findByEmail(tx: Tx, email: string): Promise<Account | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(users)
      .where(eq(users.email, email));
    return rows[0] ?? null;
  }

  async findById(tx: Tx, userId: string): Promise<Account | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(users)
      .where(eq(users.id, userId));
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
    const rows = await tx.db
      .select(COLUMNS)
      .from(users)
      .where(eq(users.id, userId))
      .for(mode === 'share' ? 'share' : 'no key update');
    return rows[0] ?? null;
  }

  async updatePassword(tx: Tx, userId: string, hash: string): Promise<void> {
    await tx.db
      .update(users)
      .set({
        passwordHash: hash,
        passwordChangedAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, userId));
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
    const rows = await tx.db
      .insert(appInsert)
      .values({
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        passwordChangedAt: sql`now()`,
        emailVerifiedAt: sql`now()`,
      })
      .returning(COLUMNS);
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
    await tx.db
      .update(users)
      .set({
        passwordHash: data.passwordHash,
        name: data.name,
        passwordChangedAt: sql`now()`,
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, userId));
  }

  /** Va con `PlatformDb`: solo la plataforma crea o marca operadores. */
  async createOperator(tx: Tx, email: string, name: string): Promise<string> {
    const rows = await tx.db
      .insert(platformInsert)
      .values({ email, name, isPlatformAdmin: true })
      .returning({ id: users.id });
    return rows[0]!.id;
  }

  /** Va con `PlatformDb`. */
  async grantPlatformAdmin(tx: Tx, userId: string): Promise<void> {
    await tx.db
      .update(users)
      .set({ isPlatformAdmin: true, updatedAt: sql`now()` })
      .where(eq(users.id, userId));
  }

  /** Los operadores que no están desactivados. */
  async listActiveOperators(tx: Tx): Promise<Account[]> {
    return tx.db
      .select(COLUMNS)
      .from(users)
      .where(and(eq(users.isPlatformAdmin, true), eq(users.active, true)))
      .orderBy(asc(users.createdAt), asc(users.id));
  }
}
