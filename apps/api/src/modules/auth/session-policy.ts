/** Duraciones de una sesión (diseño de la fase 1, sección 6 y decisión D4). */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
/** Se cierra tras este tiempo sin renovarse. */
export const SESSION_IDLE_DAYS = 7;
/** Y, aunque se use, a este tiempo del ingreso. */
export const SESSION_ABSOLUTE_DAYS = 30;
/** Una sesión que dejó de servir se borra pasado este tiempo. */
export const SESSION_RETENTION_DAYS = 30;
