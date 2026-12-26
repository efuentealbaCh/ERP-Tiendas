/**
 * La agenda de un local. Solo en rutas con `store: true` y el módulo de agenda:
 * la política ya comprobó el acceso.
 */
import type { AppointmentDto, AppointmentsQuery } from '@app/types';
import { Context, Effect, Layer } from 'effect';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { AppointmentsRepository } from './appointments.repository';

export class AgendaService extends Context.Service<AgendaService>()(
  '@app/api/AgendaService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const appointments = new AppointmentsRepository();

      const list = Effect.fn('AgendaService.list')(function* (
        actor: BusinessContext,
        query: AppointmentsQuery,
      ): Effect.fn.Return<AppointmentDto[], ServiceError> {
        const { businessId } = actor;
        return yield* db.runEffect(businessId, (tx) =>
          dbEffect(() =>
            appointments.list(tx, businessId, actor.storeId!, query),
          ),
        );
      });

      return { list };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
