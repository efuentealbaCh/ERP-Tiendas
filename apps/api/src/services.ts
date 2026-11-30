import type { Pool } from 'pg';
import type { ApiEnv } from './config/env.validation';
import { RateLimiter } from './http/rate-limit';
import type { AccessControl, Route } from './http/routes';
import { pingPostgres } from './infra/database/postgres';
import type { PlatformDb, TenantDb } from './infra/database/tenant-db';
import type { Logger } from './infra/logger/logger';
import { valkeyRateLimitStore } from './infra/valkey/fixed-window';
import { pingValkey, type ValkeyClient } from './infra/valkey/valkey';
import { AuditLogService } from './modules/audit/audit-log.service';
import { auditRoutes } from './modules/audit/audit.controller';
import { AuditRepository } from './modules/audit/audit.repository';
import { AuditService } from './modules/audit/audit.service';
import { AccountRepository } from './modules/auth/account.repository';
import { authRoutes } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { readSessionCookies } from './modules/auth/cookies';
import { PasswordHasher } from './modules/auth/password';
import { SessionRepository } from './modules/auth/session.repository';
import { AccessTokens } from './modules/auth/tokens';
import { BusinessAccessService } from './modules/businesses/business-access.service';
import { BusinessModuleRepository } from './modules/businesses/business-module.repository';
import { BusinessRepository } from './modules/businesses/business.repository';
import { businessRoutes } from './modules/businesses/businesses.controller';
import { BusinessesService } from './modules/businesses/businesses.service';
import { healthRoutes } from './modules/health/health.controller';
import { HealthService } from './modules/health/health.service';
import { MembershipRepository } from './modules/members/membership.repository';
import { MembershipsService } from './modules/members/memberships.service';
import { StoreRepository } from './modules/stores/store.repository';
import { storeRoutes } from './modules/stores/stores.controller';
import { StoresService } from './modules/stores/stores.service';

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
  const accounts = new AccountRepository();
  const memberships = new MembershipsService(
    tenantDb,
    new MembershipRepository(),
  );
  const auth = new AuthService({
    db: tenantDb,
    accounts,
    sessions: new SessionRepository(),
    memberships,
    hasher: new PasswordHasher(),
    accessTokens: new AccessTokens(env.JWT_ACCESS_SECRET),
    logger,
  });

  const auditRepository = new AuditRepository();
  const audit = new AuditService(auditRepository);
  const businessRepository = new BusinessRepository();
  const modules = new BusinessModuleRepository();
  const storeRepository = new StoreRepository();
  const businessAccess = new BusinessAccessService({
    db: tenantDb,
    businesses: businessRepository,
    modules,
    memberships,
    stores: storeRepository,
    accounts,
  });
  const businesses = new BusinessesService({
    db: tenantDb,
    access: businessAccess,
    businesses: businessRepository,
    modules,
    audit,
  });
  const stores = new StoresService({
    db: tenantDb,
    access: businessAccess,
    stores: storeRepository,
    audit,
  });

  return {
    routes: [
      ...healthRoutes(health),
      ...authRoutes(auth),
      ...businessRoutes(businesses),
      ...storeRoutes(stores),
      ...auditRoutes(new AuditLogService(tenantDb, auditRepository)),
    ],
    access: {
      appOrigin: env.APP_URL,
      limiter: new RateLimiter(valkeyRateLimitStore(valkey), logger, {
        timeoutMs: rateLimitTimeoutMs,
      }),
      authenticate: (request) =>
        auth.authenticate(readSessionCookies(request).accessToken),
      authorizeBusiness: (session, target) =>
        businessAccess.authorize(session, target),
    },
  };
}
