import { describe, expect, it } from 'vitest';
import { accessTo, NAV_ITEMS, visibleItems } from './navigation';

const ALL_MODULES = ['inventory', 'pos', 'agenda'] as const;
const paths = (...args: Parameters<typeof visibleItems>) =>
  visibleItems(...args).map((item) => item.to);

describe('visibleItems', () => {
  it('muestra todo al dueño con los tres módulos', () => {
    expect(paths(['owner'], ALL_MODULES)).toHaveLength(NAV_ITEMS.length);
  });

  it('oculta las secciones de módulos apagados', () => {
    const result = paths(['owner'], ['pos']);
    expect(result).toContain('/caja');
    expect(result).not.toContain('/inventario');
    expect(result).not.toContain('/agenda');
  });

  it('limita al cajero a inicio, caja y clientes', () => {
    expect(paths(['cashier'], ALL_MODULES)).toEqual([
      '/inicio',
      '/caja',
      '/clientes',
    ]);
  });
});

describe('accessTo', () => {
  const agenda = NAV_ITEMS.find((item) => item.to === '/agenda')!;

  it('distingue módulo apagado de falta de permiso', () => {
    expect(accessTo(agenda, ['owner'], [])).toBe('module_disabled');
    expect(accessTo(agenda, ['stock'], ['agenda'])).toBe('forbidden');
    expect(accessTo(agenda, ['reception'], ['agenda'])).toBe('allowed');
  });
});
