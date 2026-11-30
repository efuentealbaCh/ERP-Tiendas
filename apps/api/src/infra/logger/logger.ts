import { pino, type DestinationStream, type Logger } from 'pino';

export type { Logger };

/** Oculta usuario y clave de cualquier URL (`postgresql://usuario:clave@…`). */
function hideUrlCredentials(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/?#]*@/gi, '$1***@');
}

export interface SerializedError {
  type: string;
  message: string;
  code?: string;
  stack?: string;
}

/** Los errores de otro contexto de ejecución no pasan `instanceof Error`. */
function isErrorLike(value: unknown): value is Error {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Error).name === 'string' &&
    typeof (value as Error).message === 'string'
  );
}

/**
 * Serializa un error con una **lista de campos permitidos**. El serializador
 * estándar de pino copia todas las propiedades, y ahí viajan secretos y datos:
 * `command.args` de ioredis lleva la clave de `AUTH`, `input` de un
 * `ERR_INVALID_URL` la URL completa y `detail` de PostgreSQL valores de filas.
 */
export function serializeError(error: unknown): SerializedError {
  if (!isErrorLike(error)) {
    return { type: typeof error, message: hideUrlCredentials(String(error)) };
  }
  const { code, errors } = error as { code?: unknown; errors?: unknown };
  // Un `AggregateError` (conectar a `localhost` prueba `::1` y `127.0.0.1`)
  // llega sin mensaje: el motivo está en sus errores internos.
  const message =
    error.message ||
    (Array.isArray(errors)
      ? errors
          .filter(isErrorLike)
          .map((inner) => inner.message)
          .join('; ')
      : '');
  return {
    type: error.name,
    message: hideUrlCredentials(message),
    ...(typeof code === 'string' ? { code } : {}),
    ...(typeof error.stack === 'string'
      ? { stack: hideUrlCredentials(error.stack) }
      : {}),
  };
}

/**
 * Logger JSON a stdout. Los errores se registran como
 * `logger.error({ err }, 'texto')`: **siempre con texto**, porque sin él pino usa
 * `err.message` sin pasar por el serializador.
 *
 * @param options.service Nombre del proceso que escribe.
 * @param options.destination Destino alternativo para las pruebas.
 */
export function createLogger(options: {
  service: string;
  level: string;
  destination?: DestinationStream;
}): Logger {
  return pino(
    {
      level: options.level,
      base: { service: options.service },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      serializers: { err: serializeError },
    },
    options.destination,
  );
}
