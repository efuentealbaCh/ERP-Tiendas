import { describe, expect, it } from 'bun:test';
/**
 * Toda ruta con política `business` tiene su caso de aislamiento. Corre sin
 * Docker, así una ruta nueva sin caso hace fallar CI enseguida.
 */
import {
  FIXED_PARAMS,
  FOREIGN_PARAMS,
  ISOLATION_CASES,
} from './support/business-route-cases';
import {
  businessRouteKeys,
  registeredRoutes,
} from './support/registered-routes';

describe('isolation coverage', () => {
  const routes = businessRouteKeys(registeredRoutes());

  it('finds the business routes of the api', () => {
    expect(routes).toContain('GET /businesses/:businessId');
  });

  it('has a case for every business route', () => {
    const missing = routes.filter((key) => !(key in ISOLATION_CASES));

    expect(missing).toEqual([]);
  });

  it('has no case for a route that does not exist', () => {
    const stale = Object.keys(ISOLATION_CASES).filter(
      (key) => !routes.includes(key),
    );

    expect(stale).toEqual([]);
  });

  it('knows every parameter of those routes', () => {
    const known = [
      'businessId',
      ...Object.keys(FOREIGN_PARAMS),
      ...Object.keys(FIXED_PARAMS),
    ];
    const unknown = routes.flatMap((key) =>
      [...key.matchAll(/:(\w+)/g)]
        .map((match) => match[1]!)
        .filter((param) => !known.includes(param))
        .map((param) => `${param} in ${key}`),
    );

    expect(unknown).toEqual([]);
  });
});
