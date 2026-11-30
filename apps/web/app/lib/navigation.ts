import type { ModuleKey, Role } from '@app/types';
import { can, type Action } from '@app/utils';

export interface NavItem {
  to:
    | '/inicio'
    | '/caja'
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
}

/** Para agregar una sección: una entrada aquí y su ruta en `routes/_app/`. */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/inicio', label: 'Inicio', action: 'dashboard.view' },
  { to: '/caja', label: 'Caja', action: 'pos.sell', module: 'pos' },
  {
    to: '/inventario',
    label: 'Inventario',
    action: 'inventory.view',
    module: 'inventory',
  },
  { to: '/agenda', label: 'Agenda', action: 'agenda.view', module: 'agenda' },
  { to: '/clientes', label: 'Clientes', action: 'customers.view' },
  { to: '/equipo', label: 'Equipo', action: 'members.manage' },
  { to: '/auditoria', label: 'Auditoría', action: 'audit.view' },
  { to: '/ajustes', label: 'Ajustes', action: 'settings.manage' },
];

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
