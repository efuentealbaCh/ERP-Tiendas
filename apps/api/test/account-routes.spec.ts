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
  // Además de cambiar de cajero, las escrituras del catálogo (D4): se nombran
  // una por una, así una ruta nueva que escriba sigue cerrada por defecto.
  it('leaves an active cashier only switching cashier and the catalog writes', () => {
    const open = changes
      .filter((route) => !route.policy.business.account)
      .map(routeKey)
      .sort();

    expect(open).toEqual([
      'DELETE /businesses/:businessId/catalog/items/:itemId/photo',
      'DELETE /businesses/:businessId/stores/:storeId/catalog/items/:itemId/price',
      'PATCH /businesses/:businessId/catalog/categories/:categoryId',
      'PATCH /businesses/:businessId/catalog/items/:itemId',
      'POST /businesses/:businessId/catalog/categories',
      'POST /businesses/:businessId/catalog/items',
      'POST /businesses/:businessId/stores/:storeId/cashier',
      'PUT /businesses/:businessId/catalog/items/:itemId/photo',
      'PUT /businesses/:businessId/stores/:storeId/catalog/items/:itemId/price',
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
