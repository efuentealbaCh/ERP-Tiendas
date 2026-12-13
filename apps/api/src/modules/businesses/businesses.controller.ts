/** Rutas del negocio y sus módulos (diseño de la fase 1, sección 9.3). */
import { MODULE_KEYS, type ModuleKey } from '@app/types';
import {
  setModuleRequestSchema,
  updateBusinessRequestSchema,
} from '@app/utils';
import { apiError } from '../../http/api-error';
import { businessOf, type Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import type { BusinessesService } from './businesses.service';

function moduleOrThrow(value: unknown): ModuleKey {
  const module = MODULE_KEYS.find((key) => key === value);
  if (!module) {
    throw apiError(404, 'NOT_FOUND', 'No encontramos lo que buscas.');
  }
  return module;
}

/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { action: 'settings.manage', account: true } as const;

export function businessRoutes(businesses: BusinessesService): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId',
      policy: { business: {} },
      handler: async (_request, response, context) => {
        response.status(200).json(await businesses.get(businessOf(context)));
      },
    },
    {
      method: 'patch',
      path: '/businesses/:businessId',
      policy: { business: CHANGE },
      handler: async (request, response, context) => {
        const body = parseBody(updateBusinessRequestSchema, request.body);
        response
          .status(200)
          .json(
            await businesses.update(
              businessOf(context),
              body,
              context.requestId,
            ),
          );
      },
    },
    {
      method: 'put',
      path: '/businesses/:businessId/modules/:module',
      policy: { business: CHANGE },
      handler: async (request, response, context) => {
        const module = moduleOrThrow(request.params.module);
        const { enabled } = parseBody(setModuleRequestSchema, request.body);
        response
          .status(200)
          .json(
            await businesses.setModule(
              businessOf(context),
              module,
              enabled,
              context.requestId,
            ),
          );
      },
    },
  ];
}
