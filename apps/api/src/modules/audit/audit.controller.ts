/** `GET /api/businesses/:businessId/audit` (diseño de la fase 1, sección 9.3). */
import { auditQuerySchema } from '@app/utils';
import { businessOf, type Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import type { AuditLogService } from './audit-log.service';

export function auditRoutes(auditLog: AuditLogService): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/audit',
      policy: { business: { action: 'audit.view', account: true } },
      handler: async (request, response, context) => {
        // La cadena de consulta se valida como cualquier otra entrada.
        const query = parseBody(auditQuerySchema, { ...request.query });
        response
          .status(200)
          .json(await auditLog.list(businessOf(context), query));
      },
    },
  ];
}
