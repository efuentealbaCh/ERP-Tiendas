import express, { type Express } from 'express';
import type { Logger } from '../infra/logger/logger';
import { errorHandler, notFoundHandler } from './error-handler';
import { registerRoutes, type Route } from './routes';

/** Aplicación Express: rutas bajo `/api` y errores con un formato único. */
export function createExpressApp(
  routes: readonly Route[],
  logger: Logger,
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  registerRoutes(api, routes);
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return app;
}
