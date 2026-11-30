import { createLogger, type Logger } from '../../src/infra/logger/logger';

export interface CapturedLogger {
  readonly logger: Logger;
  /** Entradas escritas, ya interpretadas. */
  entries(): Array<Record<string, unknown>>;
  /** Salida completa, para buscar secretos. */
  output(): string;
}

/** Logger real que escribe en memoria. */
export function captureLogger(level = 'debug'): CapturedLogger {
  const lines: string[] = [];
  const logger = createLogger({
    service: 'test',
    level,
    destination: { write: (line: string) => void lines.push(line) },
  });
  return {
    logger,
    entries: () =>
      lines.map((line) => JSON.parse(line) as Record<string, unknown>),
    output: () => lines.join(''),
  };
}
