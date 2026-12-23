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
  'reports.view': LEADERS,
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
  'catalog.view': ALL,
  'catalog.manage': LEADERS,
  'catalog.cost.view': ['owner', 'manager', 'stock'],
  'catalog.store_price.manage': LEADERS,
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
 * Puede cambiar el catálogo de todo el negocio (D3): `catalog.manage` y una
 * membresía con todos los locales. Con un cajero activo recibe los roles del
 * cajero y los locales de **su membresía**, no el del dispositivo (D4).
 */
export function canManageCatalog(member: {
  readonly roles: readonly Role[];
  readonly storeIds: readonly string[];
}): boolean {
  return can(member.roles, 'catalog.manage') && member.storeIds.length === 0;
}

/**
 * La gestión del negocio: con un cajero activo se puede consultar, pero cambiar
 * algo exige la cuenta (D5). El PIN no reemplaza la clave: quien conozca el de
 * un dueño no puede crearse un acceso propio ni cambiar el negocio.
 */
const ACCOUNT_TO_CHANGE: ReadonlySet<Action> = new Set<Action>([
  'members.manage',
  'settings.manage',
]);

/** Indica si los cambios de la acción exigen la cuenta, no un cajero activo. */
export function changeNeedsAccount(action: Action): boolean {
  return ACCOUNT_TO_CHANGE.has(action);
}

/**
 * Roles que una persona puede asignar al gestionar miembros. Solo un dueño
 * puede asignar el rol de dueño.
 */
export function assignableRoles(roles: readonly Role[]): Role[] {
  if (!can(roles, 'members.manage')) return [];
  return ALL.filter((role) => role !== 'owner' || roles.includes('owner'));
}
