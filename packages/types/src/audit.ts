import type { CursorQuery, IsoDate, IsoDateTime, Uuid } from './common.js';

/**
 * Registro de auditoría. Solo inserción: nadie lo edita ni lo borra. Cada fase
 * agrega sus acciones y sus campos permitidos aquí.
 */

/** Entidades auditadas en la fase 1. */
export const AUDIT_ENTITIES = [
  'business',
  'store',
  'business_module',
  'invitation',
  'membership',
  'member_pin',
  'user',
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

/** Acciones de la fase 1 (código estable `entidad.verbo`). */
export const AUDIT_ACTIONS = [
  'business.created',
  'business.updated',
  'business.suspended',
  'business.reactivated',
  'store.created',
  'store.updated',
  'store.deactivated',
  'store.reactivated',
  'module.enabled',
  'module.disabled',
  'invitation.created',
  'invitation.resent',
  'invitation.revoked',
  'member.joined',
  'member.updated',
  'member.deactivated',
  'member.reactivated',
  'member_pin.set',
  'member_pin.reset',
  'member_pin.locked',
  'platform.admin_granted',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Campos que `before` y `after` pueden contener, por entidad (nombres de la
 * api, en camelCase). Lo demás se descarta al registrar. Nunca entran claves,
 * PIN, tokens ni sus hashes, ni datos personales de clientes; de las personas
 * del equipo solo se guarda su id.
 */
export const AUDIT_ALLOWED_FIELDS = {
  business: ['name', 'rut', 'status'],
  store: ['name', 'address', 'timezone', 'active'],
  business_module: ['module', 'enabled'],
  invitation: ['roles', 'storeIds', 'expiresAt', 'sentCount', 'status'],
  membership: ['userId', 'roles', 'storeIds', 'active', 'invitationId'],
  member_pin: ['membershipId', 'storeId', 'locked'],
  user: ['isPlatformAdmin'],
} as const satisfies Record<AuditEntity, readonly string[]>;

/** Quién hizo el cambio. `platform` se muestra al negocio como «Plataforma». */
export const AUDIT_ACTOR_KINDS = ['member', 'platform', 'system'] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

/** `GET /api/businesses/:businessId/audit` */
export interface AuditEntryDto {
  id: Uuid;
  at: IsoDateTime;
  storeId: Uuid | null;
  actor: { kind: AuditActorKind; userId: Uuid | null; name: string };
  authorizedBy: { userId: Uuid; name: string } | null;
  action: AuditAction;
  entity: AuditEntity;
  entityId: Uuid | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

/**
 * Filtros del registro. El dueño ve todo el negocio; un administrador, solo las
 * entradas de sus locales (las que no tienen local son solo del dueño).
 */
export interface AuditQuery extends CursorQuery {
  storeId?: Uuid;
  entity?: AuditEntity;
  entityId?: Uuid;
  action?: AuditAction;
  /** Días de calendario inclusive, en la zona del negocio (America/Santiago). */
  from?: IsoDate;
  to?: IsoDate;
}
