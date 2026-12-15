/**
 * Variables de Garage para levantar la api en pruebas que no tocan fotos: nada
 * escucha ahí, y la api no se conecta al arrancar ni en su salud.
 */
export const UNREACHABLE_MEDIA_ENV = {
  S3_ENDPOINT: 'http://127.0.0.1:1',
  S3_REGION: 'garage',
  S3_MEDIA_BUCKET: 'erp-media',
  S3_MEDIA_ACCESS_KEY_ID: 'GKintegration',
  S3_MEDIA_SECRET_ACCESS_KEY: 'integration-media-secret',
};
