/**
 * Locales de un negocio (diseño de la fase 1, secciones 7.6 y 9.3, y D8). Las
 * escrituras corren con el negocio bloqueado (`BusinessAccessService.write`):
 * así dos cambios simultáneos no pueden dejarlo sin un local activo.
 */
import {
  DEFAULT_TIMEZONE,
  type AuditAction,
  type CreateStoreRequest,
  type StoreDto,
  type UpdateStoreRequest,
} from '@app/types';
import { can, nameKey } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect, onUniqueViolation } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { AuditService, memberActor } from '../audit/audit.service';
import { BusinessAccessService } from '../businesses/business-access.service';
import { storeNotFound } from '../businesses/errors';
import { StoreRepository } from './store.repository';
import { parseTimezone } from './timezone';

function validTimezone(value: string) {
  const timezone = parseTimezone(value);
  if (!timezone) {
    return Effect.fail(
      apiError(400, 'INVALID_TIMEZONE', 'La zona horaria no es válida.'),
    );
  }
  return Effect.succeed(timezone);
}

/** Una escritura de local, con el nombre repetido traducido. */
const savingName = onUniqueViolation('stores_business_id_name_key_key', () =>
  apiError(409, 'STORE_NAME_TAKEN', 'Ya existe un local con ese nombre.'),
);

function updateAction(before: StoreDto, after: StoreDto): AuditAction {
  if (before.active === after.active) return 'store.updated';
  return after.active ? 'store.reactivated' : 'store.deactivated';
}

export class StoresService extends Context.Service<StoresService>()(
  '@app/api/StoresService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const stores = new StoreRepository();

      /** Los locales a los que llega la persona; los inactivos, solo el dueño. */
      const list = Effect.fn('StoresService.list')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<StoreDto[], ServiceError> {
        const all = yield* db.runEffect(actor.businessId, (tx) =>
          dbEffect(() => stores.list(tx, actor.businessId)),
        );
        const seesInactive = can(actor.roles, 'settings.manage');
        return all.filter(
          (store) =>
            (store.active || seesInactive) &&
            (actor.storeIds.length === 0 || actor.storeIds.includes(store.id)),
        );
      });

      /** Falla con 400 `INVALID_TIMEZONE` o 409 `STORE_NAME_TAKEN`. */
      const create = Effect.fn('StoresService.create')(function* (
        actor: BusinessContext,
        request: CreateStoreRequest,
        requestId: string,
      ): Effect.fn.Return<StoreDto, ServiceError> {
        const data = {
          name: request.name,
          nameKey: nameKey(request.name),
          address: request.address || null,
          timezone: yield* validTimezone(request.timezone ?? DEFAULT_TIMEZONE),
        };

        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const store = yield* dbEffect(() =>
              stores.insert(tx, current.businessId, data),
            ).pipe(savingName);
            yield* audit.record(tx, {
              businessId: current.businessId,
              storeId: store.id,
              actor: memberActor(current),
              action: 'store.created',
              entity: 'store',
              entityId: store.id,
              after: { ...store },
              requestId,
            });
            return store;
          }),
        );
      });

      /**
       * Falla con 400 `INVALID_TIMEZONE`, 409 `STORE_CHANGED`,
       * `STORE_NAME_TAKEN` o `LAST_STORE`.
       */
      const update = Effect.fn('StoresService.update')(function* (
        actor: BusinessContext,
        changes: UpdateStoreRequest,
        requestId: string,
      ): Effect.fn.Return<StoreDto, ServiceError> {
        const timezone =
          changes.timezone === undefined
            ? undefined
            : yield* validTimezone(changes.timezone);

        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            const { businessId } = current;
            const storeId = current.storeId!;
            const store = yield* dbEffect(() =>
              stores.find(tx, businessId, storeId),
            );
            if (!store) return yield* storeNotFound();
            const changed = apiError(
              409,
              'STORE_CHANGED',
              'Otra persona cambió este local. Vuelve a cargarlo.',
              { currentRevision: store.revision },
            );
            if (store.revision !== changes.revision) return yield* changed;

            const next = {
              name: changes.name ?? store.name,
              address:
                changes.address === undefined
                  ? store.address
                  : changes.address || null,
              timezone: timezone ?? store.timezone,
              active: changes.active ?? store.active,
            };
            const fields = Object.keys(next) as (keyof typeof next)[];
            if (fields.every((field) => next[field] === store[field])) {
              return store;
            }

            if (
              store.active &&
              !next.active &&
              (yield* dbEffect(() => stores.countActive(tx, businessId))) <= 1
            ) {
              return yield* apiError(
                409,
                'LAST_STORE',
                'No puedes desactivar el único local activo.',
              );
            }
            const updated = yield* dbEffect(() =>
              stores.update(tx, businessId, storeId, {
                ...next,
                nameKey: nameKey(next.name),
                revision: store.revision,
              }),
            ).pipe(savingName);
            if (!updated) return yield* changed;
            yield* audit.record(tx, {
              businessId,
              storeId,
              actor: memberActor(current),
              action: updateAction(store, updated),
              entity: 'store',
              entityId: storeId,
              before: { ...store },
              after: { ...updated },
              requestId,
            });
            return updated;
          }),
        );
      });

      return { list, create, update };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
