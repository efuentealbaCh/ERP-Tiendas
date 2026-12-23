/**
 * Consulta del stock de un local. Solo en rutas con `store: true` y el módulo de
 * inventario: la política ya comprobó el acceso, y `inventory.view` alcanza
 * también para el costo.
 */
import {
  PAGE_LIMIT_DEFAULT,
  type Page,
  type StockQuery,
  type StockRowDto,
  type StockSummaryDto,
} from '@app/types';
import { nameKey, normalizeBarcode } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { cursorPosition } from '../../http/cursor';
import type { BusinessContext } from '../../http/routes';
import { AppConfigService, TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { mediaImage } from '../../infra/storage/media-urls';
import {
  decodeCatalogCursor,
  encodeCatalogCursor,
} from '../catalog/catalog-cursor';
import { StockRepository } from './stock.repository';

export class StockService extends Context.Service<StockService>()(
  '@app/api/StockService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const { mediaUrl } = yield* AppConfigService;
      const stock = new StockRepository();

      /** Falla con 400 `VALIDATION_FAILED` si el cursor no es válido. */
      const list = Effect.fn('StockService.list')(function* (
        actor: BusinessContext,
        query: StockQuery,
      ): Effect.fn.Return<Page<StockRowDto>, ServiceError> {
        const { businessId } = actor;
        const { cursor, limit = PAGE_LIMIT_DEFAULT, q } = query;
        const after = yield* cursorPosition(cursor, decodeCatalogCursor);
        const rows = yield* db.runEffect(businessId, (tx) =>
          dbEffect(() =>
            stock.list(tx, businessId, actor.storeId!, {
              q: q
                ? {
                    code: normalizeBarcode(q),
                    sku: q.toUpperCase(),
                    nameKey: nameKey(q),
                  }
                : null,
              categoryId: query.categoryId ?? null,
              status: query.status ?? null,
              after,
              limit: limit + 1,
            }),
          ),
        );
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: page.map(({ id, sortKey: _, photoKey, ...row }) => ({
            itemId: id,
            ...row,
            photo: mediaImage(mediaUrl, photoKey),
          })),
          nextCursor:
            rows.length > limit && last ? encodeCatalogCursor(last) : null,
        };
      });

      const summary = Effect.fn('StockService.summary')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<StockSummaryDto, ServiceError> {
        const { businessId } = actor;
        return yield* db.runEffect(businessId, (tx) =>
          dbEffect(() => stock.summary(tx, businessId, actor.storeId!)),
        );
      });

      return { list, summary };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
