/**
 * Quién es la persona de una solicitud y el ingreso por detrás de las
 * invitaciones (diseño de la fase 1, secciones 6.2 y 6.3). El ingreso, el
 * cierre y el cambio de clave de la persona los atiende Better Auth en
 * `/api/auth`; aquí se lee su sesión contra la base del ERP. Nunca se registran
 * claves, tokens ni correos.
 */
import type { MeResponse } from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { SessionIdentity } from '../../http/routes';
import { BetterAuthService, TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { BusinessAccessService } from '../businesses/business-access.service';
import { MembershipsService } from '../members/memberships.service';
import type { Account } from './account.repository';
import { SessionRepository } from './session.repository';

/** Una sesión vigente leída de la solicitud y las cookies que renuevan su vida. */
export interface Authenticated {
  readonly identity: SessionIdentity;
  /** Valores de `Set-Cookie` que Better Auth quiere enviar (renovación). */
  readonly cookies: readonly string[];
}

export function unauthenticated() {
  return apiError(
    401,
    'UNAUTHENTICATED',
    'Tu sesión terminó. Vuelve a ingresar.',
  );
}

/** El mismo error exista o no la cuenta. */
export function invalidCredentials() {
  return apiError(
    401,
    'INVALID_CREDENTIALS',
    'El correo o la clave no son correctos.',
  );
}

type Profile = Pick<Account, 'id' | 'name' | 'email' | 'isPlatformAdmin'>;

export class AuthService extends Context.Service<AuthService>()(
  '@app/api/AuthService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const memberships = yield* MembershipsService;
      const cashiers = yield* BusinessAccessService;
      const betterAuth = yield* BetterAuthService;
      const sessions = new SessionRepository();

      const describe = Effect.fnUntraced(function* (
        account: Profile,
      ): Effect.fn.Return<MeResponse, ServiceError> {
        const { id, name, email, isPlatformAdmin } = account;
        return {
          user: { id, name, email, isPlatformAdmin },
          memberships: yield* memberships.listOwn(id),
          acting: null,
        };
      });

      /**
       * Abre una sesión de Better Auth para quien acaba de probar su clave
       * (aceptar una invitación). Falla con 401 `INVALID_CREDENTIALS`.
       *
       * @param headers Los de la solicitud: dan la IP y el navegador de la sesión.
       * @returns Los valores de `Set-Cookie` de la respuesta.
       */
      const signIn = Effect.fn('AuthService.signIn')(function* (
        credentials: { readonly email: string; readonly password: string },
        headers: Headers,
      ): Effect.fn.Return<readonly string[], ServiceError> {
        const response = yield* Effect.promise(() =>
          betterAuth.api.signInEmail({
            body: credentials,
            headers,
            asResponse: true,
          }),
        );
        if (!response.ok) return yield* invalidCredentials();
        return response.headers.getSetCookie();
      });

      /**
       * La persona de la sesión de Better Auth que traen los encabezados, si
       * sigue vigente en la base del ERP: cuenta activa, sin revocar y con su
       * cajero. `null` si no hay sesión.
       */
      const authenticate = Effect.fn('AuthService.authenticate')(function* (
        headers: Headers,
      ): Effect.fn.Return<Authenticated | null, ServiceError> {
        const found = yield* Effect.promise(() =>
          betterAuth.api.getSession({ headers, returnHeaders: true }),
        );
        if (!found.response) return null;
        const { session, user } = found.response;
        const identity = yield* db.runGlobalEffect((tx) =>
          dbEffect(() => sessions.findIdentity(tx, session.id, user.id)),
        );
        if (!identity) return null;
        return { identity, cookies: found.headers.getSetCookie() };
      });

      /**
       * Con un cajero activo, `user` sigue siendo quien abrió la sesión, pero
       * sin lo que el cajero no puede usar: no es operador y solo ve el negocio
       * del dispositivo, con los roles del cajero.
       */
      const me = Effect.fn('AuthService.me')(function* (
        identity: SessionIdentity,
      ): Effect.fn.Return<MeResponse, ServiceError> {
        const { acting, userId: id, name, email } = identity;
        if (!acting) return yield* describe({ ...identity, id });
        return {
          user: { id, name, email, isPlatformAdmin: false },
          ...(yield* cashiers.describeCashier(identity, acting)),
        };
      });

      return { signIn, authenticate, me, describe };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
