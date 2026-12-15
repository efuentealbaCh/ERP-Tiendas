import type { MediaImageDto } from './catalog.js';
import type { Uuid } from './common.js';
import type { ModuleKey } from './index.js';

/**
 * Contratos del negocio, sus módulos y sus locales. Rutas bajo
 * `/api/businesses/:businessId`.
 */

/** Un negocio suspendido queda en solo lectura. */
export const BUSINESS_STATUSES = ['active', 'suspended'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

/** Zona horaria de un local nuevo si no se indica otra. */
export const DEFAULT_TIMEZONE = 'America/Santiago';

/** `GET /api/businesses/:businessId` */
export interface BusinessDto {
  id: Uuid;
  name: string;
  /** Normalizado (`12345678-9`); la web lo muestra con `formatRut()`. */
  rut: string | null;
  status: BusinessStatus;
  /** Módulos activados. Un módulo sin fila cuenta como desactivado. */
  modules: Record<ModuleKey, boolean>;
  /** Sin logo, la web muestra la inicial del negocio. Subirlo no cambia `revision`. */
  logo: MediaImageDto | null;
  revision: number;
}

/** `PATCH /api/businesses/:businessId` (solo dueño). */
export interface UpdateBusinessRequest {
  name?: string;
  rut?: string | null;
  /** Revisión leída; si cambió, 409 `BUSINESS_CHANGED`. */
  revision: number;
}

/** `PUT /api/businesses/:businessId/modules/:module` (solo dueño). */
export interface SetModuleRequest {
  enabled: boolean;
}

export interface BusinessModuleDto {
  module: ModuleKey;
  enabled: boolean;
}

/** Un local del negocio. */
export interface StoreDto {
  id: Uuid;
  name: string;
  address: string | null;
  /** Zona IANA, p. ej. `America/Santiago`. */
  timezone: string;
  active: boolean;
  revision: number;
}

/** `POST /api/businesses/:businessId/stores` (solo dueño). */
export interface CreateStoreRequest {
  name: string;
  address?: string | null;
  /** Por defecto `DEFAULT_TIMEZONE`. */
  timezone?: string;
}

/** `PATCH /api/businesses/:businessId/stores/:storeId` (solo dueño). */
export interface UpdateStoreRequest {
  name?: string;
  address?: string | null;
  timezone?: string;
  /** Desactivar el último local activo: 409 `LAST_STORE`. */
  active?: boolean;
  revision: number;
}
