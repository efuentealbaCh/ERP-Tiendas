import type { Logger } from './infra/logger/logger';

/** Bajo los 10 s que Docker espera antes de matar el contenedor. */
export const SHUTDOWN_DEADLINE_MS = 9_000;

export interface ShutdownOptions {
  readonly close: () => Promise<void>;
  readonly logger: Logger;
  readonly deadlineMs?: number;
  /** Proceso que recibe las señales; se reemplaza en las pruebas. */
  readonly signals?: { on(signal: string, listener: () => void): unknown };
  readonly exit?: (code: number) => void;
}

/**
 * Con `SIGTERM` o `SIGINT` libera los recursos y termina el proceso: con código
 * 0 si el cierre terminó y 1 si falló o venció el plazo. Las señales repetidas
 * se ignoran.
 */
export function installShutdownHandlers({
  close,
  logger,
  deadlineMs = SHUTDOWN_DEADLINE_MS,
  signals = process,
  exit = (code) => process.exit(code),
}: ShutdownOptions): void {
  let started = false;

  const shutdown = (signal: string) => {
    if (started) return;
    started = true;
    logger.info({ signal }, 'Shutting down');

    const deadline = setTimeout(() => {
      logger.error({ deadlineMs }, 'Shutdown deadline exceeded; forcing exit');
      exit(1);
    }, deadlineMs);

    close().then(
      () => {
        clearTimeout(deadline);
        logger.info('Shutdown complete');
        exit(0);
      },
      (err: unknown) => {
        clearTimeout(deadline);
        logger.error({ err }, 'Shutdown failed');
        exit(1);
      },
    );
  };

  for (const signal of ['SIGTERM', 'SIGINT']) {
    signals.on(signal, () => shutdown(signal));
  }
}
