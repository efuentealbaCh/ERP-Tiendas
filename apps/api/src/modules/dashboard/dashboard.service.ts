/**
 * El inicio de un local. Solo en rutas con `:storeId` y `store: true`: la
 * política ya comprobó que la persona llegue al local.
 */
import type { DashboardDto, TradeDays, TradeDto } from '@app/types';
import { can } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { BusinessModuleRepository } from '../businesses/business-module.repository';
import { DashboardRepository } from './dashboard.repository';

/** Con 91 días, uno por barra no se distingue: van por semana. */
const bucketSize = (days: TradeDays) => (days === 91 ? 7 : 1);

export class DashboardService extends Context.Service<DashboardService>()(
  '@app/api/DashboardService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const dashboard = new DashboardRepository();
      const moduleStates = new BusinessModuleRepository();

      const today = Effect.fn('DashboardService.today')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<DashboardDto, ServiceError> {
        const { businessId, roles } = actor;
        const storeId = actor.storeId!;
        const at = { businessId, storeId, now: new Date() };
        return yield* db.runEffect(businessId, (tx) =>
          dbEffect(async (): Promise<DashboardDto> => {
            const modules = await moduleStates.states(tx, businessId);
            const sales =
              modules.pos && can(roles, 'pos.sell')
                ? await dashboard.salesTotals(tx, at, 1)
                : null;
            return {
              salesToday: sales && { count: sales.count, total: sales.total },
              lowStock:
                modules.inventory && can(roles, 'inventory.view')
                  ? await dashboard.lowStock(tx, businessId, storeId)
                  : null,
              // Un profesional solo ve su propia agenda, y las citas todavía no
              // tienen recurso: la cifra del local no le corresponde.
              appointmentsToday:
                modules.agenda && can(roles, 'agenda.manage')
                  ? await dashboard.appointmentsToday(tx, at)
                  : null,
              creditOwed: can(roles, 'customers.view')
                ? await dashboard.creditOwed(tx, businessId)
                : null,
            };
          }),
        );
      });

      const trade = Effect.fn('DashboardService.trade')(function* (
        actor: BusinessContext,
        days: TradeDays,
      ): Effect.fn.Return<TradeDto, ServiceError> {
        const { businessId } = actor;
        const at = { businessId, storeId: actor.storeId!, now: new Date() };
        return yield* db.runEffect(businessId, (tx) =>
          dbEffect(async (): Promise<TradeDto> => {
            const { pos, inventory } = await moduleStates.states(
              tx,
              businessId,
            );
            const purchases = inventory
              ? await dashboard.purchaseTotals(tx, at, days)
              : null;
            const buckets = await dashboard.buckets(
              tx,
              at,
              days,
              bucketSize(days),
            );
            return {
              sales: pos ? await dashboard.salesTotals(tx, at, days) : null,
              purchases: purchases && {
                total: purchases.total,
                previousTotal: purchases.previousTotal,
              },
              // Lo de un módulo apagado no viaja, tampoco por tramo.
              buckets: buckets.map((bucket) => ({
                ...bucket,
                sales: pos ? bucket.sales : 0,
                purchases: inventory ? bucket.purchases : 0,
              })),
              topItems: pos ? await dashboard.topItems(tx, at, days) : [],
            };
          }),
        );
      });

      return { today, trade };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
