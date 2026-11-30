/**
 * Tipos de uso general en los contratos de la api. Solo tipos y constantes: la
 * validación vive en los DTO de la api y en los esquemas zod de la web.
 */

/** UUID en texto. Los genera PostgreSQL (`uuidv7()`). */
export type Uuid = string;

/** Instante en ISO 8601 con zona UTC, p. ej. `2026-11-30T19:16:23.000Z`. */
export type IsoDateTime = string;

/** Día de calendario `AAAA-MM-DD`, en la zona horaria del local. */
export type IsoDate = string;

/** Paginación por cursor (keyset). El cursor es opaco para el cliente. */
export interface CursorQuery {
  cursor?: string;
  /** Entre 1 y `PAGE_LIMIT_MAX`; por defecto `PAGE_LIMIT_DEFAULT`. */
  limit?: number;
}

export const PAGE_LIMIT_DEFAULT = 50;
export const PAGE_LIMIT_MAX = 100;

/** Una página de resultados. `nextCursor` es `null` en la última. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/**
 * Resultado de encolar un correo. Si la cola no responde, el cambio igual queda
 * guardado y la pantalla ofrece reenviar.
 */
export type EmailDelivery = 'queued' | 'not_queued';
