import type { ActingMember } from './auth.js';
import type { EmailDelivery, IsoDateTime, Uuid } from './common.js';
import type { Role } from './index.js';

/**
 * Contratos de miembros, invitaciones, PIN y cambio de cajero. Rutas bajo
 * `/api/businesses/:businessId`.
 */

/** Etiquetas en español de los roles (web y correos). */
export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  owner: 'Dueño',
  manager: 'Administrador',
  cashier: 'Cajero',
  stock: 'Bodega',
  reception: 'Recepción',
  professional: 'Profesional',
};

/** Estado de un PIN de la persona en un local. */
export interface MemberPinStatus {
  storeId: Uuid;
  locked: boolean;
}

/** `GET /api/businesses/:businessId/members` */
export interface MemberDto {
  membershipId: Uuid;
  userId: Uuid;
  name: string;
  email: string;
  roles: Role[];
  /** Vacío: todos los locales. */
  storeIds: Uuid[];
  active: boolean;
  revision: number;
  /** Es la persona que consulta: la pantalla no ofrece cambiarla. */
  isSelf: boolean;
  pins: MemberPinStatus[];
}

/**
 * `PATCH /api/businesses/:businessId/members/:membershipId`. Nadie cambia su
 * propia membresía (403 `MEMBER_SELF_CHANGE`); un administrador no toca a un
 * dueño ni asigna `owner` (403 `FORBIDDEN_ROLE`); el negocio nunca queda sin
 * dueño activo (409 `LAST_OWNER`).
 */
export interface UpdateMemberRequest {
  roles?: Role[];
  storeIds?: Uuid[];
  active?: boolean;
  revision: number;
}

/** `expired` se calcula: la fila sigue abierta y se puede reenviar. */
export const INVITATION_STATUSES = [
  'pending',
  'expired',
  'accepted',
  'revoked',
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Vigencia de un enlace de invitación o de recuperación. */
export const INVITATION_TTL_HOURS = 24;

export interface InvitationDto {
  id: Uuid;
  email: string;
  roles: Role[];
  storeIds: Uuid[];
  status: InvitationStatus;
  expiresAt: IsoDateTime;
  invitedByName: string;
  sentCount: number;
  createdAt: IsoDateTime;
}

/** `POST /api/businesses/:businessId/invitations` */
export interface CreateInvitationRequest {
  email: string;
  roles: Role[];
  /** Vacío: todos los locales. */
  storeIds: Uuid[];
}

/** Respuesta de crear o reenviar una invitación. */
export interface InvitationSentResponse {
  invitation: InvitationDto;
  delivery: EmailDelivery;
}

/** PIN: solo dígitos, ni repetidos (`1111`) ni seguidos (`1234`, `4321`). */
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;
/** Intentos fallidos seguidos antes de bloquear el PIN. */
export const PIN_MAX_ATTEMPTS = 5;

/**
 * `PUT /api/businesses/:businessId/stores/:storeId/pin`: la persona fija su
 * propio PIN en ese local. Exige su clave y no se permite con un cajero activo.
 */
export interface SetPinRequest {
  pin: string;
  currentPassword: string;
}

/** `GET /api/businesses/:businessId/stores/:storeId/cashiers` */
export interface CashierCandidate {
  membershipId: Uuid;
  name: string;
  hasPin: boolean;
  locked: boolean;
}

/** `POST /api/businesses/:businessId/stores/:storeId/cashier` */
export interface SwitchCashierRequest {
  membershipId: Uuid;
  pin: string;
}

export type SwitchCashierResponse = ActingMember;
