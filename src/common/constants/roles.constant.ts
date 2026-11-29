/**
 * Nombre del rol sembrado por la migración `SeedAdminUser` — ver CLAUDE.md
 * regla 21. Único rol "conocido" por el sistema hoy (limitación documentada
 * en regla 13: sin permisos granulares, se valida por nombre); el resto de
 * los roles los define el negocio libremente desde `/roles`.
 */
export const ADMIN_ROLE_NAME = 'Administrador';
