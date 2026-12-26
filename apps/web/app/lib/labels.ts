import type { BusinessStatus, ModuleKey, Role } from '@app/types';
import { ROLE_LABELS } from '@app/types';

export { ROLE_LABELS };

/** Lo que puede hacer cada rol, para elegirlo sin leer un manual. */
export const ROLE_HINTS: Record<Role, string> = {
  owner: 'Todo, también los ajustes, los locales y el equipo completo.',
  manager:
    'Todo en sus locales. Autoriza descuentos y devoluciones, y habilita el fiado.',
  cashier: 'Abre y cierra su caja, vende y recibe pagos.',
  stock: 'Compras, conteos, mermas y traslados.',
  reception: 'Reserva, mueve y cancela citas de todo el local.',
  professional: 'Ve y maneja solo su propia agenda.',
};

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

/** Las zonas horarias de Chile. Un local con otra la conserva. */
export const TIMEZONES: Record<string, string> = {
  'America/Santiago': 'Chile continental (Santiago)',
  'America/Punta_Arenas': 'Magallanes (Punta Arenas)',
  'Pacific/Easter': 'Isla de Pascua (Rapa Nui)',
};

export const timezoneLabel = (timezone: string) =>
  TIMEZONES[timezone] ?? timezone;
