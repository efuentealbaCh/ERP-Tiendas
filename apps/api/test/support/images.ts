/**
 * Imágenes de las pruebas de integración: las mismas de `compose.yaml`. Al subir
 * una versión se cambian en ambos lados; `images.spec.ts` lo comprueba.
 */
export const POSTGRES_IMAGE = 'postgres:18.7-alpine';
export const VALKEY_IMAGE = 'valkey/valkey:8.1.10-alpine';
export const GARAGE_IMAGE = 'dxflrs/garage:v2.4.1';
