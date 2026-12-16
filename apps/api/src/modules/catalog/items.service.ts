/**
 * Productos y servicios del catálogo (diseño de la fase 2, secciones 8, 9 y
 * 11). Las escrituras corren con el negocio bloqueado
 * (`BusinessAccessService.write`): dos cambios del mismo negocio van de a uno.
 */
import {
  PAGE_LIMIT_DEFAULT,
  type AuditAction,
  type CatalogItemDetailDto,
  type CatalogItemDto,
  type CatalogItemQuery,
  type CatalogItemRowDto,
  type CatalogLookupResponse,
  type CreateCatalogItemRequest,
  type ItemKind,
  type Page,
  type UpdateProductRequest,
  type UpdateServiceRequest,
} from '@app/types';
import { can, effectivePrice, nameKey, normalizeBarcode } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { cursorPosition } from '../../http/cursor';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import {
  AppConfigService,
  LoggerService,
  TenantDbService,
} from '../../infra/context';
import { dbEffect, onUniqueViolation } from '../../infra/database/errors';
import type { Tx } from '../../infra/database/tenant-db';
import type { ServiceError } from '../../infra/effect';
import { imageChanges } from '../../infra/storage/image-changes';
import { MediaStorage } from '../../infra/storage/media-storage';
import { mediaImage } from '../../infra/storage/media-urls';
import { AuditService, memberActor } from '../audit/audit.service';
import { BusinessAccessService } from '../businesses/business-access.service';
import { decodeCatalogCursor, encodeCatalogCursor } from './catalog-cursor';
import { CategoryRepository } from './category.repository';
import {
  categoryNotFound,
  isUuid,
  itemNotFound,
  requireCatalogManager,
} from './errors';
import { ItemRepository, type ItemData, type ItemRow } from './item.repository';
import { PriceHistoryRepository } from './price-history.repository';
import { StorePriceRepository } from './store-price.repository';

/** Lo que el `PATCH` puede cambiar, ya validado con el esquema del tipo guardado. */
export type ItemChanges = UpdateProductRequest | UpdateServiceRequest;

/** Campos de `ItemData` que la persona escribe (`nameKey` sale de `name`). */
const EDITABLE = [
  'categoryId',
  'name',
  'price',
  'taxRate',
  'sku',
  'unit',
  'minStock',
  'cost',
  'tracksExpiry',
  'durationMinutes',
  'bufferBeforeMinutes',
  'bufferAfterMinutes',
  'requiresDeposit',
] as const satisfies readonly (keyof ItemData)[];

const PRICE_FIELDS = ['price', 'taxRate', 'cost'] as const;

function nameTaken(kind: ItemKind) {
  return onUniqueViolation('catalog_items_name_key', () =>
    kind === 'product'
      ? apiError(
          409,
          'PRODUCT_NAME_TAKEN',
          'Ya existe un producto con ese nombre en la categoría.',
        )
      : apiError(
          409,
          'SERVICE_NAME_TAKEN',
          'Ya existe un servicio con ese nombre en la categoría.',
        ),
  );
}

/** Red bajo la lectura previa del `sku`: con el negocio bloqueado no debería ocurrir. */
const skuTakenRace = onUniqueViolation(
  'catalog_items_business_id_sku_key',
  () => apiError(409, 'SKU_TAKEN', 'Ese SKU ya lo usa otro ítem.'),
);

function skuTaken(itemId: string) {
  return apiError(409, 'SKU_TAKEN', 'Ese SKU ya lo usa otro ítem.', { itemId });
}

/** Los datos de un alta, con los valores por omisión de cada tipo. */
function createData(request: CreateCatalogItemRequest): ItemData {
  const common = {
    categoryId: request.categoryId ?? null,
    name: request.name,
    nameKey: nameKey(request.name),
    price: request.price,
    taxRate: request.taxRate ?? 19,
  };
  if (request.kind === 'product') {
    return {
      ...common,
      sku: request.sku ?? null,
      unit: request.unit ?? 'unit',
      minStock: request.minStock ?? 0,
      cost: request.cost ?? null,
      tracksExpiry: request.tracksExpiry ?? false,
      durationMinutes: null,
      bufferBeforeMinutes: null,
      bufferAfterMinutes: null,
      requiresDeposit: null,
    };
  }
  return {
    ...common,
    sku: null,
    unit: null,
    minStock: null,
    cost: null,
    tracksExpiry: null,
    durationMinutes: request.durationMinutes,
    bufferBeforeMinutes: request.bufferBeforeMinutes ?? 0,
    bufferAfterMinutes: request.bufferAfterMinutes ?? 0,
    requiresDeposit: request.requiresDeposit ?? false,
  };
}

