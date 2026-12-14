/**
 * Lo que Better Auth ve de la base. `erp_app` no puede escribir `is_platform_admin`
 * ni `active` de `users`, y Drizzle nombra en cada INSERT y UPDATE todas las
 * columnas de la tabla que se le da. Por eso `user` es una vista reducida de
 * `users`, sin esas dos: así lo que Better Auth escriba nunca falla con
 * `permission denied`.
 */
import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { accounts, sessions, verifications } from '../../infra/database/schema';

const time = (name: string) => timestamp(name, { withTimezone: true });

const user = pgTable('users', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
});

/** Los modelos de Better Auth (`user`, `session`, `account`, `verification`). */
export const betterAuthSchema = {
  user,
  session: sessions,
  account: accounts,
  verification: verifications,
};
