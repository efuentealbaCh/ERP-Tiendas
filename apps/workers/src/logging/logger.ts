import { Context } from 'effect';
import { isNativeError } from 'node:util/types';
import {
  pino,
  stdSerializers,
  type DestinationStream,
  type Logger,
} from 'pino';

export type { Logger };

/**
 * Deja de un error solo lo necesario para diagnosticarlo. Los errores de ioredis
 * traen `command.args` (que puede ser el payload de un trabajo o una
 * credencial) y otras librerías adjuntan la petición completa: ninguna
 * propiedad extra llega al log.
 */
export function serializeError(error: unknown): Record<string, unknown> {
  // `isNativeError` también reconoce errores creados en otro realm (como los de
  // Node dentro de Jest), que no superan `instanceof Error`.
  if (!isNativeError(error) && !(error instanceof Error)) {
    return { message: 'Non-error thrown' };
  }
  const { type, message, stack } = stdSerializers.err(error);
  const code = (error as { code?: unknown }).code;
  return {
    type,
    message,
    stack,
    ...(typeof code === 'string' ? { code } : {}),
  };
}

/** Logger JSON a stdout. Los errores se registran en la propiedad `err`. */
export function createLogger(destination?: DestinationStream): Logger {
  return pino(
    {
      base: { service: 'workers' },
      serializers: { err: serializeError },
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}

export class LoggerService extends Context.Service<LoggerService, Logger>()(
  '@app/workers/Logger',
) {}