/** Lo guardado con los cambios pedidos encima; `null` vacía un campo. */
function mergeChanges(row: ItemRow, changes: ItemChanges): ItemData {
  const values: Partial<Record<(typeof EDITABLE)[number], unknown>> = changes;
  const merged = Object.fromEntries(
    EDITABLE.map((field) => [
      field,
      values[field] === undefined ? row[field] : values[field],
    ]),
  ) as Omit<ItemData, 'nameKey'>;
  return { ...merged, nameKey: nameKey(merged.name) };
}

function sameCodes(a: readonly string[], b: readonly string[]): boolean {
  const sorted = [...b].sort();
  return a.length === b.length && a.every((code, i) => code === sorted[i]);
}

function updateAction(
  before: ItemRow,
  after: ItemData & { readonly active: boolean },
): AuditAction {
  if (before.active !== after.active) {
    return after.active
      ? 'catalog_item.reactivated'
      : 'catalog_item.deactivated';
  }
  return PRICE_FIELDS.some((field) => before[field] !== after[field])
    ? 'catalog_item.price_changed'
    : 'catalog_item.updated';
}

/** Cómo ve el catálogo quien pide: el origen de las fotos y si recibe `cost` (R9). */
interface ItemView {
  readonly mediaUrl: string;
  readonly seesCost: boolean;
}

/** Las columnas de cada tipo no son nulas: lo exige `catalog_items_kind_fields_check`. */
function toItemDto(row: ItemRow, view: ItemView): CatalogItemDto {
  const base = {
    id: row.id,
    name: row.name,
    categoryId: row.categoryId,
    taxRate: row.taxRate,
    currency: row.currency,
    active: row.active,
    photo: mediaImage(view.mediaUrl, row.photoKey),
    revision: row.revision,
  };
  if (row.kind === 'product') {
    return {
      ...base,
      kind: 'product',
      price: row.price!,
      sku: row.sku,
      unit: row.unit!,
      minStock: row.minStock!,
      tracksExpiry: row.tracksExpiry!,
      barcodes: row.barcodes,
      ...(view.seesCost ? { cost: row.cost } : {}),
    };
  }
  return {
    ...base,
    kind: 'service',
    price: row.price,
    durationMinutes: row.durationMinutes!,
    bufferBeforeMinutes: row.bufferBeforeMinutes!,
    bufferAfterMinutes: row.bufferAfterMinutes!,
    requiresDeposit: row.requiresDeposit!,
  };
}

function toRowDto(row: ItemRow, view: ItemView): CatalogItemRowDto {
  return {
    ...toItemDto(row, view),
    effectivePrice: effectivePrice(row.price, row.storePrice),
    priceSource: row.storePrice === null ? 'catalog' : 'store',
  };
}

/** Lo que guarda la auditoría: siempre con `cost` (solo el dueño la lee) y sin la clave de la foto. */
function auditSnapshot(row: ItemRow, mediaUrl: string) {
  return {
    ...toItemDto(row, { mediaUrl, seesCost: true }),
    hasPhoto: row.photoKey !== null,
  };
}

