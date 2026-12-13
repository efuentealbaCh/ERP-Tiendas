/**
 * Rutas de acceso bajo `/api/auth` (diseño de la fase 1, sección 9.1).
 *
 * Better Auth atiende solo las cuatro que se declaran aquí (ingreso, cierre,
 * sesión y cambio de clave), y pasan por los mismos controles que las demás
 * rutas: `Origin`, JSON, límites en Valkey y cuenta sin cajero. Todo lo demás de
 * Better Auth (registro, correo, proveedores…) queda sin montar: no hay ruta.
 */
import { normalizeEmail } from '@app/utils';
import { Effect } from 'effect';
import type { Request, Response } from 'express';
import type { RequestContext, Route } from '../../http/routes';
import { unauthenticated, type AuthService } from './auth.service';
import { assertStrongPassword } from './password';

/** El manejador nativo de Better Auth (`toNodeHandler`). */
export type BetterAuthHandler = (
  request: Request,
  response: Response,
) => Promise<void>;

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

export function authRoutes(
  auth: AuthService['Service'],
  betterAuth: BetterAuthHandler,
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
          body.email = normalizeEmail(body.email);
        }
        return betterAuth(request, response);
      },
    },
    {
      method: 'post',
      path: '/auth/sign-out',
      // Pública: también cierra una sesión que ya no sirve para el ERP.
      policy: { public: true },
      handler: betterAuth,
    },
    {
      method: 'get',
      path: '/auth/get-session',
      policy: { public: true },
      handler: betterAuth,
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
        return betterAuth(request, response);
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
