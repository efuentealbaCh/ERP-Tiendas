/**
 * Rutas de acceso bajo `/api/auth` (diseño de la fase 1, sección 9.1).
 *
 * Better Auth atiende ingreso, cierre y cambio de clave pasando por los mismos
 * controles que las demás rutas (`Origin`, JSON, límites en Valkey y cuenta sin
 * cajero), y sus respuestas JSON se filtran para nunca exponer tokens de sesión
 * en el cuerpo (la sesión viaja solo en la cookie `HttpOnly`).
 *
 * `/auth/get-session` y `/auth/me` pasan por `AuthService.authenticate`, así
 * una cuenta desactivada o sesión revocada pierde acceso en ambos endpoints.
 */
import { normalizeEmail } from '@app/utils';
import { fromNodeHeaders } from 'better-auth/node';
import { Effect } from 'effect';
import type { Request, Response } from 'express';
import type { RequestContext, Route } from '../../http/routes';
import { unauthenticated, type AuthService } from './auth.service';
import type { BetterAuth } from './better-auth';
import { assertStrongPassword } from './password';

/** En las rutas con sesión, el control de acceso ya la dejó en el contexto. */
function sessionOf({ session }: RequestContext) {
  if (!session) throw unauthenticated();
  return session;
}

/** El cuerpo ya leído como JSON, si es un objeto. */
function bodyOf(request: Request): Record<string, unknown> | null {
  const body: unknown = request.body;
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

/** Elimina `token` de las respuestas JSON de Better Auth (cookie-only). */
function stripTokens(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }
  const clone: Record<string, unknown> = {
    ...(value as Record<string, unknown>),
  };
  delete clone.token;
  if (
    typeof clone.session === 'object' &&
    clone.session !== null &&
    !Array.isArray(clone.session)
  ) {
    const sessionClone = { ...(clone.session as Record<string, unknown>) };
    delete sessionClone.token;
    clone.session = sessionClone;
  }
  return clone;
}

/**
 * Envía la solicitud al manejador Web API de Better Auth, conserva status y
 * `Set-Cookie`, y retira cualquier `token` del cuerpo JSON.
 */
async function forwardBetterAuth(
  betterAuth: BetterAuth,
  request: Request,
  response: Response,
): Promise<void> {
  const protocol =
    (typeof request.headers['x-forwarded-proto'] === 'string'
      ? request.headers['x-forwarded-proto'].split(',')[0]?.trim()
      : undefined) || (request.secure ? 'https' : 'http');
  const host = request.headers.host ?? 'localhost';
  const url = `${protocol}://${host}${request.originalUrl}`;

  const headers = fromNodeHeaders(request.headers);
  // Al modificar `request.body` (email normalizado o revokeOtherSessions), el
  // `content-length` original ya no coincide.
  headers.delete('content-length');

  const hasBody =
    request.method !== 'GET' &&
    request.method !== 'HEAD' &&
    request.body !== undefined;
  const webRequest = new globalThis.Request(url, {
    method: request.method,
    headers,
    body: hasBody ? JSON.stringify(request.body) : undefined,
  });

  const webResponse = await betterAuth.handler(webRequest);

  for (const [key, value] of webResponse.headers.entries()) {
    if (key.toLowerCase() === 'set-cookie') continue;
    if (key.toLowerCase() === 'content-length') continue;
    response.setHeader(key, value);
  }
  for (const cookie of webResponse.headers.getSetCookie()) {
    response.append('Set-Cookie', cookie);
  }

  const text = await webResponse.text();
  if (!text) {
    response.status(webResponse.status).end();
    return;
  }

  const contentType = webResponse.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      const parsed: unknown = JSON.parse(text);
      response.status(webResponse.status).json(stripTokens(parsed));
      return;
    } catch {
      // Si no es JSON válido, se reenvía tal cual.
    }
  }
  response.status(webResponse.status).send(text);
}

export function authRoutes(
  auth: AuthService['Service'],
  betterAuth: BetterAuth,
): Route[] {
  return [
    {
      method: 'post',
      path: '/auth/sign-in/email',
      policy: { public: true, limit: 'login' },
      handler: (request, response) => {
        const body = bodyOf(request);
        // Los correos se guardan normalizados: ' Ana@X.cl ' es 'ana@x.cl'.
        if (body && typeof body.email === 'string') {
          const email = normalizeEmail(body.email);
          body.email = email;
          return betterAuth.runWithSignInSnapshot(email, () =>
            forwardBetterAuth(betterAuth, request, response),
          );
        }
        return forwardBetterAuth(betterAuth, request, response);
      },
    },
    {
      method: 'post',
      path: '/auth/sign-out',
      // Pública: también cierra una sesión que ya no sirve para el ERP.
      policy: { public: true },
      handler: (request, response) =>
        forwardBetterAuth(betterAuth, request, response),
    },
    {
      method: 'get',
      path: '/auth/get-session',
      policy: { public: true },
      handler: (request, response) =>
        Effect.gen(function* () {
          const authenticated = yield* auth.authenticate(
            fromNodeHeaders(request.headers),
          );
          if (!authenticated) {
            response.status(200).json(null);
            return;
          }
          for (const cookie of authenticated.cookies) {
            response.append('Set-Cookie', cookie);
          }
          const { sessionId, userId, name, email, isPlatformAdmin, acting } =
            authenticated.identity;
          response.status(200).json({
            session: { id: sessionId, userId },
            user: {
              id: userId,
              name,
              email,
              isPlatformAdmin: acting ? false : isPlatformAdmin,
            },
          });
        }),
    },
    {
      method: 'post',
      path: '/auth/change-password',
      policy: { session: 'account', limit: 'password' },
      handler: (request, response, context) => {
        const { email, name } = sessionOf(context);
        const body = bodyOf(request);
        if (body && typeof body.newPassword === 'string') {
          assertStrongPassword(body.newPassword, { email, name });
        }
        // Cambiar la clave cierra siempre las demás sesiones.
        request.body = { ...body, revokeOtherSessions: true };
        return forwardBetterAuth(betterAuth, request, response);
      },
    },
    {
      method: 'get',
      path: '/auth/me',
      policy: { session: 'any' },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response.status(200).json(yield* auth.me(sessionOf(context)));
        }),
    },
  ];
}
