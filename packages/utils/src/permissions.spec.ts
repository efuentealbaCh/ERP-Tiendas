import { describe, expect, it } from 'bun:test';
import {
  assignableRoles,
  can,
  canManageCatalog,
  changeNeedsAccount,
  isAction,
} from './permissions.js';

describe('can', () => {
  it('solo dueño y administrador autorizan descuentos', () => {
    expect(can('owner', 'pos.discount.authorize')).toBe(true);
    expect(can('manager', 'pos.discount.authorize')).toBe(true);
    expect(can('cashier', 'pos.discount.authorize')).toBe(false);
  });

  it('solo el dueño cambia los ajustes del negocio', () => {
    expect(can('owner', 'settings.manage')).toBe(true);
    expect(can('manager', 'settings.manage')).toBe(false);
  });

  it('suma los permisos de varios roles', () => {
    expect(can(['reception', 'cashier'], 'pos.sell')).toBe(true);
    expect(can(['reception', 'cashier'], 'agenda.manage')).toBe(true);
  });

  it('niega todo sin roles', () => {
    expect(can([], 'dashboard.view')).toBe(false);
  });
});

describe('changeNeedsAccount', () => {
  it.each(['members.manage', 'settings.manage'] as const)(
    'los cambios de %s exigen la cuenta, no un cajero con PIN',
    (action) => {
      expect(changeNeedsAccount(action)).toBe(true);
    },
  );

  it.each([
    'dashboard.view',
    'pos.sell',
    'pos.discount.authorize',
    'customers.credit.manage',
    'agenda.manage',
  ] as const)('%s sigue disponible para un cajero con PIN', (action) => {
    expect(changeNeedsAccount(action)).toBe(false);
  });
});

describe('isAction', () => {
  it('reconoce las acciones de la matriz', () => {
    expect(isAction('settings.manage')).toBe(true);
    expect(isAction('audit.view')).toBe(true);
  });

  it.each(['sales.delete', 'toString', '__proto__', '', undefined, 1])(
    'rechaza %s',
    (value) => {
      expect(isAction(value)).toBe(false);
    },
  );
});

describe('assignableRoles', () => {
  it('permite al dueño asignar cualquier rol', () => {
    expect(assignableRoles(['owner'])).toContain('owner');
  });

  it('no permite al administrador crear dueños', () => {
    const roles = assignableRoles(['manager']);
    expect(roles).toContain('cashier');
    expect(roles).not.toContain('owner');
  });

  it('no permite asignar roles a un cajero', () => {
    expect(assignableRoles(['cashier'])).toEqual([]);
  });
});

describe('catálogo', () => {
  it('todos lo ven; dueño y administrador lo cambian', () => {
    expect(can('cashier', 'catalog.view')).toBe(true);
    expect(can('professional', 'catalog.view')).toBe(true);
    expect(can('owner', 'catalog.manage')).toBe(true);
    expect(can('manager', 'catalog.manage')).toBe(true);
    expect(can('stock', 'catalog.manage')).toBe(false);
    expect(can('cashier', 'catalog.store_price.manage')).toBe(false);
  });

  it('los totales de ventas y compras son de dueño y administrador', () => {
    expect(can('manager', 'reports.view')).toBe(true);
    expect(can('cashier', 'reports.view')).toBe(false);
    expect(can('stock', 'reports.view')).toBe(false);
  });

  it('el costo lo ven dueño, administrador y bodega', () => {
    expect(can('stock', 'catalog.cost.view')).toBe(true);
    expect(can('cashier', 'catalog.cost.view')).toBe(false);
    expect(can('reception', 'catalog.cost.view')).toBe(false);
  });

  it('un administrador limitado a algunos locales no cambia el catálogo (D3)', () => {
    expect(canManageCatalog({ roles: ['manager'], storeIds: [] })).toBe(true);
    expect(
      canManageCatalog({ roles: ['manager'], storeIds: ['local-a'] }),
    ).toBe(false);
    expect(canManageCatalog({ roles: ['stock'], storeIds: [] })).toBe(false);
  });

  it('con PIN el cambio depende de los roles del cajero activo (D4)', () => {
    // El dueño que entra con el PIN de un cajero queda con los roles del cajero.
    expect(canManageCatalog({ roles: ['cashier'], storeIds: [] })).toBe(false);
    expect(
      canManageCatalog({ roles: ['cashier', 'manager'], storeIds: [] }),
    ).toBe(true);
  });
});
