/** Destino por defecto después de ingresar. */
export const DEFAULT_NEXT = '/inicio';

/** Base ficticia: sirve para resolver la ruta y ver si cambia de origen. */
const BASE = 'http://safe-next.invalid';

/** Controles, espacios y barras invertidas: el navegador los reinterpreta. */
// eslint-disable-next-line no-control-regex -- justamente se rechazan
const UNSAFE = /[\u0000- \u007f\\]/;

/**
 * Valida el parámetro `next` de `/ingresar` para que solo lleve a una pantalla
 * de esta aplicación (protección contra redirección abierta).
 *
 * @param value Lo que venga en la URL, de cualquier tipo.
 * @returns La ruta propia, o `fallback` si no es segura. También si apunta a
 *   `/ingresar` (bucle) o a la api.
 */
export function safeNext(value: unknown, fallback = DEFAULT_NEXT): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return fallback;
  if (UNSAFE.test(value)) return fallback;
  const url = new URL(value, BASE);
  const { pathname } = url;
  if (
    url.origin !== BASE ||
    // Al resolver `..` puede quedar una ruta que apunta a otro sitio.
    pathname.startsWith('//') ||
    pathname === '/ingresar' ||
    pathname.startsWith('/api/')
  ) {
    return fallback;
  }
  return `${pathname}${url.search}${url.hash}`;
}
