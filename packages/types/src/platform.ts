import type { BusinessStatus } from './businesses.js';
import type {
  CursorQuery,
  EmailDelivery,
  IsoDateTime,
  Uuid,
} from './common.js';

/**
 * Contratos del operador de la plataforma. Rutas bajo `/api/platform`; para
 * quien no es operador responden 404 `NOT_FOUND`. El operador no lee datos del
 * negocio: solo su ficha y el estado de su dueño.
 */

/** Situación del dueño de un negocio, vista desde la plataforma. */
export type OwnerState =
  /** Al menos un dueño activo. */
  | 'active'
  /** Sin dueño activo y con una invitación de dueño vigente. */
  | 'invited'
  /** Sin dueño activo y con la invitación vencida: hay que reenviarla. */
  | 'invitation_expired'
  /** Sin dueño activo ni invitación abierta. */
  | 'none';

export interface PlatformBusinessDto {
  id: Uuid;
  name: string;
  rut: string | null;
  status: BusinessStatus;
  createdAt: IsoDateTime;
  owner: {
    state: OwnerState;
    /** Del primer dueño activo o, si no hay, de la invitación abierta. */
    email: string | null;
    name: string | null;
  };
}

/** `GET /api/platform/businesses` */
export interface PlatformBusinessQuery extends CursorQuery {
  status?: BusinessStatus;
  /** Busca en el nombre (sin distinguir mayúsculas ni tildes). */
  q?: string;
}

/** `POST /api/platform/businesses`: crea el negocio e invita a su dueño. */
export interface CreateBusinessRequest {
  name: string;
  rut?: string | null;
  ownerEmail: string;
}

export interface CreateBusinessResponse {
  business: PlatformBusinessDto;
  delivery: EmailDelivery;
}

/** `POST /api/platform/businesses/:businessId/{suspend,reactivate}` */
export interface ChangeBusinessStatusRequest {
  /** Obligatorio al suspender (400 `REASON_REQUIRED`). */
  reason?: string;
}

/**
 * `POST /api/platform/businesses/:businessId/owner-invitations`: invita a un
 * dueño. Si ya hay una invitación de dueño abierta para ese correo, la reenvía.
 */
export interface InviteOwnerRequest {
  email: string;
}

export interface InviteOwnerResponse {
  invitationId: Uuid;
  expiresAt: IsoDateTime;
  delivery: EmailDelivery;
}
