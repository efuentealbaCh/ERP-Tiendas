/**
 * El token de una invitación (decisión D1-B): `<businessId>.<secreto>`. El id del
 * negocio no es secreto; lo que autoriza es el secreto, que solo se busca dentro
 * de ese negocio.
 */
import { apiError } from '../../http/api-error';
import { hashSecretToken } from '../auth/secret-token';

const TOKEN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

export function formatInvitationToken(
  businessId: string,
  secret: string,
): string {
  return `${businessId}.${secret}`;
}

export function invitationNotFound() {
  return apiError(404, 'INVITATION_NOT_FOUND', 'No encontramos la invitación.');
}

/** @throws {ApiError} 404 `INVITATION_NOT_FOUND` si no tiene esa forma. */
export function parseInvitationToken(token: string): {
  businessId: string;
  secretHash: Buffer;
} {
  const match = TOKEN.exec(token);
  if (!match) throw invitationNotFound();
  return { businessId: match[1]!, secretHash: hashSecretToken(match[2]!) };
}
