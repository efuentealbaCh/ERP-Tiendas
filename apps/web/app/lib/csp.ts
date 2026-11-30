/**
 * Política de seguridad de contenido de las páginas (diseño de la fase 1,
 * sección 12). TanStack Start inserta scripts en línea para hidratar, así que
 * cada respuesta lleva un nonce propio y no se admite `unsafe-inline`.
 */

/** 128 bits al azar en hexadecimal. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

/** El origen de las imágenes públicas: `media.<dominio>` de la URL pública. */
export function mediaOrigin(appUrl: string | undefined): string | null {
  if (!appUrl || !URL.canParse(appUrl)) return null;
  const { protocol, host } = new URL(appUrl);
  return `${protocol}//media.${host}`;
}

export function buildCsp(nonce: string, media: string | null): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' data:${media ? ` ${media}` : ''}`,
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}
