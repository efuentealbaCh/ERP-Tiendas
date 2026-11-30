/** Rutas de los locales de un negocio (diseño de la fase 1, sección 9.3). */
import { businessOf, type Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import { CreateStoreDto, UpdateStoreDto } from './dto';
import type { StoresService } from './stores.service';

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
      policy: { business: { action: 'settings.manage' } },
      handler: async (request, response, context) => {
        const body = parseBody(CreateStoreDto, request.body);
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
          action: 'settings.manage',
          store: true,
          // Es la ruta que edita el local: también lo reactiva.
          allowInactiveStore: true,
        },
      },
      handler: async (request, response, context) => {
        const body = parseBody(UpdateStoreDto, request.body);
        response
          .status(200)
          .json(
            await stores.update(businessOf(context), body, context.requestId),
          );
      },
    },
  ];
}
