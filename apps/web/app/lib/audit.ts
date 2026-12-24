/** Textos en español del registro de auditoría. */
import type {
  AuditAction,
  AuditEntity,
  AuditEntryDto,
  BusinessStatus,
  ModuleKey,
  Role,
} from '@app/types';
import { formatClp, formatRut, normalizeRut } from '@app/utils';
import { UNIT_LABELS } from './catalog';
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
  'business.logo_changed': 'Logo cambiado',
  'category.created': 'Categoría creada',
  'category.updated': 'Categoría modificada',
  'category.deactivated': 'Categoría desactivada',
  'category.reactivated': 'Categoría reactivada',
  'catalog_item.created': 'Ítem creado',
  'catalog_item.updated': 'Ítem modificado',
  'catalog_item.price_changed': 'Precio modificado',
  'catalog_item.deactivated': 'Ítem desactivado',
  'catalog_item.reactivated': 'Ítem reactivado',
  'catalog_item.photo_changed': 'Foto cambiada',
  'store_price.set': 'Precio del local fijado',
  'store_price.removed': 'Precio del local quitado',
};

export const ENTITY_LABELS: Record<AuditEntity, string> = {
  business: 'Negocio',
  store: 'Local',
  business_module: 'Módulos',
  invitation: 'Invitaciones',
  membership: 'Equipo',
  member_pin: 'PIN',
  user: 'Cuentas',
  category: 'Categorías',
  catalog_item: 'Catálogo',
  store_price: 'Precios por local',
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
  hasLogo: 'Logo',
  kind: 'Tipo',
  categoryId: 'Categoría',
  price: 'Precio',
  taxRate: 'IVA',
  currency: 'Moneda',
  sku: 'SKU',
  unit: 'Unidad',
  minStock: 'Stock mínimo',
  cost: 'Costo',
  tracksExpiry: 'Controla vencimiento',
  durationMinutes: 'Duración',
  bufferBeforeMinutes: 'Preparación antes',
  bufferAfterMinutes: 'Preparación después',
  requiresDeposit: 'Pide seña',
  barcodes: 'Códigos de barras',
  hasPhoto: 'Foto',
};

/** Ids internos que no le dicen nada a quien lee el registro. */
const HIDDEN_FIELDS = new Set([
  'userId',
  'invitationId',
  'membershipId',
  'itemId',
]);

/**
 * El valor que el nombre de la acción ya afirma («PIN bloqueado»). Se omite solo
 * si es exactamente ese: cualquier otro se muestra.
 */
const IMPLIED: Partial<Record<AuditAction, Record<string, unknown>>> = {
  'business.created': { status: 'active' },
  'business.suspended': { status: 'suspended' },
  'business.reactivated': { status: 'active' },
  'store.created': { active: true },
  'store.deactivated': { active: false },
  'store.reactivated': { active: true },
  'module.enabled': { enabled: true },
  'module.disabled': { enabled: false },
  'invitation.created': { status: 'pending' },
  'invitation.revoked': { status: 'revoked' },
  'member.joined': { active: true },
  'member.deactivated': { active: false },
  'member.reactivated': { active: true },
  'member_pin.locked': { locked: true },
  'platform.admin_granted': { isPlatformAdmin: true },
  'category.created': { active: true },
  'category.deactivated': { active: false },
  'category.reactivated': { active: true },
  'catalog_item.created': { active: true },
  'catalog_item.deactivated': { active: false },
  'catalog_item.reactivated': { active: true },
};

const STATUS_LABELS: Record<string, string> = {
  ...(BUSINESS_STATUS_LABELS satisfies Record<BusinessStatus, string>),
  pending: 'Pendiente',
  expired: 'Vencida',
  accepted: 'Aceptada',
  revoked: 'Revocada',
};

const KIND_LABELS: Record<string, string> = {
  product: 'Producto',
  service: 'Servicio',
};

export interface AuditContext {
  /** Nombre de cada local que la persona puede ver. */
  storeNames: ReadonlyMap<string, string>;
  categoryNames?: ReadonlyMap<string, string>;
}

/** Con qué PIN se hizo el cambio; `null` si fue con la cuenta. */
export function describeActing(
  actingStoreId: string | null,
  { storeNames }: AuditContext,
): string | null {
  if (actingStoreId === null) return null;
  return `con PIN en ${storeNames.get(actingStoreId) ?? 'otro local'}`;
}

function formatValue(
  field: string,
  value: unknown,
  { storeNames, categoryNames }: AuditContext,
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
    case 'kind':
      return KIND_LABELS[text] ?? text;
    case 'unit':
      return (UNIT_LABELS as Record<string, string>)[text] ?? text;
    case 'price':
    case 'cost':
      return typeof value === 'number' ? formatClp(value) : text;
    case 'taxRate':
      return value === 0 ? 'Exento' : `${text} %`;
    case 'categoryId':
      return categoryNames?.get(text) ?? 'Otra categoría';
    case 'barcodes':
      return Array.isArray(value) ? value.join(', ') || '—' : text;
    default:
      return text;
  }
}

export interface ChangeLine {
  field: string;
  label: string;
  /** `null` si la acción no registra el valor anterior. */
  before: string | null;
  after: string | null;
}

/** Los cambios de una entrada, un renglón por campo, sin repetir la acción. */
export function describeChanges(
  { action, before, after }: Pick<AuditEntryDto, 'action' | 'before' | 'after'>,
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
  const implied = IMPLIED[action] ?? {};
  const saidByAction = (field: string) =>
    field in implied && after?.[field] === implied[field];
  return [...fields]
    .filter((field) => !HIDDEN_FIELDS.has(field) && !saidByAction(field))
    .map((field) => ({
      field,
      label: FIELD_LABELS[field] ?? field,
      before: side(before, field),
      after: side(after, field),
    }));
}
