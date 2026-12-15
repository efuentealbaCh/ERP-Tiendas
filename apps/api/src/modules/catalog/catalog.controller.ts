/**
 * Rutas del catálogo (diseño de la fase 2, sección 8). Ninguna exige módulo ni
 * `account`: con un cajero activo deciden sus roles y el local del equipo (D4).
 */
import {
  catalogItemQuerySchema,
  catalogLookupQuerySchema,
  createCatalogItemRequestSchema,
  createCategoryRequestSchema,
  setStorePriceRequestSchema,
  updateCategoryRequestSchema,
  updateProductRequestSchema,
  updateServiceRequestSchema,
} from '@app/utils';
import { Effect } from 'effect';
import { businessOf, imageOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { CategoriesService } from './categories.service';
import type { ItemsService } from './items.service';
import type { StorePricesService } from './store-prices.service';

const BUSINESS = '/businesses/:businessId/catalog';
const STORE = '/businesses/:businessId/stores/:storeId/catalog';

const VIEW = { business: { action: 'catalog.view' } } as const;
const MANAGE = { business: { action: 'catalog.manage' } } as const;
const STORE_VIEW = {
  business: { action: 'catalog.view', store: true },
} as const;
const STORE_PRICE = {
  business: { action: 'catalog.store_price.manage', store: true },
} as const;

export function catalogRoutes(services: {
  readonly categories: CategoriesService['Service'];
  readonly items: ItemsService['Service'];
  readonly storePrices: StorePricesService['Service'];
}): Route[] {
  const { categories, items, storePrices } = services;
  return [
    {
      method: 'get',
      path: `${BUSINESS}/categories`,
      policy: VIEW,
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(yield* categories.list(businessOf(context)));
        }),
    },
    {
      method: 'post',
      path: `${BUSINESS}/categories`,
      policy: MANAGE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            createCategoryRequestSchema,
            request.body,
          );
          response
            .status(201)
            .json(
              yield* categories.create(
                businessOf(context),
                body,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'patch',
      path: `${BUSINESS}/categories/:categoryId`,
      policy: MANAGE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            updateCategoryRequestSchema,
            request.body,
          );
          response
            .status(200)
            .json(
              yield* categories.update(
                businessOf(context),
                String(request.params.categoryId),
                body,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'get',
      path: `${BUSINESS}/items`,
      policy: VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          // La cadena de consulta se valida como cualquier otra entrada.
          const query = yield* parseBodyEffect(catalogItemQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* items.list(businessOf(context), query, null));
        }),
    },
    {
      method: 'post',
      path: `${BUSINESS}/items`,
      policy: MANAGE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            createCatalogItemRequestSchema,
            request.body,
          );
          response
            .status(201)
            .json(
              yield* items.create(businessOf(context), body, context.requestId),
            );
        }),
    },
    {
      method: 'get',
      path: `${BUSINESS}/items/:itemId`,
      policy: VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* items.get(
                businessOf(context),
                String(request.params.itemId),
              ),
            );
        }),
    },
    {
      method: 'patch',
      path: `${BUSINESS}/items/:itemId`,
      policy: MANAGE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const actor = businessOf(context);
          const itemId = String(request.params.itemId);
          // El tipo no cambia nunca: el esquema sale del ítem guardado.
          const kind = yield* items.kindOf(actor, itemId);
          const body =
            kind === 'product'
              ? yield* parseBodyEffect(updateProductRequestSchema, request.body)
              : yield* parseBodyEffect(
                  updateServiceRequestSchema,
                  request.body,
                );
          response
            .status(200)
            .json(yield* items.update(actor, itemId, body, context.requestId));
        }),
    },
    {
      method: 'put',
      path: `${BUSINESS}/items/:itemId/photo`,
      policy: { ...MANAGE, limit: 'photos', body: 'image' },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* items.setPhoto(
                businessOf(context),
                String(request.params.itemId),
                imageOf(context),
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'delete',
      path: `${BUSINESS}/items/:itemId/photo`,
      policy: MANAGE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* items.removePhoto(
                businessOf(context),
                String(request.params.itemId),
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'get',
      path: `${STORE}/items`,
      policy: STORE_VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const actor = businessOf(context);
          const query = yield* parseBodyEffect(catalogItemQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* items.list(actor, query, actor.storeId));
        }),
    },
    {
      method: 'put',
      path: `${STORE}/items/:itemId/price`,
      policy: STORE_PRICE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            setStorePriceRequestSchema,
            request.body,
          );
          response
            .status(200)
            .json(
              yield* storePrices.set(
                businessOf(context),
                String(request.params.itemId),
                body.price,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'delete',
      path: `${STORE}/items/:itemId/price`,
      policy: STORE_PRICE,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          yield* storePrices.remove(
            businessOf(context),
            String(request.params.itemId),
            context.requestId,
          );
          response.status(204).end();
        }),
    },
    {
      method: 'get',
      path: `${STORE}/lookup`,
      policy: STORE_VIEW,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const { code } = yield* parseBodyEffect(catalogLookupQuerySchema, {
            ...request.query,
          });
          response
            .status(200)
            .json(yield* items.lookup(businessOf(context), code));
        }),
    },
  ];
}
