import type { Pool } from 'pg';
import type { Route } from './http/routes';
import { pingPostgres } from './infra/database/postgres';
import type { PlatformDb, TenantDb } from './infra/database/tenant-db';
import type { Logger } from './infra/logger/logger';
import { pingValkey, type ValkeyClient } from './infra/valkey/valkey';
import { healthRoutes } from './modules/health/health.controller';
import { HealthService } from './modules/health/health.service';

export interface ServiceDependencies {
  /** Pool de `erp_app`, solo para la salud. Los datos van por `tenantDb`. */
  readonly postgres: Pool;
  readonly tenantDb: TenantDb;
  readonly platformDb: PlatformDb;
  readonly valkey: ValkeyClient;
  readonly logger: Logger;
  readonly healthTimeoutMs: number;
}

/** Conecta los servicios del dominio con sus controladores. */
export function createRoutes({
  postgres,
  valkey,
  logger,
  healthTimeoutMs,
}: ServiceDependencies): Route[] {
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
  return [...healthRoutes(health)];
}
