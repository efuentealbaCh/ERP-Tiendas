import { assignableRoles, can } from './permissions.js';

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
