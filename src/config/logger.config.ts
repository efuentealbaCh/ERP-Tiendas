import { Params } from 'nestjs-pino';
import { IncomingMessage } from 'http';

const isProduction = process.env.NODE_ENV === 'production';
// Corriendo bajo Jest (unit o e2e): cada suite e2e levanta su propia app
// completa, así que el log de cada request de cada test inundaría la
// salida — silenciarlo entero es más legible que filtrar caso por caso.
const isTest = process.env.JEST_WORKER_ID !== undefined;

/**
 * Logging estructurado (JSON) — ver "Estándares de Calidad" del CLAUDE.md.
 * En producción sale JSON crudo por stdout (lo que espera cualquier
 * agregador de logs real: CloudWatch, Loki, etc.); en dev se formatea
 * legible con `pino-pretty` (dependencia de desarrollo únicamente).
 */
export const loggerModuleOptions: Params = {
  pinoHttp: {
    level: isTest ? 'silent' : isProduction ? 'info' : 'debug',
    transport: isProduction
      ? undefined
      : {
          target: 'pino-pretty',
          options: {
            singleLine: true,
            colorize: true,
            translateTime: 'HH:MM:ss',
          },
        },
    // Nunca loguear las cookies (llevan el access/refresh token — serían
    // legibles en los logs pese a ser `httpOnly` en el navegador), la key
    // del panel admin, ni un password en texto plano si algún body llega a
    // registrarse.
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers["x-admin-key"]',
        'req.headers.authorization',
        'req.body.password',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
    // `/health` lo pollea un balanceador/monitor cada pocos segundos — no
    // vale la pena un log por cada ping en operación normal.
    autoLogging: {
      ignore: (req: IncomingMessage) => req.url === '/health',
    },
  },
};
