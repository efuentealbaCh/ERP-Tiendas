/**
 * Precio propio de un ítem en un local (diseño de la fase 2, sección 9.5). Solo
 * en rutas con `:storeId` y `store: true`: la política ya comprobó que la
 * persona llegue al local (con un cajero activo, el del equipo) y que esté
 * activo. Gana el último; ambos cambios quedan en la auditoría y en el historial.
 */
import type { StorePriceDto } from '@app/types';
import { Context, Effect, Layer } from 'effect';
import type { BusinessContext } from '../../http/routes';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { AuditService, memberActor } from '../audit/audit.service';
import { BusinessAccessService } from '../businesses/business-access.service';
import { isUuid, itemNotFound } from './errors';
import { ItemRepository } from './item.repository';
import { PriceHistoryRepository } from './price-history.repository';
import { StorePriceRepository } from './store-price.repository';

export class StorePricesService extends Context.Service<StorePricesService>()(
  '@app/api/StorePricesService',
  {
    make: Effect.gen(function* () {
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const items = new ItemRepository();
      const storePrices = new StorePriceRepository();
      const prices = new PriceHistoryRepository();

      /** El mismo precio no registra nada. Falla con 404 `ITEM_NOT_FOUND`. */
      const set = Effect.fn('StorePricesService.set')(function* (
        actor: BusinessContext,
        itemId: string,
        price: number,
        requestId: string,
      ): Effect.fn.Return<StorePriceDto, ServiceError> {
        if (!isUuid(itemId)) return yield* itemNotFound();
        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId } = current;
            const storeId = current.storeId!;
            const item = yield* dbEffect(() =>
              items.find(tx, businessId, itemId),
            );
            if (!item) return yield* itemNotFound();
            const saved: StorePriceDto = {
              storeId,
              itemId,
              price,
              currency: 'CLP',
            };
            const before = yield* dbEffect(() =>
              storePrices.find(tx, businessId, storeId, itemId),
            );
            if (before === price) return saved;

            yield* dbEffect(() =>
              storePrices.upsert(tx, businessId, storeId, itemId, price),
            );
            const actorOf = memberActor(current);
            yield* dbEffect(() =>
              prices.insert(tx, businessId, itemId, actorOf, {
                kind: 'store_set',
                storeId,
                price,
              }),
            );
            yield* audit.record(tx, {
              businessId,
              storeId,
              actor: actorOf,
              action: 'store_price.set',
              entity: 'store_price',
              entityId: itemId,
              before: before === null ? null : { itemId, price: before },
              after: { itemId, price },
              requestId,
            });
            return saved;
          }),
        );
      });

      /** Vuelve a regir el del catálogo. Sin precio propio no registra nada. Falla con 404 `ITEM_NOT_FOUND`. */
      const remove = Effect.fn('StorePricesService.remove')(function* (
        actor: BusinessContext,
        itemId: string,
        requestId: string,
      ): Effect.fn.Return<void, ServiceError> {
        if (!isUuid(itemId)) return yield* itemNotFound();
        yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId } = current;
            const storeId = current.storeId!;
            const item = yield* dbEffect(() =>
              items.find(tx, businessId, itemId),
            );
            if (!item) return yield* itemNotFound();
            const before = yield* dbEffect(() =>
              storePrices.remove(tx, businessId, storeId, itemId),
            );
            if (before === null) return;

            const actorOf = memberActor(current);
            yield* dbEffect(() =>
              prices.insert(tx, businessId, itemId, actorOf, {
                kind: 'store_removed',
                storeId,
              }),
            );
            yield* audit.record(tx, {
              businessId,
              storeId,
              actor: actorOf,
              action: 'store_price.removed',
              entity: 'store_price',
              entityId: itemId,
              before: { itemId, price: before },
              requestId,
            });
          }),
        );
      });

      return { set, remove };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
