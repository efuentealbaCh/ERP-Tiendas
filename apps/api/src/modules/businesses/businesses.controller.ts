/** Rutas del negocio y sus módulos (diseño de la fase 1, sección 9.3). */
import { MODULE_KEYS, type ModuleKey } from '@app/types';
import {
  setModuleRequestSchema,
  updateBusinessRequestSchema,
} from '@app/utils';
import { Effect } from 'effect';
import { apiError } from '../../http/api-error';
import { businessOf, imageOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { BusinessesService } from './businesses.service';

function moduleOf(value: unknown) {
  const module: ModuleKey | undefined = MODULE_KEYS.find(
    (key) => key === value,
  );
  return module
    ? Effect.succeed(module)
    : Effect.fail(apiError(404, 'NOT_FOUND', 'No encontramos lo que buscas.'));
}

/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { action: 'settings.manage', account: true } as const;

export function businessRoutes(
  businesses: BusinessesService['Service'],
): Route[] {
  return [
    {
      method: 'get',
      path: '/businesses/:businessId',
      policy: { business: {} },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response.status(200).json(yield* businesses.get(businessOf(context)));
        }),
    },
    {
      method: 'patch',
      path: '/businesses/:businessId',
      policy: { business: CHANGE },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            updateBusinessRequestSchema,
            request.body,
          );
          response
            .status(200)
            .json(
              yield* businesses.update(
                businessOf(context),
                body,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'put',
      path: '/businesses/:businessId/logo',
      policy: { business: CHANGE, limit: 'photos', body: 'image' },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* businesses.setLogo(
                businessOf(context),
                imageOf(context),
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'delete',
      path: '/businesses/:businessId/logo',
      policy: { business: CHANGE },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* businesses.removeLogo(
                businessOf(context),
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'put',
      path: '/businesses/:businessId/modules/:module',
      policy: { business: CHANGE },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const module = yield* moduleOf(request.params.module);
          const { enabled } = yield* parseBodyEffect(
            setModuleRequestSchema,
            request.body,
          );
          response
            .status(200)
            .json(
              yield* businesses.setModule(
                businessOf(context),
                module,
                enabled,
                context.requestId,
              ),
            );
        }),
    },
  ];
}
