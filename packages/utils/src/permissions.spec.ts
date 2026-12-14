import { describe, expect, it } from 'bun:test';
import {
  assignableRoles,
  can,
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
