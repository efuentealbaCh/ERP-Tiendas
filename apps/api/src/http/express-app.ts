import express, { type Express } from 'express';
import type { Logger } from '../infra/logger/logger';
import { errorHandler, notFoundHandler } from './error-handler';
import { assignRequestId } from './request-id';
import { registerRoutes, type AccessControl, type Route } from './routes';

/**
 * Aplicación Express: rutas bajo `/api` con sus controles de acceso y errores
 * con un formato único. El cuerpo lo lee cada ruta, después de los controles.
 */
export function createExpressApp(
  routes: readonly Route[],
  logger: Logger,
  access: AccessControl,
): Express {
  const app = express();
  app.disable('x-powered-by');
  // Un salto: Caddy en producción y el proxy de Nitro en desarrollo. Así la IP
  // es la última de `X-Forwarded-For`, la que agrega ese proxy.
  app.set('trust proxy', 1);
  app.use(assignRequestId);

  const api = express.Router();
  registerRoutes(api, routes, access);
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
