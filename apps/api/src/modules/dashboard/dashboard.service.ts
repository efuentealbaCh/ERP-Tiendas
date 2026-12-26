/**
 * El inicio de un local. Solo en rutas con `:storeId` y `store: true`: la
 * política ya comprobó que la persona llegue al local.
 */
import type { DashboardDto, TradeDto, TradeQuery } from '@app/types';
import { can } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { BusinessModuleRepository } from '../businesses/business-module.repository';
import { DashboardRepository } from './dashboard.repository';

/** En días. Con 91, uno por barra no se distingue: van por semana. */
const bucketSize = ({ days, by = days === 91 ? 'week' : 'day' }: TradeQuery) =>
  by === 'week' ? 7 : 1;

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
            return {
              salesToday:
                modules.pos && can(roles, 'pos.sell')
                  ? await dashboard.salesToday(tx, at)
                  : null,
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
        query: TradeQuery,
      ): Effect.fn.Return<TradeDto, ServiceError> {
        const { businessId } = actor;
        const { days } = query;
        const at = { businessId, storeId: actor.storeId!, now: new Date() };
        return yield* db.runEffect(businessId, (tx) =>
          dbEffect(async (): Promise<TradeDto> => {
            const { pos, inventory } = await moduleStates.states(
              tx,
              businessId,
            );
            const buckets = await dashboard.buckets(
              tx,
              at,
              days,
              bucketSize(query),
            );
            return {
              sales: pos ? await dashboard.salesTotals(tx, at, days) : null,
              purchases: inventory
                ? await dashboard.purchaseTotals(tx, at, days)
                : null,
              // Lo de un módulo apagado no viaja, tampoco por tramo.
              buckets: buckets.map((bucket) => ({
                ...bucket,
                ...(!pos && { sales: 0, salesCount: 0, previousSales: 0 }),
                ...(!inventory && { purchases: 0, purchasesCount: 0 }),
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
