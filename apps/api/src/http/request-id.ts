import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

/**
 * Identificador nuevo en cada solicitud, para unir la respuesta con los logs y
 * la auditoría. El que mande el cliente no se usa.
 */
export const assignRequestId: RequestHandler = (_request, response, next) => {
  const requestId = randomUUID();
  response.locals.requestId = requestId;
  response.setHeader('X-Request-Id', requestId);
  next();
};
