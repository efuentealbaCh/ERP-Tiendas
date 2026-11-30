import type { Pool } from 'pg';
import type { ApiEnv } from './config/env.validation';
import { RateLimiter } from './http/rate-limit';
import type { AccessControl, Route } from './http/routes';
import { pingPostgres } from './infra/database/postgres';
import type { PlatformDb, TenantDb } from './infra/database/tenant-db';
import type { Logger } from './infra/logger/logger';
import type { EmailSender } from './infra/queue/email-queue';
import {
  SESSION_CLEANUP_JOB,
  type ScheduleHandlers,
} from './infra/queue/schedule';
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
import { OneTimeTokenRepository } from './modules/auth/one-time-token.repository';
import { PasswordHasher } from './modules/auth/password';
import { passwordResetRoutes } from './modules/auth/password-reset.controller';
import { PasswordResetService } from './modules/auth/password-reset.service';
import { SessionCleanup } from './modules/auth/session-cleanup';
import { SessionRepository } from './modules/auth/session.repository';
import { AccessTokens } from './modules/auth/tokens';
import { BusinessAccessService } from './modules/businesses/business-access.service';
import { BusinessModuleRepository } from './modules/businesses/business-module.repository';
import { BusinessRepository } from './modules/businesses/business.repository';
import { businessRoutes } from './modules/businesses/businesses.controller';
import { BusinessesService } from './modules/businesses/businesses.service';
import { healthRoutes } from './modules/health/health.controller';
import { HealthService } from './modules/health/health.service';
import { InvitationAcceptanceService } from './modules/members/invitation-acceptance.service';
import { InvitationIssuer } from './modules/members/invitation-issuer';
import { InvitationRepository } from './modules/members/invitation.repository';
import { invitationRoutes } from './modules/members/invitations.controller';
import { InvitationsService } from './modules/members/invitations.service';
import { MembershipRepository } from './modules/members/membership.repository';
import { memberRoutes } from './modules/members/members.controller';
import { MembersService } from './modules/members/members.service';
import { MembershipsService } from './modules/members/memberships.service';
import { PinRepository } from './modules/members/pin.repository';
import { PinsService } from './modules/members/pins.service';
import { platformRoutes } from './modules/platform/platform.controller';
import { createPlatformModule } from './modules/platform/platform.factory';
import { StoreRepository } from './modules/stores/store.repository';
import { storeRoutes } from './modules/stores/stores.controller';
import { StoresService } from './modules/stores/stores.service';

export interface ServiceDependencies {
  readonly env: Pick<ApiEnv, 'APP_URL' | 'JWT_ACCESS_SECRET'>;
  /** La cola de correos. */
  readonly emails: EmailSender;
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
  platformDb,
  valkey,
  emails,
  logger,
  healthTimeoutMs,
  rateLimitTimeoutMs,
}: ServiceDependencies): {
  routes: Route[];
  access: AccessControl;
  schedules: ScheduleHandlers;
} {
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
  const membershipRepository = new MembershipRepository();
  const memberships = new MembershipsService(tenantDb, membershipRepository);
  const sessions = new SessionRepository();
  const oneTimeTokens = new OneTimeTokenRepository();
  const hasher = new PasswordHasher();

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
  const auth = new AuthService({
    db: tenantDb,
    accounts,
    sessions,
    memberships,
    cashiers: businessAccess,
    hasher,
    accessTokens: new AccessTokens(env.JWT_ACCESS_SECRET),
    logger,
  });
  const pinRepository = new PinRepository();
  const members = new MembersService({
    db: tenantDb,
    access: businessAccess,
    memberships: membershipRepository,
    pins: pinRepository,
    stores: storeRepository,
    sessions,
    audit,
  });
  const pins = new PinsService({
    db: tenantDb,
    access: businessAccess,
    pins: pinRepository,
    memberships: membershipRepository,
    accounts,
    sessions,
    hasher,
    audit,
    logger,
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

  const passwordReset = new PasswordResetService({
    db: tenantDb,
    accounts,
    sessions,
    tokens: oneTimeTokens,
    hasher,
    emails,
    appUrl: env.APP_URL,
    logger,
  });
  const invitationRepository = new InvitationRepository();
  const invitations = new InvitationsService({
    db: tenantDb,
    access: businessAccess,
    invitations: invitationRepository,
    issuer: new InvitationIssuer(
      invitationRepository,
      audit,
      emails,
      env.APP_URL,
    ),
    memberships,
    stores: storeRepository,
    businesses: businessRepository,
    audit,
  });
  const acceptance = new InvitationAcceptanceService({
    db: tenantDb,
    invitations: invitationRepository,
    businesses: businessRepository,
    stores: storeRepository,
    accounts,
    memberships,
    hasher,
    audit,
    auth,
    logger,
  });
  const { platform } = createPlatformModule({
    db: platformDb,
    emails,
    appUrl: env.APP_URL,
  });
  const cleanup = new SessionCleanup(tenantDb, sessions, oneTimeTokens, logger);

  return {
    schedules: { [SESSION_CLEANUP_JOB]: () => cleanup.run() },
    routes: [
      ...healthRoutes(health),
      ...authRoutes(auth),
      ...passwordResetRoutes(passwordReset),
      ...invitationRoutes(invitations, acceptance),
      ...memberRoutes(members, pins),
      ...platformRoutes(platform),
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
