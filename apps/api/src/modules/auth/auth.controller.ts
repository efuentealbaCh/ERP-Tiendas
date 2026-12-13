/** Rutas de acceso bajo `/api/auth` (diseño de la fase 1, sección 9.1). */
import { changePasswordRequestSchema, loginRequestSchema } from '@app/utils';
import { Effect } from 'effect';
import { ApiError } from '../../http/api-error';
import type { RequestContext, Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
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

export function authRoutes(auth: AuthService['Service']): Route[] {
  return [
    {
      method: 'post',
      path: '/auth/login',
      policy: { public: true, limit: 'login' },
      handler: (request, response, { requestId }) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(loginRequestSchema, request.body);
          const { me, session } = yield* auth.login(body, requestId);
          setSessionCookies(response, session);
          response.status(200).json(me);
        }),
    },
    {
      method: 'post',
      path: '/auth/refresh',
      policy: { public: true, limit: 'refresh' },
      handler: (request, response, { requestId }) =>
        Effect.gen(function* () {
          const { refreshToken } = readSessionCookies(request);
          const session = yield* auth.refresh(refreshToken, requestId).pipe(
            // Solo si la sesión no sirve: con otro error, la cookie puede
            // servir.
            Effect.tapError((error) =>
              Effect.sync(() => {
                if (error instanceof ApiError && error.statusCode === 401) {
                  clearSessionCookies(response);
                }
              }),
            ),
          );
          setSessionCookies(response, session);
          response.status(204).end();
        }),
    },
    {
      method: 'post',
      path: '/auth/logout',
      // Pública: también cierra una sesión cuyo token de acceso ya venció.
      policy: { public: true },
      handler: (request, response, { requestId }) =>
        Effect.gen(function* () {
          yield* auth.logout(readSessionCookies(request), requestId);
          clearSessionCookies(response);
          response.status(204).end();
        }),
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
    {
      method: 'post',
      path: '/auth/password',
      policy: { session: 'account', limit: 'password' },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            changePasswordRequestSchema,
            request.body,
          );
          setSessionCookies(
            response,
            yield* auth.changePassword(
              sessionOf(context),
              body,
              context.requestId,
            ),
          );
          response.status(204).end();
        }),
    },
  ];
}
