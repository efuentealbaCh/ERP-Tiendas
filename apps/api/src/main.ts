import { createApi } from './app';
import { parseApiEnv } from './config/env.validation';
import { createLogger, type Logger } from './infra/logger/logger';
import { installShutdownHandlers } from './shutdown';

const SERVICE = 'api';
let logger: Logger = createLogger({ service: SERVICE, level: 'info' });

/** Registra el error y termina: tras un fallo no capturado el estado no es fiable. */
function crash(message: string) {
  return (err: unknown) => {
    logger.fatal({ err }, message);
    process.exit(1);
  };
}

async function main(): Promise<void> {
  const env = parseApiEnv(process.env);
  logger = createLogger({ service: SERVICE, level: env.LOG_LEVEL });

  const api = await createApi({ env, logger });
  installShutdownHandlers({ close: () => api.close(), logger });

  const { port } = await api.listen(env.API_PORT);
  logger.info({ port }, 'API listening');
}

process.on('uncaughtException', crash('Uncaught exception'));
process.on('unhandledRejection', crash('Unhandled rejection'));
main().catch(crash('API failed to start'));
