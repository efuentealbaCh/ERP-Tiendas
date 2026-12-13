/** Rutas de acceso bajo `/api/auth` (diseño de la fase 1, sección 9.1). */
import { changePasswordRequestSchema, loginRequestSchema } from '@app/utils';
import { ApiError } from '../../http/api-error';
import type { RequestContext, Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import { unauthenticated, type AuthService } from './auth.service';
import {
  clearSessionCookies,
  readSessionCookies,
  setSessionCookies,
} from './cookies';

/** En las rutas con sesión, el control de acceso ya la dejó en el contexto. */
function sessionOf({ session }: RequestContext) {
  if (!session) throw unauthenticated();
  return session;
}

export function authRoutes(auth: AuthService): Route[] {
  return [
    {
      method: 'post',
      path: '/auth/login',
      policy: { public: true, limit: 'login' },
      handler: async (request, response, { requestId }) => {
        const body = parseBody(loginRequestSchema, request.body);
        const { me, session } = await auth.login(body, requestId);
        setSessionCookies(response, session);
        response.status(200).json(me);
      },
    },
    {
      method: 'post',
      path: '/auth/refresh',
      policy: { public: true, limit: 'refresh' },
      handler: async (request, response, { requestId }) => {
        const { refreshToken } = readSessionCookies(request);
        try {
          setSessionCookies(
            response,
            await auth.refresh(refreshToken, requestId),
          );
        } catch (error) {
          // Solo si la sesión no sirve: con otro error, la cookie puede servir.
          if (error instanceof ApiError && error.statusCode === 401) {
            clearSessionCookies(response);
          }
          throw error;
        }
        response.status(204).end();
      },
    },
    {
      method: 'post',
      path: '/auth/logout',
      // Pública: también cierra una sesión cuyo token de acceso ya venció.
      policy: { public: true },
      handler: async (request, response, { requestId }) => {
        await auth.logout(readSessionCookies(request), requestId);
        clearSessionCookies(response);
        response.status(204).end();
      },
    },
    {
      method: 'get',
      path: '/auth/me',
      policy: { session: 'any' },
      handler: async (_request, response, context) => {
        response.status(200).json(await auth.me(sessionOf(context)));
      },
    },
    {
      method: 'post',
      path: '/auth/password',
      policy: { session: 'account', limit: 'password' },
      handler: async (request, response, context) => {
        const body = parseBody(changePasswordRequestSchema, request.body);
        setSessionCookies(
          response,
          await auth.changePassword(
            sessionOf(context),
            body,
            context.requestId,
          ),
        );
        response.status(204).end();
      },
    },
  ];
}
