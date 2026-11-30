import { Redis } from 'ioredis';
import type { Logger } from '../logger/logger';
import { withDeadline } from '../with-deadline';

export type ValkeyClient = Redis;

/**
 * Conexión de la api a Valkey. Conecta en segundo plano y reintenta sin límite.
 * Mientras no hay conexión los comandos fallan de inmediato, en vez de esperar en
 * una cola.
 */
export function createValkeyClient(url: string, logger: Logger): ValkeyClient {
  const client = new Redis(url, {
    connectionName: 'erp-api',
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 5_000,
    commandTimeout: 5_000,
    // Tras `disconnect()`, plazo para destruir un socket que no se cierra.
    disconnectTimeout: 500,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2_000),
  });

  // Se registra una vez por caída, no en cada reintento. El listener es
  // obligatorio: sin él ioredis escribe con `console.error`.
  let down = false;
  client.on('error', (err) => {
    if (down) return;
    down = true;
    logger.warn({ err }, 'Valkey connection failed; retrying');
  });
  client.on('ready', () => {
    if (down) logger.info('Valkey connection restored');
    down = false;
  });
  return client;
}

/** @throws Si Valkey no responde `PONG`. */
export async function pingValkey(client: ValkeyClient): Promise<void> {
  if ((await client.ping()) !== 'PONG') {
    throw new Error('Unexpected reply to PING');
  }
}

/**
 * Cierra la conexión. `quit()` nunca se resuelve si Valkey no está disponible:
 * solo se usa con el cliente en `ready`, y aun así con plazo (un servidor
 * congelado deja el cliente en `ready`).
 *
 * @throws Si `QUIT` no responde a tiempo; la conexión queda cortada igual.
 */
export async function closeValkeyClient(
  client: ValkeyClient,
  timeoutMs: number,
): Promise<void> {
  if (client.status !== 'ready') {
    client.disconnect();
    return;
  }
  try {
    await withDeadline(client.quit(), timeoutMs, 'Valkey QUIT');
  } catch (error) {
    client.disconnect();
    throw error;
  }
}
