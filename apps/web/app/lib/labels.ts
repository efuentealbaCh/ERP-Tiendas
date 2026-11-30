import type { BusinessStatus, ModuleKey, Role } from '@app/types';
import { ROLE_LABELS } from '@app/types';

export { ROLE_LABELS };

export const MODULE_LABELS: Record<ModuleKey, string> = {
  inventory: 'Inventario',
  pos: 'Caja',
  agenda: 'Agenda',
};

export const BUSINESS_STATUS_LABELS: Record<BusinessStatus, string> = {
  active: 'Activo',
  suspended: 'Suspendido',
};

export const describeRoles = (roles: readonly Role[]) =>
  roles.map((role) => ROLE_LABELS[role]).join(', ');
