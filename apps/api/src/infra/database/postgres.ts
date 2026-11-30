import { Pool } from 'pg';
import type { Logger } from '../logger/logger';
import { withDeadline } from '../with-deadline';

const CONNECT_TIMEOUT_MS = 5_000;
const STATEMENT_TIMEOUT_MS = 30_000;

export interface PostgresPoolOptions {
  /** Nombre visible en `pg_stat_activity`. */
  readonly applicationName?: string;
  readonly max?: number;
}

/**
 * Pool de PostgreSQL: el de la api (rol `erp_app`) o el de la plataforma
 * (`erp_platform`, más chico). No conecta al crearse: la api arranca aunque
 * PostgreSQL no responda todavía y `/api/health` lo refleja.
 */
export function createPostgresPool(
  connectionString: string,
  logger: Logger,
  { applicationName = 'erp-api', max = 10 }: PostgresPoolOptions = {},
): Pool {
  const pool = new Pool({
    connectionString,
    application_name: applicationName,
    max,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    // El servidor corta la sentencia; si no responde, la corta el cliente.
    statement_timeout: STATEMENT_TIMEOUT_MS,
    query_timeout: STATEMENT_TIMEOUT_MS + 5_000,
  });
  // Sin este manejador, perder una conexión inactiva derriba el proceso.
  pool.on('error', (err) => {
    logger.warn(
      { err, pool: applicationName },
      'Idle PostgreSQL connection lost',
    );
  });
  return pool;
}

/**
 * Consulta mínima para saber si PostgreSQL responde.
 *
 * @param timeoutMs Plazo de la consulta; al vencer, el pool descarta la conexión.
 */
export async function pingPostgres(
  pool: Pool,
  timeoutMs: number,
): Promise<void> {
  const query = { text: 'SELECT 1', query_timeout: timeoutMs };
  await pool.query(query);
}

/**
 * Cierra el pool. `end()` espera a las conexiones en uso, así que tiene plazo:
 * una base que no responde no puede dejar colgado el apagado.
 *
 * @throws Si no termina dentro del plazo.
 */
export async function closePostgresPool(
  pool: Pool,
  timeoutMs: number,
): Promise<void> {
  await withDeadline(pool.end(), timeoutMs, 'Closing the PostgreSQL pool');
}
