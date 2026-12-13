/**
 * Las capas de la api: la infraestructura, los servicios del dominio y lo que
 * sale de ellos (rutas, controles de acceso y tareas).
 */
import { Context, Effect, Layer } from 'effect';
import type { Pool } from 'pg';
import type { ApiEnv } from './config/env.validation';
import { RateLimiter } from './http/rate-limit';
import type { AccessControl, Route } from './http/routes';
import {
  AccessTokensService,
  AppConfigService,
  EmailSenderService,
  LoggerService,
  PasswordHasherService,
  PlatformDbService,
  TenantDbService,
} from './infra/context';
import { pingPostgres } from './infra/database/postgres';
import type { PlatformDb, TenantDb } from './infra/database/tenant-db';
import { runDomain } from './infra/effect';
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
import { AuditService } from './modules/audit/audit.service';
import { authRoutes } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { readSessionCookies } from './modules/auth/cookies';
import { PasswordHasher } from './modules/auth/password';
import { passwordResetRoutes } from './modules/auth/password-reset.controller';
import { PasswordResetService } from './modules/auth/password-reset.service';
import { SessionCleanup } from './modules/auth/session-cleanup';
import { AccessTokens } from './modules/auth/tokens';
import { BusinessAccessService } from './modules/businesses/business-access.service';
import { businessRoutes } from './modules/businesses/businesses.controller';
import { BusinessesService } from './modules/businesses/businesses.service';
import { healthRoutes } from './modules/health/health.controller';
import {
  HealthService,
  makeHealthService,
} from './modules/health/health.service';
import { InvitationAcceptanceService } from './modules/members/invitation-acceptance.service';
import { InvitationIssuer } from './modules/members/invitation-issuer';
import { invitationRoutes } from './modules/members/invitations.controller';
import { InvitationsService } from './modules/members/invitations.service';
import { memberRoutes } from './modules/members/members.controller';
import { MembersService } from './modules/members/members.service';
import { MembershipsService } from './modules/members/memberships.service';
import { PinsService } from './modules/members/pins.service';
import { platformRoutes } from './modules/platform/platform.controller';
import { platformLayer } from './modules/platform/platform.factory';
import { PlatformService } from './modules/platform/platform.service';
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

export class ApiWiring extends Context.Service<
  ApiWiring,
  {
    readonly routes: Route[];
    readonly access: AccessControl;
    readonly schedules: ScheduleHandlers;
  }
>()('@app/api/ApiWiring') {}

function infraLayer({
  env,
  emails,
  postgres,
  tenantDb,
  platformDb,
  valkey,
  logger,
  healthTimeoutMs,
}: ServiceDependencies) {
  return Layer.mergeAll(
    Layer.succeed(TenantDbService, tenantDb),
    Layer.succeed(PlatformDbService, platformDb),
    Layer.succeed(EmailSenderService, emails),
    Layer.succeed(LoggerService, logger),
    Layer.succeed(AppConfigService, { appUrl: env.APP_URL }),
    Layer.sync(PasswordHasherService, () => new PasswordHasher()),
    Layer.sync(
      AccessTokensService,
      () => new AccessTokens(env.JWT_ACCESS_SECRET),
    ),
    Layer.sync(HealthService, () =>
      makeHealthService(
        [
          {
            name: 'postgres',
            check: () => pingPostgres(postgres, healthTimeoutMs),
          },
          { name: 'valkey', check: () => pingValkey(valkey) },
        ],
        healthTimeoutMs,
        logger,
      ),
    ),
  );
}

// Cada `provideMerge` satisface lo que piden las capas de arriba.
const domainLayer = Layer.mergeAll(
  AuditLogService.layer,
  BusinessesService.layer,
  StoresService.layer,
  MembersService.layer,
  PinsService.layer,
  InvitationsService.layer,
  InvitationAcceptanceService.layer,
  PasswordResetService.layer,
  SessionCleanup.layer,
).pipe(
  Layer.provideMerge(Layer.mergeAll(InvitationIssuer.layer, AuthService.layer)),
  Layer.provideMerge(BusinessAccessService.layer),
  Layer.provideMerge(
    Layer.mergeAll(MembershipsService.layer, AuditService.layer),
  ),
);

/** Conecta los servicios del dominio con sus controladores y controles. */
export function apiWiringLayer(dependencies: ServiceDependencies) {
  const { env, valkey, logger, rateLimitTimeoutMs } = dependencies;

  return Layer.effect(
    ApiWiring,
    Effect.gen(function* () {
      const auth = yield* AuthService;
      const businessAccess = yield* BusinessAccessService;
      const cleanup = yield* SessionCleanup;

      return {
        schedules: {
          [SESSION_CLEANUP_JOB]: () => runDomain(cleanup.run()),
        },
        routes: [
          ...healthRoutes(yield* HealthService),
          ...authRoutes(auth),
          ...passwordResetRoutes(yield* PasswordResetService),
          ...invitationRoutes(
            yield* InvitationsService,
            yield* InvitationAcceptanceService,
          ),
          ...memberRoutes(yield* MembersService, yield* PinsService),
          ...platformRoutes(yield* PlatformService),
          ...businessRoutes(yield* BusinessesService),
          ...storeRoutes(yield* StoresService),
          ...auditRoutes(yield* AuditLogService),
        ],
        access: {
          appOrigin: env.APP_URL,
          limiter: new RateLimiter(valkeyRateLimitStore(valkey), logger, {
            timeoutMs: rateLimitTimeoutMs,
          }),
          authenticate: (request) =>
            runDomain(
              auth.authenticate(readSessionCookies(request).accessToken),
            ),
          authorizeBusiness: (session, target) =>
            runDomain(businessAccess.authorize(session, target)),
        },
      };
    }),
  ).pipe(
    Layer.provide(Layer.mergeAll(domainLayer, platformLayer)),
    // También da `HealthService`, que no depende de las demás.
    Layer.provide(infraLayer(dependencies)),
  );
}

/** Lo mismo, fuera del runtime de la api: para las pruebas. */
export function createServices(dependencies: ServiceDependencies) {
  return Effect.runSync(
    Effect.provide(Effect.service(ApiWiring), apiWiringLayer(dependencies)),
  );
}
