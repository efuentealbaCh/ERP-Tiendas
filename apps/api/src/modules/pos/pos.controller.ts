/** Rutas de la caja de un local. */
import { salesQuerySchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { SalesService } from './sales.service';

export function posRoutes(sales: SalesService['Service']): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/stores/:storeId/sales',
      policy: { business: { action: 'pos.sell', store: true, module: 'pos' } },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const query = yield* parseBodyEffect(salesQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* sales.day(businessOf(context), query));
        }),
    },
  ];
}
