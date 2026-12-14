/**
 * La instancia de Better Auth: ingreso con correo y clave, cierre y cambio de
 * clave en `sessions`. Lo demás del acceso (invitaciones, recuperación, cajero
 * con PIN, operador) sigue siendo del ERP y usa esta instancia para abrir y
 * leer sesiones.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { MAX_PASSWORD_INPUT } from '@app/utils';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { ApiEnv } from '../../config/env.validation';
import { sessions, users } from '../../infra/database/schema';
import type { Logger } from '../../infra/logger/logger';
import { betterAuthSchema } from './better-auth-schema';
import type { PasswordHasher } from './password';

/** Una sesión dura 7 días y se alarga cada día que se usa. */
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SESSION_REFRESH_SECONDS = 60 * 60 * 24;

/** Columnas de `sessions` que son del ERP, no de Better Auth. */
const optionalField = (type: 'string' | 'date') =>
  ({ type, required: false, input: false }) as const;

interface SignInSnapshot {
  readonly userId: string;
  readonly passwordChangedAtMs: number | null;
}

const signInSnapshotStore = new AsyncLocalStorage<SignInSnapshot>();

export interface BetterAuthDependencies {
  readonly env: Pick<ApiEnv, 'APP_URL' | 'BETTER_AUTH_SECRET'>;
  /** Pool de `erp_app`. */
  readonly pool: Pool;
  readonly hasher: PasswordHasher;
  readonly logger: Logger;
}

function invalidCredentialsError() {
  return APIError.from('UNAUTHORIZED', {
    code: 'INVALID_EMAIL_OR_PASSWORD',
    message: 'Invalid email or password',
  });
}

export function createBetterAuth({
  env,
  pool,
  hasher,
  logger,
}: BetterAuthDependencies) {
  const db = drizzle(pool, { schema: betterAuthSchema });

  async function assertAccountUnchanged(userId: string): Promise<boolean> {
    const [account] = await db
      .select({
        active: users.active,
        passwordChangedAt: users.passwordChangedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for('share');
    if (!account?.active) return false;
    const snapshot = signInSnapshotStore.getStore();
    if (snapshot && snapshot.userId === userId) {
      const currentMs = account.passwordChangedAt?.getTime() ?? null;
      if (currentMs !== snapshot.passwordChangedAtMs) return false;
    }
    return true;
  }

  const instance = betterAuth({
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
      // Tope técnico en UTF-16: la política de 15..128 puntos de código tras
      // NFKC la aplica `assertStrongPassword` del ERP al crear o cambiar clave.
      minPasswordLength: 1,
      maxPasswordLength: MAX_PASSWORD_INPUT,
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
          // Comprueba antes de abrir la sesión que la cuenta siga activa y que
          // su clave no haya cambiado mientras se verificaba con argon2id.
          before: async (session) => {
            if (!(await assertAccountUnchanged(session.userId))) {
              throw invalidCredentialsError();
            }
          },
          // Cierra la ventana entre `before` e `INSERT`: si la clave o el
          // estado cambiaron justo ahí, elimina la sesión recién insertada.
          after: async (session) => {
            if (!session) return;
            if (!(await assertAccountUnchanged(session.userId))) {
              await db.delete(sessions).where(eq(sessions.id, session.id));
              throw invalidCredentialsError();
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

  /**
   * Captura `password_changed_at` antes de verificar la clave en `sign-in`,
   * para impedir que un ingreso concurrente con un restablecimiento o cambio de
   * clave deje abierta una sesión basada en el hash anterior.
   */
  async function runWithSignInSnapshot<T>(
    email: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const [account] = await db
      .select({
        id: users.id,
        passwordChangedAt: users.passwordChangedAt,
      })
      .from(users)
      .where(eq(users.email, email));
    if (!account) return work();
    return signInSnapshotStore.run(
      {
        userId: account.id,
        passwordChangedAtMs: account.passwordChangedAt?.getTime() ?? null,
      },
      work,
    );
  }

  return Object.assign(instance, { runWithSignInSnapshot });
}

export type BetterAuth = ReturnType<typeof createBetterAuth>;
