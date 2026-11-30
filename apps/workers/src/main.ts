import { createWorkers } from './app';
import { validateEnv, type Env } from './config/env.validation';
import { createLogger } from './logging/logger';
import { DEFAULT_SHUTDOWN_TIMEOUTS } from './shutdown/close-worker';

/** Margen tras el plazo de drenaje antes de terminar el proceso a la fuerza. */
const SHUTDOWN_MARGIN_MS = 3_000;
/** Tiempo para que el proceso termine solo una vez liberado todo. */
const EXIT_GRACE_MS = 500;

const logger = createLogger();

for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (error: unknown) => {
    logger.fatal({ err: error }, event);
    process.exit(1);
  });
}

async function main(env: Env): Promise<void> {
  const workers = createWorkers({ env, logger });
  let stopping = false;

  const shutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (stopping) return;
    stopping = true;
    logger.info({ reason }, 'Shutting down');

    // Última red: ningún recurso colgado puede impedir que el proceso termine.
    setTimeout(() => {
      logger.error('Shutdown timed out; exiting');
      process.exit(1);
    }, DEFAULT_SHUTDOWN_TIMEOUTS.drainMs + SHUTDOWN_MARGIN_MS).unref();

    try {
      await workers.stop();
      logger.info('Shutdown complete');
    } catch (error) {
      logger.error({ err: error }, 'Shutdown failed');
      exitCode = 1;
    }
    process.exitCode = exitCode;
    // Tras un apagado forzado, BullMQ puede dejar temporizadores o un trabajo
    // a medias que mantendrían vivo el proceso. Sin referencia: si no queda
    // nada, Node termina antes.
    setTimeout(() => process.exit(exitCode), EXIT_GRACE_MS).unref();
  };

  // `on` y no `once`: una segunda señal no debe matar el apagado en curso.
  process.on('SIGTERM', () => void shutdown('SIGTERM', 0));
  process.on('SIGINT', () => void shutdown('SIGINT', 0));

  try {
    const { healthPort } = await workers.start();
    logger.info({ healthPort }, 'Workers started');
  } catch (error) {
    logger.fatal({ err: error }, 'Workers failed to start');
    await shutdown('startup-failure', 1);
  }
}

try {
  void main(validateEnv(process.env));
} catch (error) {
  logger.fatal({ err: error }, 'Invalid configuration');
  process.exitCode = 1;
}
