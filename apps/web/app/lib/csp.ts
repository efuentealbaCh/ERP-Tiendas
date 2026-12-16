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

/**
 * `media` es `mediaOrigin(VITE_APP_URL)` de `@app/utils`, la misma regla de la
 * api. `wasm-unsafe-eval` es para el lector de códigos de la cámara, que
 * compila WebAssembly, y `blob:` para la vista previa de una foto antes de
 * subirla.
 */
export function buildCsp(nonce: string, media: string | null): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
    `img-src 'self' data: blob:${media ? ` ${media}` : ''}`,
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}