export class ItemsService extends Context.Service<ItemsService>()(
  '@app/api/ItemsService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const { mediaUrl } = yield* AppConfigService;
      const images = imageChanges(yield* MediaStorage, yield* LoggerService);
      const items = new ItemRepository();
      const categories = new CategoryRepository();
      const storePrices = new StorePriceRepository();
      const prices = new PriceHistoryRepository();

      const viewOf = (actor: BusinessContext): ItemView => ({
        mediaUrl,
        seesCost: can(actor.roles, 'catalog.cost.view'),
      });

      /** Una categoría nueva para un ítem: del negocio y activa (D13). */
      const usableCategory = (tx: Tx, businessId: string, categoryId: string) =>
        Effect.gen(function* () {
          const category = yield* dbEffect(() =>
            categories.find(tx, businessId, categoryId),
          );
          if (!category) return yield* categoryNotFound();
          if (!category.active) {
            return yield* apiError(
              409,
              'CATEGORY_INACTIVE',
              'Esa categoría está desactivada. Reactívala o elige otra.',
            );
          }
        });

      const freeSku = (
        tx: Tx,
        businessId: string,
        sku: string,
        itemId: string | null,
      ) =>
        Effect.gen(function* () {
          const owner = yield* dbEffect(() =>
            items.skuOwner(tx, businessId, sku, itemId),
          );
          if (owner) return yield* skuTaken(owner);
        });

      /** Falla con 409 `BARCODE_TAKEN`: quien llama deshace toda la transacción. */
      const saveBarcodes = (
        tx: Tx,
        businessId: string,
        itemId: string,
        current: readonly string[],
        codes: readonly string[],
      ) =>
        Effect.gen(function* () {
          const taken = yield* dbEffect(() =>
            items.replaceBarcodes(tx, businessId, itemId, current, codes),
          );
          if (taken) {
            return yield* apiError(
              409,
              'BARCODE_TAKEN',
              'Ese código de barras ya lo usa otro producto.',
              taken,
            );
          }
        });

      const findOrFail = (
        tx: Tx,
        businessId: string,
        itemId: string,
        storeId: string | null = null,
      ) =>
        Effect.gen(function* () {
          const row = yield* dbEffect(() =>
            items.find(tx, businessId, itemId, storeId),
          );
          return row ?? (yield* itemNotFound());
        });

      /**
       * Una página en el orden de D10. Con `storeId`, el precio que rige en ese
       * local. Falla con 400 `VALIDATION_FAILED` si el cursor no es válido.
       */
      const list = Effect.fn('ItemsService.list')(function* (
        actor: BusinessContext,
        query: CatalogItemQuery,
        storeId: string | null,
      ): Effect.fn.Return<Page<CatalogItemRowDto>, ServiceError> {
        const { cursor, limit = PAGE_LIMIT_DEFAULT } = query;
        const after = yield* cursorPosition(cursor, decodeCatalogCursor);
        const barcode =
          query.barcode === undefined
            ? undefined
            : normalizeBarcode(query.barcode);
        // Un código inválido o una categoría ajena no son error: no hay ítems.
        if (barcode === null) return { items: [], nextCursor: null };
        const q = query.q ? query.q : undefined;
        const rows = yield* db.runEffect(actor.businessId, (tx) =>
          dbEffect(() =>
            items.list(tx, actor.businessId, {
              storeId,
              q:
                q === undefined
                  ? undefined
                  : {
                      code: normalizeBarcode(q),
                      sku: q.toUpperCase(),
                      nameKey: nameKey(q),
                    },
              barcode,
              kind: query.kind,
              categoryId: query.categoryId,
              active: query.active === 'all' ? null : query.active !== 'false',
              after,
              limit: limit + 1,
            }),
          ),
        );
        const view = viewOf(actor);
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: page.map((row) => toRowDto(row, view)),
          nextCursor:
            rows.length > limit && last
              ? encodeCatalogCursor({ sortKey: last.sortKey, id: last.id })
              : null,
        };
      });

      /** Con los precios propios de los locales a los que llega. Falla con 404 `ITEM_NOT_FOUND`. */
      const get = Effect.fn('ItemsService.get')(function* (
        actor: BusinessContext,
        itemId: string,
      ): Effect.fn.Return<CatalogItemDetailDto, ServiceError> {
        if (!isUuid(itemId)) return yield* itemNotFound();
        const { businessId, storeIds } = actor;
        return yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            const row = yield* findOrFail(tx, businessId, itemId);
            const own = yield* dbEffect(() =>
              storePrices.listForItem(
                tx,
                businessId,
                itemId,
                storeIds.length === 0 ? 'all' : storeIds,
              ),
            );
            return { ...toItemDto(row, viewOf(actor)), storePrices: own };
          }),
        );
      });

      /** El tipo guardado, para elegir el esquema del `PATCH`. Falla con 404 `ITEM_NOT_FOUND`. */
      const kindOf = Effect.fn('ItemsService.kindOf')(function* (
        actor: BusinessContext,
        itemId: string,
      ): Effect.fn.Return<ItemKind, ServiceError> {
        if (!isUuid(itemId)) return yield* itemNotFound();
        const row = yield* db.runEffect(actor.businessId, (tx) =>
          findOrFail(tx, actor.businessId, itemId),
        );
        return row.kind;
      });

      /**
       * Alta atómica, con sus códigos. Falla con 403 `FORBIDDEN_ROLE`, 404
       * `CATEGORY_NOT_FOUND`, 409 `CATEGORY_INACTIVE`, `*_NAME_TAKEN`,
       * `SKU_TAKEN` o `BARCODE_TAKEN`.
       */
      const create = Effect.fn('ItemsService.create')(function* (
        actor: BusinessContext,
        request: CreateCatalogItemRequest,
        requestId: string,
      ): Effect.fn.Return<CatalogItemDto, ServiceError> {
        const data = createData(request);
        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            yield* requireCatalogManager(current);
            const { businessId } = current;
            if (data.categoryId !== null) {
              yield* usableCategory(tx, businessId, data.categoryId);
            }
            if (data.sku !== null) {
              yield* freeSku(tx, businessId, data.sku, null);
            }
            const itemId = yield* dbEffect(() =>
              items.insert(tx, businessId, request.kind, data),
            ).pipe(nameTaken(request.kind), skuTakenRace);
            if (request.kind === 'product' && request.barcodes?.length) {
              yield* saveBarcodes(tx, businessId, itemId, [], request.barcodes);
            }
            const row = yield* findOrFail(tx, businessId, itemId);
            const actorOf = memberActor(current);
            yield* dbEffect(() =>
              prices.insert(tx, businessId, itemId, actorOf, {
                kind: 'catalog',
                price: row.price,
                taxRate: row.taxRate,
                cost: row.cost,
              }),
            );
            yield* audit.record(tx, {
              businessId,
              actor: actorOf,
              action: 'catalog_item.created',
              entity: 'catalog_item',
              entityId: itemId,
              after: auditSnapshot(row, mediaUrl),
              requestId,
            });
            return toItemDto(row, viewOf(current));
          }),
        );
      });

      /**
       * Sin cambios devuelve lo guardado, sin subir la revisión ni auditar.
       * Falla con 403 `FORBIDDEN_ROLE`, 404 `ITEM_NOT_FOUND` o
       * `CATEGORY_NOT_FOUND`, 409 `ITEM_CHANGED`, `CATEGORY_INACTIVE`,
       * `*_NAME_TAKEN`, `SKU_TAKEN` o `BARCODE_TAKEN`.
       */
      const update = Effect.fn('ItemsService.update')(function* (
        actor: BusinessContext,
        itemId: string,
        changes: ItemChanges,
        requestId: string,
      ): Effect.fn.Return<CatalogItemDto, ServiceError> {
        if (!isUuid(itemId)) return yield* itemNotFound();
        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            yield* requireCatalogManager(current);
            const { businessId } = current;
            const row = yield* findOrFail(tx, businessId, itemId);
            const changed = apiError(
              409,
              'ITEM_CHANGED',
              'Otra persona cambió este ítem. Vuelve a cargarlo.',
              { currentRevision: row.revision },
            );
            if (row.revision !== changes.revision) return yield* changed;

            const next = {
              ...mergeChanges(row, changes),
              active: changes.active ?? row.active,
            };
            const codes = 'barcodes' in changes ? changes.barcodes : undefined;
            const codesChanged =
              codes !== undefined && !sameCodes(row.barcodes, codes);
            const fieldsChanged =
              next.active !== row.active ||
              EDITABLE.some((field) => next[field] !== row[field]);
            const view = viewOf(current);
            if (!fieldsChanged && !codesChanged) return toItemDto(row, view);

            if (
              next.categoryId !== null &&
              next.categoryId !== row.categoryId
            ) {
              yield* usableCategory(tx, businessId, next.categoryId);
            }
            if (next.sku !== null && next.sku !== row.sku) {
              yield* freeSku(tx, businessId, next.sku, itemId);
            }
            const saved = yield* dbEffect(() =>
              items.update(tx, businessId, itemId, {
                ...next,
                revision: row.revision,
              }),
            ).pipe(nameTaken(row.kind), skuTakenRace);
            if (!saved) return yield* changed;
            if (codes !== undefined && codesChanged) {
              yield* saveBarcodes(tx, businessId, itemId, row.barcodes, codes);
            }
            const updated = yield* findOrFail(tx, businessId, itemId);
            const actorOf = memberActor(current);
            if (PRICE_FIELDS.some((field) => next[field] !== row[field])) {
              yield* dbEffect(() =>
                prices.insert(tx, businessId, itemId, actorOf, {
                  kind: 'catalog',
                  price: updated.price,
                  taxRate: updated.taxRate,
                  cost: updated.cost,
                }),
              );
            }
            yield* audit.record(tx, {
              businessId,
              actor: actorOf,
              action: updateAction(row, next),
              entity: 'catalog_item',
              entityId: itemId,
              before: auditSnapshot(row, mediaUrl),
              after: auditSnapshot(updated, mediaUrl),
              requestId,
            });
            return toItemDto(updated, view);
          }),
        );
      });

      /**
       * Búsqueda de la caja: por código de barras y, si no hay, por `sku`
       * exacto (códigos internos). Un producto inactivo también se devuelve: la
       * caja decide. Falla con 404 `ITEM_NOT_FOUND`.
       */
      const lookup = Effect.fn('ItemsService.lookup')(function* (
        actor: BusinessContext,
        code: string,
      ): Effect.fn.Return<CatalogLookupResponse, ServiceError> {
        const { businessId } = actor;
        const storeId = actor.storeId!;
        const row = yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            const barcode = normalizeBarcode(code);
            const found =
              barcode === null
                ? null
                : yield* dbEffect(() =>
                    items.findByBarcode(tx, businessId, barcode, storeId),
                  );
            if (found) return found;
            const sku = code.trim().toUpperCase();
            return sku === ''
              ? null
              : yield* dbEffect(() =>
                  items.findBySku(tx, businessId, sku, storeId),
                );
          }),
        );
        const item = row && toItemDto(row, viewOf(actor));
        if (!item || item.kind !== 'product') return yield* itemNotFound();
        return {
          item,
          price: row.storePrice ?? item.price,
          priceSource: row.storePrice === null ? 'catalog' : 'store',
        };
      });

      /**
       * Guarda la clave de la foto (o la quita) y la audita; devuelve la clave
       * anterior para que `imageChanges` la borre después del `COMMIT`.
       */
      const savePhoto = Effect.fnUntraced(function* (
        tx: Tx,
        current: BusinessContext,
        itemId: string,
        photoKey: string | null,
        requestId: string,
      ) {
        yield* requireCatalogManager(current);
        const { businessId } = current;
        const previous = yield* dbEffect(() =>
          items.setPhotoKey(tx, businessId, itemId, photoKey),
        );
        if (previous === undefined) return yield* itemNotFound();
        const hadPhoto = previous !== null;
        const hasPhoto = photoKey !== null;
        yield* audit.record(tx, {
          businessId,
          actor: memberActor(current),
          action: 'catalog_item.photo_changed',
          entity: 'catalog_item',
          entityId: itemId,
          // Al reemplazar no hay `before`: la comparación borraría `hasPhoto`.
          before: hadPhoto === hasPhoto ? null : { hasPhoto: hadPhoto },
          after: { hasPhoto },
          requestId,
        });
        const row = yield* findOrFail(tx, businessId, itemId);
        return { previous, value: toItemDto(row, viewOf(current)) };
      });

      /**
       * Paso 1 de 10.3, sin bloquear el negocio: un id falso o sin permiso no
       * gasta CPU en codificar. La escritura vuelve a comprobar ambos.
       */
      const photoTarget = (actor: BusinessContext, itemId: string) =>
        Effect.gen(function* () {
          if (!isUuid(itemId)) return yield* itemNotFound();
          yield* requireCatalogManager(actor);
          yield* db.runEffect(actor.businessId, (tx) =>
            findOrFail(tx, actor.businessId, itemId),
          );
        });

      /**
       * Reemplaza la foto y borra la anterior. Falla con 400 `INVALID_IMAGE`,
       * 403 `FORBIDDEN_ROLE`, 404 `ITEM_NOT_FOUND` o 503 `SERVICE_UNAVAILABLE`.
       */
      const setPhoto = Effect.fn('ItemsService.setPhoto')(function* (
        actor: BusinessContext,
        itemId: string,
        image: Buffer,
        requestId: string,
      ): Effect.fn.Return<CatalogItemDto, ServiceError> {
        yield* photoTarget(actor, itemId);
        return yield* images.replace({
          prefix: `businesses/${actor.businessId}/catalog`,
          image,
          commit: (key) =>
            access.write(actor, (tx, current) =>
              savePhoto(tx, current, itemId, key, requestId),
            ),
        });
      });

      /** Quita la foto; sin foto no cambia ni registra nada. */
      const removePhoto = Effect.fn('ItemsService.removePhoto')(function* (
        actor: BusinessContext,
        itemId: string,
        requestId: string,
      ): Effect.fn.Return<CatalogItemDto, ServiceError> {
        if (!isUuid(itemId)) return yield* itemNotFound();
        return yield* images.remove(
          access.write(actor, (tx, current) =>
            Effect.gen(function* () {
              yield* requireCatalogManager(current);
              const row = yield* findOrFail(tx, current.businessId, itemId);
              if (row.photoKey === null) {
                return {
                  previous: null,
                  value: toItemDto(row, viewOf(current)),
                };
              }
              return yield* savePhoto(tx, current, itemId, null, requestId);
            }),
          ),
        );
      });

      return {
        list,
        get,
        kindOf,
        create,
        update,
        lookup,
        setPhoto,
        removePhoto,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
