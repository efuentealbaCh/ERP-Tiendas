import { ROLES, type Role } from '@app/types';

const ALL: readonly Role[] = ROLES;
const LEADERS: readonly Role[] = ['owner', 'manager'];

/**
 * Matriz acción → roles permitidos. La api la usa para autorizar y la web para
 * decidir qué mostrar. Solo contiene las acciones que ya se usan: cada fase
 * agrega las suyas.
 *
 * Los límites por local no se resuelven aquí; los verifica la api.
 */
const PERMISSIONS = {
  'dashboard.view': ALL,
  'pos.sell': ['owner', 'manager', 'cashier'],
  'pos.discount.authorize': LEADERS,
  'inventory.view': ['owner', 'manager', 'stock'],
  'agenda.view': ['owner', 'manager', 'reception', 'professional'],
  'agenda.manage': ['owner', 'manager', 'reception'],
  'customers.view': ['owner', 'manager', 'cashier', 'reception'],
  'customers.credit.manage': LEADERS,
  'members.manage': LEADERS,
  'audit.view': LEADERS,
  'settings.manage': ['owner'],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof PERMISSIONS;

/** Indica si el valor es una acción de la matriz. */
export function isAction(value: unknown): value is Action {
  return typeof value === 'string' && Object.hasOwn(PERMISSIONS, value);
}

/** Indica si al menos uno de los roles de la persona permite la acción. */
export function can(roles: Role | readonly Role[], action: Action): boolean {
  const owned: readonly Role[] = typeof roles === 'string' ? [roles] : roles;
  const allowed: readonly Role[] = PERMISSIONS[action];
  return owned.some((role) => allowed.includes(role));
}

/**
 * Roles que una persona puede asignar al gestionar miembros. Solo un dueño
 * puede asignar el rol de dueño.
 */
export function assignableRoles(roles: readonly Role[]): Role[] {
  if (!can(roles, 'members.manage')) return [];
  return ALL.filter((role) => role !== 'owner' || roles.includes('owner'));
}
