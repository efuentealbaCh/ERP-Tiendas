/** Rutas de los locales de un negocio (diseño de la fase 1, sección 9.3). */
import { createStoreRequestSchema, updateStoreRequestSchema } from '@app/utils';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { StoresService } from './stores.service';

/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { action: 'settings.manage', account: true } as const;

export function storeRoutes(stores: StoresService['Service']): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/stores',
      policy: { business: {} },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response.status(200).json(yield* stores.list(businessOf(context)));
        }),
    },
    {
      method: 'post',
      path: '/businesses/:businessId/stores',
      policy: { business: CHANGE },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            createStoreRequestSchema,
            request.body,
          );
          response
            .status(201)
            .json(
              yield* stores.create(
                businessOf(context),
                body,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'patch',
      path: '/businesses/:businessId/stores/:storeId',
      policy: {
        business: {
          ...CHANGE,
          store: true,
          // Es la ruta que edita el local: también lo reactiva.
          allowInactiveStore: true,
        },
      },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            updateStoreRequestSchema,
            request.body,
          );
          response
            .status(200)
            .json(
              yield* stores.update(
                businessOf(context),
                body,
                context.requestId,
              ),
            );
        }),
    },
  ];
}
