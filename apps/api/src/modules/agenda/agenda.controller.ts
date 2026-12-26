/** Rutas de la agenda de un local. */
import { appointmentsQuerySchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { AgendaService } from './agenda.service';

export function agendaRoutes(agenda: AgendaService['Service']): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/stores/:storeId/appointments',
      // No `agenda.view`: un profesional solo ve la suya, y las citas todavía
      // no tienen recurso con que distinguirla.
      policy: {
        business: { action: 'agenda.manage', store: true, module: 'agenda' },
      },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const query = yield* parseBodyEffect(appointmentsQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* agenda.list(businessOf(context), query));
        }),
    },
  ];
}
