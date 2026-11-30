/**
 * Contratos de los trabajos de BullMQ: nombres de cola, payloads y opciones con
 * las que se encolan. Quien encola (api, pruebas) y quien procesa (workers)
 * usan estas mismas definiciones.
 */

/** Cola de diagnóstico: solo comprueba el recorrido encolar → procesar. */
export const SYSTEM_PING_QUEUE = 'system-ping';
export const SYSTEM_PING_JOB = 'ping';

/** Datos del ping. No lleva información de ningún negocio ni datos personales. */
export interface SystemPingPayload {
  /** UUID que identifica el ping. */
  pingId: string;
  /** Instante en que se pidió, en ISO 8601 (UTC). */
  sentAt: string;
}

/** Resultado del ping: depende solo del payload, así que repetirlo no cambia nada. */
export type SystemPingResult = SystemPingPayload;

/** `jobId` determinista: encolar dos veces el mismo ping crea un solo trabajo. */
export function systemPingJobId(pingId: string): string {
  return `ping-${pingId}`;
}

/**
 * Opciones al encolar un ping: reintentos con espera exponencial y limpieza
 * solo de los completados. Los fallidos nunca se borran automáticamente.
 */
export const SYSTEM_PING_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: { age: 3600, count: 100 },
  removeOnFail: false,
} as const;
