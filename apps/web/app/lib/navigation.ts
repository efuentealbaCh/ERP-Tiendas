import type { ModuleKey, Role } from '@app/types';
import { can, type Action } from '@app/utils';

export interface NavItem {
  to:
    | '/inicio'
    | '/caja'
    | '/catalogo'
    | '/inventario'
    | '/agenda'
    | '/clientes'
    | '/equipo'
    | '/auditoria'
    | '/ajustes';
  label: string;
  /** Permiso necesario para ver la sección. */
  action: Action;
  /** Módulo que el negocio debe tener activado. */
  module?: ModuleKey;
  /** Todavía sin conectar: la pantalla avisa que sus datos son de ejemplo. */
  demo?: true;
}

/** Para agregar una sección: una entrada aquí y su ruta en `routes/_app/`. */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/inicio', label: 'Inicio', action: 'dashboard.view', demo: true },
  { to: '/caja', label: 'Caja', action: 'pos.sell', module: 'pos', demo: true },
  { to: '/catalogo', label: 'Catálogo', action: 'catalog.view' },
  {
    to: '/inventario',
    label: 'Inventario',
    action: 'inventory.view',
    module: 'inventory',
    demo: true,
  },
  {
    to: '/agenda',
    label: 'Agenda',
    action: 'agenda.view',
    module: 'agenda',
    demo: true,
  },
  {
    to: '/clientes',
    label: 'Clientes',
    action: 'customers.view',
    demo: true,
  },
  { to: '/equipo', label: 'Equipo', action: 'members.manage' },
  { to: '/auditoria', label: 'Auditoría', action: 'audit.view' },
  { to: '/ajustes', label: 'Ajustes', action: 'settings.manage' },
];

/**
 * La sección a la que pertenece una ruta: `/catalogo/nuevo` y
 * `/catalogo/<id>` son de `/catalogo`, así que heredan su acceso.
 */
export function sectionOf(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  );
}

export type Access = 'allowed' | 'module_disabled' | 'forbidden';

export function accessTo(
  item: NavItem,
  roles: readonly Role[],
  modules: readonly ModuleKey[],
): Access {
  if (item.module && !modules.includes(item.module)) return 'module_disabled';
  return can(roles, item.action) ? 'allowed' : 'forbidden';
}

export function visibleItems(
  roles: readonly Role[],
  modules: readonly ModuleKey[],
): NavItem[] {
  return NAV_ITEMS.filter(
    (item) => accessTo(item, roles, modules) === 'allowed',
  );
}
