/**
 * La instancia de Better Auth: ingreso con correo y clave, cierre, cambio de
 * clave y sesiones en `sessions`. Lo demás del acceso (invitaciones,
 * recuperación, cajero con PIN, operador) sigue siendo del ERP y usa esta
 * instancia para abrir y leer sesiones.
 */
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@app/types';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { ApiEnv } from '../../config/env.validation';
import { users } from '../../infra/database/schema';
import type { Logger } from '../../infra/logger/logger';
import { betterAuthSchema } from './better-auth-schema';
import type { PasswordHasher } from './password';

/** Una sesión dura 7 días y se alarga cada día que se usa. */
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SESSION_REFRESH_SECONDS = 60 * 60 * 24;

/** Columnas de `sessions` que son del ERP, no de Better Auth. */
const optionalField = (type: 'string' | 'date') =>
  ({ type, required: false, input: false }) as const;

export interface BetterAuthDependencies {
  readonly env: Pick<ApiEnv, 'APP_URL' | 'BETTER_AUTH_SECRET'>;
  /** Pool de `erp_app`. */
  readonly pool: Pool;
  readonly hasher: PasswordHasher;
  readonly logger: Logger;
}

export function createBetterAuth({
  env,
  pool,
  hasher,
  logger,
}: BetterAuthDependencies) {
  const db = drizzle(pool, { schema: betterAuthSchema });

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    // La misma fuente que `assertSameOrigin`.
    trustedOrigins: [env.APP_URL],
    telemetry: { enabled: false },
    // Los límites de solicitudes son los del ERP, en Valkey.
    rateLimit: { enabled: false },
    logger: {
      // Nunca incluyen claves ni correos: solo el mensaje.
      log: (level, message) => {
        if (level === 'debug' || level === 'info') return;
        logger[level === 'error' ? 'error' : 'warn'](
          { component: 'better-auth' },
          message,
        );
      },
    },
    advanced: {
      // Con `NODE_ENV=test` también: las pruebas deben cubrir el CSRF.
      disableOriginCheck: false,
      useSecureCookies: new URL(env.APP_URL).protocol === 'https:',
      // Las columnas son `uuid`.
      database: { generateId: () => Bun.randomUUIDv7() },
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: betterAuthSchema,
      transaction: true,
    }),
    emailAndPassword: {
      enabled: true,
      // Sin registro público: las cuentas nacen con una invitación.
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: (password) => hasher.hash(password),
        verify: ({ hash, password }) => hasher.verify(hash, password),
      },
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: SESSION_REFRESH_SECONDS,
      additionalFields: {
        actingBusinessId: optionalField('string'),
        actingStoreId: optionalField('string'),
        actingMembershipId: optionalField('string'),
        actingSince: optionalField('date'),
        revokedAt: optionalField('date'),
        revokedReason: optionalField('string'),
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Una cuenta desactivada no abre sesión, y se responde como una clave
          // equivocada.
          before: async (session) => {
            const [account] = await db
              .select({ active: users.active })
              .from(users)
              .where(eq(users.id, session.userId));
            if (!account?.active) {
              throw APIError.from('UNAUTHORIZED', {
                code: 'INVALID_EMAIL_OR_PASSWORD',
                message: 'Invalid email or password',
              });
            }
          },
        },
      },
      account: {
        update: {
          // El cambio de clave de Better Auth solo toca `accounts`.
          after: async (account) => {
            if (!account || account.providerId !== 'credential') return;
            await db
              .update(users)
              .set({
                passwordChangedAt: sql`now()`,
                updatedAt: sql`now()`,
              })
              .where(eq(users.id, account.userId));
          },
        },
      },
    },
  });
}

export type BetterAuth = ReturnType<typeof createBetterAuth>;
