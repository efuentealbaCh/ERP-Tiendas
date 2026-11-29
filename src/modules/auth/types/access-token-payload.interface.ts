/**
 * Claims del access token JWT. `sub` sigue la convención estándar del
 * claim (subject = id del usuario); `role` viaja embebido para que los
 * guards de autorización por rol (futuros) no necesiten una query a BD
 * en cada request solo para saber el rol de quien llama.
 */
export interface AccessTokenPayload {
  sub: string;
  username: string;
  role: string;
}
