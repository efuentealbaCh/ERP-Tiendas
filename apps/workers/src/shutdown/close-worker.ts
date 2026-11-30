import type { Logger } from '../logging/logger';
import { settlesWithin } from './deadline';

/** Plazos de apagado, en milisegundos. */
export interface ShutdownTimeouts {
  /** Con Valkey disponible: tiempo para que terminen los trabajos en curso. */
  drainMs: number;
  /** Sin Valkey no se puede confirmar ningún trabajo: se espera poco. */
  offlineMs: number;
}

export const DEFAULT_SHUTDOWN_TIMEOUTS: ShutdownTimeouts = {
  drainMs: 25_000,
  offlineMs: 2_000,
};

const FORCED_CLOSE_MS = 1_000;

export interface ClosableWorker {
  readonly name: string;
  close(): Promise<void>;
}

export interface WorkerConnections {
  allReady(): boolean;
  disconnectAll(): void;
}

/**
 * Cierra un worker dejando terminar sus trabajos en curso, sin superar nunca el
 * plazo. Si se agota, corta las conexiones: un trabajo sin confirmar pierde su
 * bloqueo y BullMQ lo vuelve a entregar (por eso todo procesador es idempotente).
 *
 * @returns `true` si el cierre fue ordenado y `false` si hubo que forzarlo o
 * falló.
 */
export async function closeWorker(
  worker: ClosableWorker,
  connections: WorkerConnections,
  timeouts: ShutdownTimeouts,
  logger: Logger,
): Promise<boolean> {
  const timeoutMs = connections.allReady()
    ? timeouts.drainMs
    : timeouts.offlineMs;
  let failed = false;
  const closing = worker.close().catch((error: unknown) => {
    failed = true;
    logger.error({ err: error, queue: worker.name }, 'Worker close failed');
  });

  if (await settlesWithin(closing, timeoutMs)) return !failed;

  logger.warn(
    { queue: worker.name, timeoutMs },
    'Worker did not close in time; disconnecting',
  );
  connections.disconnectAll();
  await settlesWithin(closing, FORCED_CLOSE_MS);
  return false;
}
