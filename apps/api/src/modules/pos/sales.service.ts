/**
 * Las ventas de un día del local. Solo en rutas con `store: true` y el módulo de
 * caja: la política ya comprobó el acceso.
 */
import {
  PAGE_LIMIT_DEFAULT,
  type SalesPageDto,
  type SalesQuery,
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import { cursorPosition } from '../../http/cursor';
import {
  decodeInstantCursor,
  encodeInstantCursor,
} from '../../http/instant-cursor';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { SalesRepository } from './sales.repository';

export class SalesService extends Context.Service<SalesService>()(
  '@app/api/SalesService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const sales = new SalesRepository();

      /**
       * Falla con 400 `FUTURE_DATE` si el día aún no llega y `VALIDATION_FAILED`
       * si el cursor no es válido.
       */
      const day = Effect.fn('SalesService.day')(function* (
        actor: BusinessContext,
        query: SalesQuery,
      ): Effect.fn.Return<SalesPageDto, ServiceError> {
        const { businessId } = actor;
        const storeId = actor.storeId!;
        const { cursor, limit = PAGE_LIMIT_DEFAULT } = query;
        const after = yield* cursorPosition(cursor, decodeInstantCursor);
        return yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            const today = yield* dbEffect(() =>
              sales.today(tx, businessId, storeId),
            );
            const date = query.date ?? today;
            if (date > today) {
              return yield* apiError(
                400,
                'FUTURE_DATE',
                'Elige hoy o un día anterior.',
              );
            }
            const totals = yield* dbEffect(() =>
              sales.totals(tx, businessId, storeId, date),
            );
            const rows = yield* dbEffect(() =>
              sales.list(tx, businessId, storeId, date, after, limit + 1),
            );
            const page = rows.slice(0, limit);
            const last = page.at(-1)?.position;
            return {
              date,
              ...totals,
              items: page.map(({ sale }) => sale),
              nextCursor:
                rows.length > limit && last ? encodeInstantCursor(last) : null,
            };
          }),
        );
      });

      return { day };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
