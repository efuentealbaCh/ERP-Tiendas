/** Esquema, credenciales opcionales (se descartan) y host con su puerto. */
const APP_URL =
  /^(https?):\/\/(?:[^@/?#]*@)?([^/?#:@\s]+(?::\d{1,5})?)(?:[/?#]|$)/i;

/**
 * El origen de las imágenes públicas: `media.<dominio>` de la URL pública de la
 * aplicación. La api arma con él las URLs de fotos y logos, y la web lo admite
 * en su CSP: una sola regla para ambos lados (R14). No usa `URL` para servir
 * igual en cualquier entorno.
 *
 * @returns `null` si `appUrl` no es una URL http(s).
 */
export function mediaOrigin(appUrl: string | undefined): string | null {
  const match = appUrl ? APP_URL.exec(appUrl.trim()) : null;
  if (!match) return null;
  return `${match[1]!.toLowerCase()}://media.${match[2]!.toLowerCase()}`;
}
