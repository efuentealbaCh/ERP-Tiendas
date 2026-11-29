import { AccessTokenPayload } from '../../modules/auth/types/access-token-payload.interface';

/**
 * Aumenta el tipo `Request` de Express con `user`, seteado por `AuthGuard`
 * (`common/guards/auth.guard.ts`) tras verificar el access token JWT. Sin
 * esto, cada acceso a `request.user` en el guard/decorador necesitaría un
 * cast manual.
 */
declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}
