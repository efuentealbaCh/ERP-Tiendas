import type { Pool } from 'pg';
import type { ApiEnv } from './config/env.validation';
import { RateLimiter } from './http/rate-limit';
import type { AccessControl, Route } from './http/routes';
import { pingPostgres } from './infra/database/postgres';
import type { PlatformDb, TenantDb } from './infra/database/tenant-db';
import type { Logger } from './infra/logger/logger';
import { valkeyRateLimitStore } from './infra/valkey/fixed-window';
import { pingValkey, type ValkeyClient } from './infra/valkey/valkey';
import { AccountRepository } from './modules/auth/account.repository';
import { authRoutes } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { readSessionCookies } from './modules/auth/cookies';
import { PasswordHasher } from './modules/auth/password';
import { SessionRepository } from './modules/auth/session.repository';
import { AccessTokens } from './modules/auth/tokens';
import { healthRoutes } from './modules/health/health.controller';
import { HealthService } from './modules/health/health.service';
import { MembershipRepository } from './modules/members/membership.repository';
import { MembershipsService } from './modules/members/memberships.service';

export interface ServiceDependencies {
  readonly env: Pick<ApiEnv, 'APP_URL' | 'JWT_ACCESS_SECRET'>;
  /** Pool de `erp_app`, solo para la salud. Los datos van por `tenantDb`. */
  readonly postgres: Pool;
  readonly tenantDb: TenantDb;
  readonly platformDb: PlatformDb;
  readonly valkey: ValkeyClient;
  readonly logger: Logger;
  readonly healthTimeoutMs: number;
  readonly rateLimitTimeoutMs: number;
}

/** Conecta los servicios del dominio con sus controladores y controles. */
export function createServices({
  env,
  postgres,
  tenantDb,
  valkey,
  logger,
  healthTimeoutMs,
  rateLimitTimeoutMs,
}: ServiceDependencies): { routes: Route[]; access: AccessControl } {
  const health = new HealthService(
    [
      {
        name: 'postgres',
        check: () => pingPostgres(postgres, healthTimeoutMs),
      },
      { name: 'valkey', check: () => pingValkey(valkey) },
    ],
    healthTimeoutMs,
    logger,
  );
  const auth = new AuthService({
    db: tenantDb,
    accounts: new AccountRepository(),
    sessions: new SessionRepository(),
    memberships: new MembershipsService(tenantDb, new MembershipRepository()),
    hasher: new PasswordHasher(),
    accessTokens: new AccessTokens(env.JWT_ACCESS_SECRET),
    logger,
  });

  return {
    routes: [...healthRoutes(health), ...authRoutes(auth)],
    access: {
      appOrigin: env.APP_URL,
      limiter: new RateLimiter(valkeyRateLimitStore(valkey), logger, {
        timeoutMs: rateLimitTimeoutMs,
      }),
      authenticate: (request) =>
        auth.authenticate(readSessionCookies(request).accessToken),
    },
  };
}
