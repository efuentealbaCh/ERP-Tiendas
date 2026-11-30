/** Textos en español del registro de auditoría. */
import type {
  AuditAction,
  AuditEntity,
  AuditEntryDto,
  BusinessStatus,
  ModuleKey,
  Role,
} from '@app/types';
import { formatRut, normalizeRut } from '@app/utils';
import { formatDateTime } from './format';
import { BUSINESS_STATUS_LABELS, describeRoles, MODULE_LABELS } from './labels';

export const ACTION_LABELS: Record<AuditAction, string> = {
  'business.created': 'Negocio creado',
  'business.updated': 'Datos del negocio modificados',
  'business.suspended': 'Negocio suspendido',
  'business.reactivated': 'Negocio reactivado',
  'store.created': 'Local creado',
  'store.updated': 'Local modificado',
  'store.deactivated': 'Local desactivado',
  'store.reactivated': 'Local reactivado',
  'module.enabled': 'Módulo activado',
  'module.disabled': 'Módulo desactivado',
  'invitation.created': 'Invitación creada',
  'invitation.resent': 'Invitación reenviada',
  'invitation.revoked': 'Invitación revocada',
  'member.joined': 'Persona incorporada',
  'member.updated': 'Roles o locales modificados',
  'member.deactivated': 'Persona desactivada',
  'member.reactivated': 'Persona reactivada',
  'member_pin.set': 'PIN fijado',
  'member_pin.reset': 'PIN restablecido',
  'member_pin.locked': 'PIN bloqueado',
  'platform.admin_granted': 'Permiso de operador otorgado',
};

export const ENTITY_LABELS: Record<AuditEntity, string> = {
  business: 'Negocio',
  store: 'Local',
  business_module: 'Módulos',
  invitation: 'Invitaciones',
  membership: 'Equipo',
  member_pin: 'PIN',
  user: 'Cuentas',
};

const FIELD_LABELS: Record<string, string> = {
  name: 'Nombre',
  rut: 'RUT',
  status: 'Estado',
  address: 'Dirección',
  timezone: 'Zona horaria',
  active: 'Activo',
  module: 'Módulo',
  enabled: 'Activado',
  roles: 'Roles',
  storeIds: 'Locales',
  storeId: 'Local',
  expiresAt: 'Vence',
  sentCount: 'Envíos',
  locked: 'Bloqueado',
  isPlatformAdmin: 'Operador',
};

/** Ids internos que no le dicen nada a quien lee el registro. */
const HIDDEN_FIELDS = new Set(['userId', 'invitationId', 'membershipId']);

const STATUS_LABELS: Record<string, string> = {
  ...(BUSINESS_STATUS_LABELS satisfies Record<BusinessStatus, string>),
  pending: 'Pendiente',
  expired: 'Vencida',
  accepted: 'Aceptada',
  revoked: 'Revocada',
};

export interface AuditContext {
  /** Nombre de cada local que la persona puede ver. */
  storeNames: ReadonlyMap<string, string>;
}

function formatValue(
  field: string,
  value: unknown,
  { storeNames }: AuditContext,
): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  const storeName = (id: unknown) => storeNames.get(String(id)) ?? 'Otro local';
  const text = String(value);
  switch (field) {
    case 'storeId':
      return storeName(value);
    case 'storeIds':
      return Array.isArray(value) && value.length > 0
        ? value.map(storeName).join(', ')
        : 'Todos';
    case 'roles':
      return Array.isArray(value) ? describeRoles(value as Role[]) : text;
    case 'status':
      return STATUS_LABELS[text] ?? text;
    case 'module':
      return MODULE_LABELS[text as ModuleKey] ?? text;
    case 'rut':
      return normalizeRut(text) ? formatRut(text) : text;
    case 'expiresAt':
      return formatDateTime(text);
    default:
      return text;
  }
}

export interface ChangeLine {
  label: string;
  /** `null` si la acción no registra el valor anterior. */
  before: string | null;
  after: string | null;
}

/** Los cambios de una entrada, un renglón por campo. */
export function describeChanges(
  { before, after }: Pick<AuditEntryDto, 'before' | 'after'>,
  context: AuditContext,
): ChangeLine[] {
  const fields = new Set([
    ...Object.keys(before ?? {}),
    ...Object.keys(after ?? {}),
  ]);
  const side = (values: AuditEntryDto['before'], field: string) =>
    values && field in values
      ? formatValue(field, values[field], context)
      : null;
  return [...fields]
    .filter((field) => !HIDDEN_FIELDS.has(field))
    .map((field) => ({
      label: FIELD_LABELS[field] ?? field,
      before: side(before, field),
      after: side(after, field),
    }));
}
