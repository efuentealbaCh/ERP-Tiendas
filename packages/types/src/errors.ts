import type { IsoDateTime, Uuid } from './common.js';
import type { ModuleKey } from './index.js';

/**
 * Códigos de error estables de la api y su estado HTTP. El cliente decide por
 * `code`; el mensaje en español lo escribe la api. Diseño: docs/design/phase-1.md.
 */
export const API_ERROR_STATUS = {
  // Generales
  INVALID_JSON: 400,
  INVALID_REQUEST: 400,
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,

  // Sesión y origen
  /** Sin sesión válida. Es el único 401 que dispara la renovación en la web. */
  UNAUTHENTICATED: 401,
  /** Correo o clave incorrectos (también cuenta inexistente o desactivada). */
  INVALID_CREDENTIALS: 401,
  /** La clave actual no coincide al cambiar la clave o fijar el PIN. */
  CURRENT_PASSWORD_INVALID: 403,
  ORIGIN_NOT_ALLOWED: 403,
  /** Acción de la cuenta (clave, PIN propio) mientras hay un cajero activo. */
  ACCOUNT_REQUIRED: 403,
  /** El cajero activo ya no es válido: alguien debe entrar con su PIN. */
  CASHIER_SWITCH_REQUIRED: 403,

  // Negocio, local, rol y módulo
  BUSINESS_NOT_FOUND: 404,
  STORE_NOT_FOUND: 404,
  MEMBER_NOT_FOUND: 404,
  INVITATION_NOT_FOUND: 404,
  CATEGORY_NOT_FOUND: 404,
  /** Ítem ajeno o inexistente; también un código sin producto en la búsqueda. */
  ITEM_NOT_FOUND: 404,
  FORBIDDEN_ROLE: 403,
  MODULE_DISABLED: 403,
  BUSINESS_SUSPENDED: 403,
  /** Se intenta cambiar los propios roles, locales o estado. */
  MEMBER_SELF_CHANGE: 403,

  // Datos inválidos
  INVALID_RUT: 400,
  INVALID_TIMEZONE: 400,
  WEAK_PASSWORD: 400,
  WEAK_PIN: 400,
  REASON_REQUIRED: 400,
  /** Bytes que no son JPEG, PNG o WebP, dañados, enormes o que tardan demasiado. */
  INVALID_IMAGE: 400,

  // Conflictos y estados
  INVALID_TRANSITION: 409,
  BUSINESS_CHANGED: 409,
  STORE_CHANGED: 409,
  MEMBER_CHANGED: 409,
  CATEGORY_CHANGED: 409,
  ITEM_CHANGED: 409,
  STORE_NAME_TAKEN: 409,
  CATEGORY_NAME_TAKEN: 409,
  /** Nombre repetido en la misma categoría y tipo. */
  PRODUCT_NAME_TAKEN: 409,
  SERVICE_NAME_TAKEN: 409,
  SKU_TAKEN: 409,
  BARCODE_TAKEN: 409,
  /** Asignar un ítem a una categoría desactivada. */
  CATEGORY_INACTIVE: 409,
  STORE_INACTIVE: 409,
  LAST_STORE: 409,
  LAST_OWNER: 409,
  ALREADY_MEMBER: 409,
  INVITATION_PENDING: 409,
  INVITATION_UNAVAILABLE: 410,
  RESET_LINK_INVALID: 410,

  // PIN
  PIN_NOT_SET: 409,
  INVALID_PIN: 403,
  PIN_LOCKED: 423,
} as const satisfies Record<string, number>;

export type ApiErrorCode = keyof typeof API_ERROR_STATUS;

/** `details` de `VALIDATION_FAILED`: un problema por campo, en español. */
export interface ValidationFailedDetails {
  fields: { path: string; message: string }[];
}

/** `details` de `TOO_MANY_REQUESTS`. También va en la cabecera `Retry-After`. */
export interface TooManyRequestsDetails {
  retryAfterSeconds: number;
}

/** `details` de `MODULE_DISABLED`. */
export interface ModuleDisabledDetails {
  module: ModuleKey;
}

/** `details` de `WEAK_PASSWORD`. */
export interface WeakPasswordDetails {
  reason: 'too_short' | 'too_long' | 'common' | 'contains_identity';
}

/** `details` de `WEAK_PIN`. */
export interface WeakPinDetails {
  reason: 'format' | 'trivial';
}

/** `details` de `INVALID_PIN`. */
export interface InvalidPinDetails {
  attemptsLeft: number;
}

/** `details` de `PIN_LOCKED`. `null`: bloqueado hasta que un líder lo restablezca. */
export interface PinLockedDetails {
  lockedUntil: IsoDateTime | null;
}

/** `details` de `INVITATION_UNAVAILABLE`. */
export interface InvitationUnavailableDetails {
  reason: 'expired' | 'accepted' | 'revoked';
}

/** `details` de `INVITATION_PENDING`: la pantalla ofrece reenviarla. */
export interface InvitationPendingDetails {
  invitationId: Uuid;
}

/** `details` de `*_CHANGED`: la revisión vigente, para recargar. */
export interface RevisionConflictDetails {
  currentRevision: number;
}

/** `details` de `SKU_TAKEN`: el ítem que ya lo usa (del mismo negocio). */
export interface SkuTakenDetails {
  itemId: Uuid;
}

/** `details` de `BARCODE_TAKEN`: el código, su posición en la lista y su dueño. */
export interface BarcodeTakenDetails {
  barcode: string;
  index: number;
  itemId: Uuid;
}

/** `details` de `INVALID_IMAGE`. */
export interface InvalidImageDetails {
  reason: 'format' | 'unreadable' | 'too_many_pixels';
}
