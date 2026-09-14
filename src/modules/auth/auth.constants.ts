import { CookieOptions } from 'express';

/** Nombres de cookie centralizados — el controller que las setea y el
 * guard que las lee deben coincidir siempre; un solo lugar evita que se
 * desincronicen. */
export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

/**
 * Cookie de CSRF: a propósito NO httpOnly (el frontend necesita leer su
 * valor con JS para ecoarlo en el header `X-CSRF-Token`) — es el patrón
 * "double-submit cookie". No es secreta: su seguridad viene de que un
 * sitio malicioso no puede leer cookies de este origen (same-origin
 * policy), así que no puede reproducir el valor en el header.
 */
export const CSRF_COOKIE = 'csrf_token';
export const CSRF_HEADER = 'x-csrf-token';

const isProduction = process.env.NODE_ENV === 'production';

/**
 * `Secure` solo en producción: en dev local se sirve por HTTP plano
 * (`http://localhost`), y `Secure` haría que el navegador nunca mande la
 * cookie de vuelta, rompiendo el login en desarrollo.
 */
export const httpOnlyCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax',
  path: '/',
};

export const csrfCookieOptions: CookieOptions = {
  httpOnly: false,
  secure: isProduction,
  sameSite: 'lax',
  path: '/',
};
