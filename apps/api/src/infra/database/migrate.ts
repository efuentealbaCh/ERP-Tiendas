/**
 * Paso de migraciones (`pnpm db:migrate`; en Compose, el servicio `migrate`). Es
 * un proceso aparte: el único que usa la credencial de `erp_owner`.
 */
import { parseMigrationsEnv } from '../../config/env.validation';
import { createLogger, type Logger } from '../logger/logger';
import { runMigrations } from './migrator';

const SERVICE = 'api-migrate';
let logger: Logger = createLogger({ service: SERVICE, level: 'info' });

async function main(): Promise<void> {
  const env = parseMigrationsEnv(process.env);
  logger = createLogger({ service: SERVICE, level: env.LOG_LEVEL });
  const applied = await runMigrations({
    connectionString: env.DATABASE_URL_MIGRATIONS,
    logger,
  });
  logger.info({ applied: applied.length }, 'Database is up to date');
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Migration step failed');
  process.exitCode = 1;
});
