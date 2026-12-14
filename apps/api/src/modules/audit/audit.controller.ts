/** `GET /api/businesses/:businessId/audit` (diseño de la fase 1, sección 9.3). */
import { auditQuerySchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { AuditLogService } from './audit-log.service';

export function auditRoutes(auditLog: AuditLogService['Service']): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/audit',
      policy: { business: { action: 'audit.view', account: true } },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          // La cadena de consulta se valida como cualquier otra entrada.
          const query = yield* parseBodyEffect(auditQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* auditLog.list(businessOf(context), query));
        }),
    },
  ];
}
