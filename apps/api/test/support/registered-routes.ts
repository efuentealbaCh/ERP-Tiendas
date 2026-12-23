/** Las rutas que registra la api, armadas sin PostgreSQL ni Valkey. */
import type { Route } from '../../src/http/routes';
import { createServices, type ServiceDependencies } from '../../src/services';

/** Armar los servicios no usa ninguna dependencia: basta con que existan. */
const unused = {} as never;

export function registeredRoutes(): Route[] {
  const dependencies: ServiceDependencies = {
    env: {
      APP_URL: 'https://erp.test',
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'unit-secret-of-at-least-32-characters-long',
    },
    emails: unused,
    media: unused,
    postgres: unused,
    tenantDb: unused,
    platformDb: unused,
    valkey: unused,
    logger: unused,
    healthTimeoutMs: 1,
    rateLimitTimeoutMs: 1,
  };
  return createServices(dependencies).routes;
}

/** `GET /businesses/:businessId`: así se nombra cada caso. */
export const routeKey = ({ method, path }: Pick<Route, 'method' | 'path'>) =>
  `${method.toUpperCase()} ${path}`;

export const businessRouteKeys = (routes: readonly Route[]) =>
  routes
    .filter((route) => 'business' in route.policy)
    .map(routeKey)
    .sort();
