/** Rutas del stock de un local. */
import { stockQuerySchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { StockService } from './stock.service';

const STORE = '/businesses/:businessId/stores/:storeId/inventory';
const VIEW = {
  business: { action: 'inventory.view', store: true, module: 'inventory' },
} as const;

export function inventoryRoutes(stock: StockService['Service']): Route[] {
  return [
    {
      method: 'get',
      path: STORE,
      policy: VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const query = yield* parseBodyEffect(stockQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* stock.list(businessOf(context), query));
        }),
    },
    {
      method: 'get',
      path: `${STORE}/summary`,
      policy: VIEW,
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response.status(200).json(yield* stock.summary(businessOf(context)));
        }),
    },
  ];
}
