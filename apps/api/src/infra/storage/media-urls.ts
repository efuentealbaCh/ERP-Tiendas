import type { MediaImageDto } from '@app/types';
import { mediaOrigin } from '@app/utils';

/**
 * Origen de las imágenes públicas: `MEDIA_PUBLIC_URL` en desarrollo (Garage
 * sin Caddy); si no, `media.<dominio>` de `APP_URL`, la misma regla de la CSP
 * de la web (R14). Los dos llegan validados como orígenes sin barra final.
 */
export function mediaUrlOf(env: {
  readonly APP_URL: string;
  readonly MEDIA_PUBLIC_URL?: string | undefined;
}): string {
  const url = env.MEDIA_PUBLIC_URL ?? mediaOrigin(env.APP_URL);
  if (url === null) throw new Error('APP_URL no es una URL http(s)');
  return url;
}

/** URLs de una imagen guardada con `MediaStorage.putPhoto`; sin clave, `null`. */
export function mediaImage(
  mediaUrl: string,
  key: string | null,
): MediaImageDto | null {
  if (key === null) return null;
  return {
    thumbnailUrl: `${mediaUrl}/${key}/256.webp`,
    fullUrl: `${mediaUrl}/${key}/1024.webp`,
  };
}
