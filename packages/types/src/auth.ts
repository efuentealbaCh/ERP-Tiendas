import type { IsoDateTime, Uuid } from './common.js';
import type { BusinessStatus } from './businesses.js';
import type { Role } from './index.js';

/**
 * Contratos de acceso: ingreso, sesión, clave, recuperación e invitaciones.
 * Rutas bajo `/api/auth`. Las cookies de sesión nunca viajan en el cuerpo.
 */

/** Largo de la clave, en puntos de código tras normalizar a NFKC (decisión D3). */
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;

/** `POST /api/auth/login` */
export interface LoginRequest {
  email: string;
  password: string;
}

/** La persona con sesión. */
export interface SessionUser {
  id: Uuid;
  name: string;
  email: string;
  isPlatformAdmin: boolean;
}

/** Una membresía activa de la persona, para elegir negocio. */
export interface MembershipSummary {
  membershipId: Uuid;
  businessId: Uuid;
  businessName: string;
  businessStatus: BusinessStatus;
  roles: Role[];
  /** Vacío: todos los locales del negocio. */
  storeIds: Uuid[];
}

/**
 * Cajero activo en un dispositivo compartido (cambio de cajero con PIN).
 * Mientras existe, la sesión solo sirve para ese negocio y ese local, con los
 * permisos de esta persona.
 */
export interface ActingMember {
  businessId: Uuid;
  storeId: Uuid;
  membershipId: Uuid;
  name: string;
  roles: Role[];
  /**
   * Locales de su membresía (vacío: todos), aunque solo actúe en `storeId`:
   * deciden si cambia el catálogo general (`canManageCatalog`, D4).
   */
  storeIds: Uuid[];
  since: IsoDateTime;
  /** `false` si la membresía o el local dejaron de ser válidos. */
  valid: boolean;
}

/** `GET /api/auth/me`, y respuesta de ingreso y de aceptar una invitación. */
export interface MeResponse {
  user: SessionUser;
  memberships: MembershipSummary[];
  acting: ActingMember | null;
}

export type LoginResponse = MeResponse;

/** `POST /api/auth/password`. Revoca las demás sesiones de la persona. */
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/** `POST /api/auth/password-reset/request`. Siempre responde 202. */
export interface PasswordResetRequest {
  email: string;
}

/** Para qué sirve un enlace de un solo uso enviado por correo. */
export const ONE_TIME_TOKEN_PURPOSES = [
  'password_reset',
  'account_setup',
] as const;
export type OneTimeTokenPurpose = (typeof ONE_TIME_TOKEN_PURPOSES)[number];

/** `POST /api/auth/password-reset/preview` */
export interface PasswordResetPreviewRequest {
  token: string;
}

export interface PasswordResetPreviewResponse {
  purpose: OneTimeTokenPurpose;
  email: string;
  /** `account_setup` de un operador sin nombre: la pantalla lo pide. */
  nameRequired: boolean;
  expiresAt: IsoDateTime;
}

/** `POST /api/auth/password-reset/confirm`. Responde 204 y revoca las sesiones. */
export interface PasswordResetConfirmRequest {
  token: string;
  password: string;
  /** Obligatorio cuando `nameRequired`. */
  name?: string;
}

/**
 * `POST /api/auth/invitations/preview`. El token llega en el fragmento del
 * enlace (`/invitacion#token=…`) y viaja solo en el cuerpo, nunca en la URL.
 */
export interface InvitationPreviewRequest {
  token: string;
}

export interface InvitationPreviewResponse {
  businessName: string;
  email: string;
  roles: Role[];
  /** Nombres de los locales asignados; vacío = todos. */
  storeNames: string[];
  /** Si ya existe una cuenta con ese correo: se pide su clave, no una nueva. */
  accountExists: boolean;
  expiresAt: IsoDateTime;
}

/**
 * `POST /api/auth/invitations/accept`. Cuenta nueva: `name` y una clave nueva.
 * Cuenta existente: solo la clave actual de esa cuenta.
 */
export interface AcceptInvitationRequest {
  token: string;
  password: string;
  name?: string;
}

export type AcceptInvitationResponse = MeResponse;
