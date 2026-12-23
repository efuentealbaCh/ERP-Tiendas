/** Rutas del inicio de un local. */
import { tradeQuerySchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { DashboardService } from './dashboard.service';

export function dashboardRoutes(
  dashboard: DashboardService['Service'],
): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/stores/:storeId/dashboard',
      policy: { business: { action: 'dashboard.view', store: true } },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(yield* dashboard.today(businessOf(context)));
        }),
    },
    {
      method: 'get',
      path: '/businesses/:businessId/stores/:storeId/dashboard/trade',
      policy: { business: { action: 'reports.view', store: true } },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const { days } = yield* parseBodyEffect(tradeQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* dashboard.trade(businessOf(context), days));
        }),
    },
  ];
}
