/**
 * Las capas de la api: la infraestructura, los servicios del dominio y lo que
 * sale de ellos (rutas, controles de acceso y tareas).
 */
import { fromNodeHeaders } from 'better-auth/node';
import { Context, Effect, Layer } from 'effect';
import type { Pool } from 'pg';
import type { ApiEnv } from './config/env.validation';
import { RateLimiter } from './http/rate-limit';
import type { AccessControl, Route } from './http/routes';
import {
  AppConfigService,
  BetterAuthService,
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
import { MediaStorage } from './infra/storage/media-storage';
import { mediaUrlOf } from './infra/storage/media-urls';
import {
  SESSION_CLEANUP_JOB,
  type ScheduleHandlers,
} from './infra/queue/schedule';
import { valkeyRateLimitStore } from './infra/valkey/fixed-window';
import { pingValkey, type ValkeyClient } from './infra/valkey/valkey';
import { agendaRoutes } from './modules/agenda/agenda.controller';
import { AgendaService } from './modules/agenda/agenda.service';
import { AuditLogService } from './modules/audit/audit-log.service';
import { auditRoutes } from './modules/audit/audit.controller';
import { AuditService } from './modules/audit/audit.service';
import { authRoutes } from './modules/auth/auth.controller';
import { AuthService } from './modules/auth/auth.service';
import { createBetterAuth } from './modules/auth/better-auth';
import { PasswordHasher } from './modules/auth/password';
import { passwordResetRoutes } from './modules/auth/password-reset.controller';
import { PasswordResetService } from './modules/auth/password-reset.service';
import { SessionCleanup } from './modules/auth/session-cleanup';
import { BusinessAccessService } from './modules/businesses/business-access.service';
import { businessRoutes } from './modules/businesses/businesses.controller';
import { BusinessesService } from './modules/businesses/businesses.service';
import { catalogRoutes } from './modules/catalog/catalog.controller';
import { CategoriesService } from './modules/catalog/categories.service';
import { ItemsService } from './modules/catalog/items.service';
import { StorePricesService } from './modules/catalog/store-prices.service';
import { customerRoutes } from './modules/customers/customers.controller';
import { CustomersService } from './modules/customers/customers.service';
import { dashboardRoutes } from './modules/dashboard/dashboard.controller';
import { DashboardService } from './modules/dashboard/dashboard.service';
import { healthRoutes } from './modules/health/health.controller';
import {
  HealthService,
  makeHealthService,
} from './modules/health/health.service';
import { inventoryRoutes } from './modules/inventory/inventory.controller';
import { StockService } from './modules/inventory/stock.service';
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
import { posRoutes } from './modules/pos/pos.controller';
import { SalesService } from './modules/pos/sales.service';
import { storeRoutes } from './modules/stores/stores.controller';
import { StoresService } from './modules/stores/stores.service';

export interface ServiceDependencies {
  readonly env: Pick<ApiEnv, 'NODE_ENV' | 'APP_URL' | 'BETTER_AUTH_SECRET'>;
  /** La cola de correos. */
  readonly emails: EmailSender;
  /** Las fotos en Garage. */
  readonly media: MediaStorage['Service'];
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
  media,
  postgres,
  tenantDb,
  platformDb,
  valkey,
  logger,
  healthTimeoutMs,
}: ServiceDependencies) {
  // Uno solo por proceso: calcula su hash señuelo al crearse, y Better Auth
  // usa el mismo para verificar claves.
  const hasher = new PasswordHasher();
  return Layer.mergeAll(
    Layer.succeed(TenantDbService, tenantDb),
    Layer.succeed(PlatformDbService, platformDb),
    Layer.succeed(EmailSenderService, emails),
    Layer.succeed(MediaStorage, media),
    Layer.succeed(LoggerService, logger),
    Layer.succeed(AppConfigService, {
      appUrl: env.APP_URL,
      mediaUrl: mediaUrlOf(env),
    }),
    Layer.succeed(PasswordHasherService, hasher),
    Layer.sync(BetterAuthService, () =>
      createBetterAuth({ env, pool: postgres, hasher, logger }),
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
  CategoriesService.layer,
  ItemsService.layer,
  StorePricesService.layer,
  DashboardService.layer,
  StockService.layer,
  SalesService.layer,
  AgendaService.layer,
  CustomersService.layer,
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
      const betterAuth = yield* BetterAuthService;
      const businessAccess = yield* BusinessAccessService;
      const cleanup = yield* SessionCleanup;

      return {
        schedules: {
          [SESSION_CLEANUP_JOB]: () => runDomain(cleanup.run()),
        },
        routes: [
          ...healthRoutes(yield* HealthService),
          ...authRoutes(auth, betterAuth),
          ...passwordResetRoutes(yield* PasswordResetService),
          ...invitationRoutes(
            yield* InvitationsService,
            yield* InvitationAcceptanceService,
          ),
          ...memberRoutes(yield* MembersService, yield* PinsService),
          ...platformRoutes(yield* PlatformService),
          ...businessRoutes(yield* BusinessesService),
          ...storeRoutes(yield* StoresService),
          ...catalogRoutes({
            categories: yield* CategoriesService,
            items: yield* ItemsService,
            storePrices: yield* StorePricesService,
          }),
          ...dashboardRoutes(yield* DashboardService),
          ...inventoryRoutes(yield* StockService),
          ...posRoutes(yield* SalesService),
          ...agendaRoutes(yield* AgendaService),
          ...customerRoutes(yield* CustomersService),
          ...auditRoutes(yield* AuditLogService),
        ],
        access: {
          appOrigin: env.APP_URL,
          limiter: new RateLimiter(valkeyRateLimitStore(valkey), logger, {
            timeoutMs: rateLimitTimeoutMs,
            // La web en desarrollo entra sola y cambia de rol sin parar.
            unlimited: env.NODE_ENV === 'development' ? ['login'] : [],
          }),
          authenticate: async (request, response) => {
            const authenticated = await runDomain(
              auth.authenticate(fromNodeHeaders(request.headers)),
            );
            if (!authenticated) return null;
            for (const cookie of authenticated.cookies) {
              response.append('Set-Cookie', cookie);
            }
            return authenticated.identity;
          },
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
