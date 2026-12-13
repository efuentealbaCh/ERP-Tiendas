/** Rutas de los locales de un negocio (diseño de la fase 1, sección 9.3). */
import { createStoreRequestSchema, updateStoreRequestSchema } from '@app/utils';
import { businessOf, type Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import type { StoresService } from './stores.service';

/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { action: 'settings.manage', account: true } as const;

export function storeRoutes(stores: StoresService): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId/stores',
      policy: { business: {} },
      handler: async (_request, response, context) => {
        response.status(200).json(await stores.list(businessOf(context)));
      },
    },
    {
      method: 'post',
      path: '/businesses/:businessId/stores',
      policy: { business: CHANGE },
      handler: async (request, response, context) => {
        const body = parseBody(createStoreRequestSchema, request.body);
        response
          .status(201)
          .json(
            await stores.create(businessOf(context), body, context.requestId),
          );
      },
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
      handler: async (request, response, context) => {
        const body = parseBody(updateStoreRequestSchema, request.body);
        response
          .status(200)
          .json(
            await stores.update(businessOf(context), body, context.requestId),
          );
      },
    },
  ];
}
