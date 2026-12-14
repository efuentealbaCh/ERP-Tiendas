/**
 * Cuentas (`users`, tabla global): va con `TenantDb.runGlobal`. La clave vive en
 * `accounts`, que solo lee y escribe `erp_app`: los métodos de la clave no
 * sirven con `PlatformDb`.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { accounts, users } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export interface Account {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  /** Falso mientras la cuenta no se activa (un operador nuevo). */
  readonly hasPassword: boolean;
  readonly active: boolean;
  readonly isPlatformAdmin: boolean;
}

const COLUMNS = {
  id: users.id,
  email: users.email,
  name: users.name,
  // `accounts` no es de la plataforma: la clave se marca también aquí.
  hasPassword: sql<boolean>`${users.passwordChangedAt} IS NOT NULL`,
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
  passwordChangedAt: time('password_changed_at'),
  emailVerifiedAt: time('email_verified_at'),
  emailVerified: boolean('email_verified').notNull(),
});
const platformInsert = pgTable('users', {
  email: text('email').notNull(),
  name: text('name').notNull(),
  isPlatformAdmin: boolean('is_platform_admin').notNull(),
});

/** `provider_id` de la clave, como lo nombra Better Auth. */
const CREDENTIAL = 'credential';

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

  /** El hash de la clave, o `null` si la cuenta no tiene una. */
  async findPasswordHash(tx: Tx, userId: string): Promise<string | null> {
    const rows = await tx.db
      .select({ password: accounts.password })
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.providerId, CREDENTIAL),
          eq(accounts.accountId, userId),
        ),
      );
    return rows[0]?.password ?? null;
  }

  /** Como Better Auth: una fila `credential` por cuenta, con su id como `accountId`. */
  private async saveCredential(
    tx: Tx,
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await tx.db
      .insert(accounts)
      .values({
        userId,
        accountId: userId,
        providerId: CREDENTIAL,
        password: passwordHash,
      })
      .onConflictDoUpdate({
        target: [accounts.providerId, accounts.accountId],
        set: { password: passwordHash, updatedAt: sql`now()` },
      });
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
        passwordChangedAt: sql`now()`,
        emailVerifiedAt: sql`now()`,
        emailVerified: true,
      })
      .returning(COLUMNS);
    const account = rows[0]!;
    await this.saveCredential(tx, account.id, data.passwordHash);
    return account;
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
        name: data.name,
        passwordChangedAt: sql`now()`,
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
        emailVerified: true,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, userId));
    await this.saveCredential(tx, userId, data.passwordHash);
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
