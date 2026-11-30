/**
 * Las cookies de sesión (diseño de la fase 1, sección 6.1). El JavaScript del
 * navegador no las ve.
 */
import { parseCookie } from 'cookie';
import type { CookieOptions, Request, Response } from 'express';
import type { IssuedSession, PresentedTokens } from './auth.service';
import { ACCESS_TOKEN_TTL_SECONDS } from './session-policy';

const ACCESS_COOKIE = 'erp_at';
const REFRESH_COOKIE = 'erp_rt';

// `Secure` también en desarrollo: se acepta en `http://localhost`.
const BASE: CookieOptions = { httpOnly: true, secure: true };
const ACCESS: CookieOptions = { ...BASE, sameSite: 'lax', path: '/' };
// Solo viaja a las rutas de acceso.
const REFRESH: CookieOptions = {
  ...BASE,
  sameSite: 'strict',
  path: '/api/auth',
};

export function readSessionCookies(request: Request): PresentedTokens {
  const cookies = parseCookie(request.headers.cookie ?? '');
  return {
    accessToken: cookies[ACCESS_COOKIE],
    refreshToken: cookies[REFRESH_COOKIE],
  };
}

export function setSessionCookies(
  response: Response,
  session: IssuedSession,
): void {
  response.cookie(ACCESS_COOKIE, session.accessToken, {
    ...ACCESS,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1_000,
  });
  response.cookie(REFRESH_COOKIE, session.refreshToken, {
    ...REFRESH,
    maxAge: Math.max(0, session.refreshExpiresAt.getTime() - Date.now()),
  });
}

export function clearSessionCookies(response: Response): void {
  response.clearCookie(ACCESS_COOKIE, ACCESS);
  response.clearCookie(REFRESH_COOKIE, REFRESH);
}
