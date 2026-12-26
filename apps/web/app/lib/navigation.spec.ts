import { ROLES } from '@app/types';
import { describe, expect, it } from 'vitest';
import { accessTo, NAV_GROUPS, sectionOf, visibleGroups } from './navigation';

const ALL_MODULES = ['inventory', 'pos', 'agenda'] as const;
const NAV_ITEMS = NAV_GROUPS.flat();
const paths = (...args: Parameters<typeof visibleGroups>) =>
  visibleGroups(...args)
    .flat()
    .map((item) => item.to);

describe('visibleGroups', () => {
  it('muestra todo al dueño con los tres módulos', () => {
    expect(paths(['owner'], ALL_MODULES)).toHaveLength(NAV_ITEMS.length);
  });

  it('oculta las secciones de módulos apagados', () => {
    const result = paths(['owner'], ['pos']);
    expect(result).toContain('/caja');
    expect(result).not.toContain('/inventario');
    expect(result).not.toContain('/agenda');
  });

  it('limita al cajero a inicio, caja, catálogo y clientes', () => {
    expect(paths(['cashier'], ALL_MODULES)).toEqual([
      '/inicio',
      '/caja',
      '/catalogo',
      '/clientes',
    ]);
  });

  it('no deja grupos vacíos', () => {
    const groups = visibleGroups(['cashier'], ALL_MODULES);
    expect(groups).toHaveLength(2);
  });

  it('muestra el catálogo a todos los roles, sin pedir un módulo', () => {
    for (const role of ROLES) {
      expect(paths([role], [])).toContain('/catalogo');
    }
  });
});

describe('sectionOf', () => {
  it('las rutas hijas heredan la sección de su ruta padre', () => {
    for (const path of [
      '/catalogo',
      '/catalogo/categorias',
      '/catalogo/nuevo',
      '/catalogo/0198d4a2-7c1e-7a3b-9d4e-5f6a7b8c9d0e',
    ]) {
      expect(sectionOf(path)?.to).toBe('/catalogo');
    }
  });

  it('hereda también el módulo desactivado y la falta de permiso', () => {
    const inventory = sectionOf('/inventario/movimientos')!;
    expect(inventory.to).toBe('/inventario');
    expect(accessTo(inventory, ['owner'], [])).toBe('module_disabled');
    expect(accessTo(inventory, ['cashier'], ['inventory'])).toBe('forbidden');
  });

  it('no confunde una ruta que solo empieza igual', () => {
    expect(sectionOf('/catalogos')).toBeUndefined();
    expect(sectionOf('/cuenta')).toBeUndefined();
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
