/** Rutas de clientes. Sin módulo: los usan la caja y la agenda. */
import { customersQuerySchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { CustomersService } from './customers.service';

const PATH = '/businesses/:businessId/customers';
const VIEW = { business: { action: 'customers.view' } } as const;

export function customerRoutes(
  customers: CustomersService['Service'],
): Route[] {
  return [
    {
      method: 'get',
      path: PATH,
      policy: VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const query = yield* parseBodyEffect(customersQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* customers.list(businessOf(context), query));
        }),
    },
    {
      method: 'get',
      path: `${PATH}/summary`,
      policy: VIEW,
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(yield* customers.summary(businessOf(context)));
        }),
    },
    {
      method: 'get',
      path: `${PATH}/:customerId`,
      policy: VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* customers.get(
                businessOf(context),
                String(request.params.customerId),
              ),
            );
        }),
    },
  ];
}
