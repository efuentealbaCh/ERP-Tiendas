import { describe, expect, it } from 'bun:test';
/**
 * Qué puede cambiar un cajero que entró con su PIN (D5). El PIN no reemplaza la
 * clave: la gestión del negocio exige la cuenta. Corre sin Docker, así una ruta
 * nueva que escriba obliga a decidirlo.
 */
import { changeNeedsAccount } from '@app/utils';
import type { Route } from '../src/http/routes';
import { registeredRoutes, routeKey } from './support/registered-routes';

type BusinessRoute = Route & {
  policy: Extract<Route['policy'], { business: unknown }>;
};

const routes = registeredRoutes().filter(
  (route): route is BusinessRoute => 'business' in route.policy,
);
const changes = routes.filter((route) => route.method !== 'get');

describe('business routes and the account', () => {
  it('leaves an active cashier a single change: switching cashier', () => {
    const open = changes
      .filter((route) => !route.policy.business.account)
      .map(routeKey);

    expect(open).toEqual([
      'POST /businesses/:businessId/stores/:storeId/cashier',
    ]);
  });

  it('needs the account to change anything of a management action', () => {
    const unprotected = changes
      .filter(({ policy: { business } }) => {
        const { action, account } = business;
        return action && changeNeedsAccount(action) && !account;
      })
      .map(routeKey);

    expect(unprotected).toEqual([]);
  });

  it('asks the account to read only what exposes people: team, invitations and audit', () => {
    const closed = routes
      .filter((route) => route.method === 'get')
      .filter((route) => route.policy.business.account)
      .map(routeKey)
      .sort();

    expect(closed).toEqual([
      'GET /businesses/:businessId/audit',
      'GET /businesses/:businessId/invitations',
      'GET /businesses/:businessId/members',
    ]);
  });
});
