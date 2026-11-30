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
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import { isUniqueViolation } from '../../infra/database/errors';
import type { TenantDb } from '../../infra/database/tenant-db';
import { memberActor, type AuditService } from '../audit/audit.service';
import type { BusinessAccessService } from '../businesses/business-access.service';
import { storeNotFound } from '../businesses/errors';
import type { StoreRepository } from './store.repository';
import { parseTimezone } from './timezone';

function timezoneOrThrow(value: string): string {
  const timezone = parseTimezone(value);
  if (!timezone) {
    throw apiError(400, 'INVALID_TIMEZONE', 'La zona horaria no es válida.');
  }
  return timezone;
}

/** Ejecuta una escritura de local traduciendo el nombre repetido. */
async function savingName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error, 'stores_business_id_name_key_key')) {
      throw apiError(
        409,
        'STORE_NAME_TAKEN',
        'Ya existe un local con ese nombre.',
      );
    }
    throw error;
  }
}

function updateAction(before: StoreDto, after: StoreDto): AuditAction {
  if (before.active === after.active) return 'store.updated';
  return after.active ? 'store.reactivated' : 'store.deactivated';
}

export interface StoresDependencies {
  readonly db: TenantDb;
  readonly access: Pick<BusinessAccessService, 'write'>;
  readonly stores: StoreRepository;
  readonly audit: Pick<AuditService, 'record'>;
}

export class StoresService {
  constructor(private readonly deps: StoresDependencies) {}

  /** Los locales a los que llega la persona; los inactivos, solo el dueño. */
  async list(actor: BusinessContext): Promise<StoreDto[]> {
    const { db, stores } = this.deps;
    const all = await db.run(actor.businessId, (tx) =>
      stores.list(tx, actor.businessId),
    );
    const seesInactive = can(actor.roles, 'settings.manage');
    return all.filter(
      (store) =>
        (store.active || seesInactive) &&
        (actor.storeIds.length === 0 || actor.storeIds.includes(store.id)),
    );
  }

  /** @throws {ApiError} 400 `INVALID_TIMEZONE` o 409 `STORE_NAME_TAKEN`. */
  async create(
    actor: BusinessContext,
    request: CreateStoreRequest,
    requestId: string,
  ): Promise<StoreDto> {
    const { access, stores, audit } = this.deps;
    const data = {
      name: request.name,
      nameKey: nameKey(request.name),
      address: request.address || null,
      timezone: timezoneOrThrow(request.timezone ?? DEFAULT_TIMEZONE),
    };

    return access.write(actor, async (tx, current) => {
      const store = await savingName(() =>
        stores.insert(tx, current.businessId, data),
      );
      await audit.record(tx, {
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
    });
  }

  /**
   * @throws {ApiError} 400 `INVALID_TIMEZONE`, 409 `STORE_CHANGED`,
   * `STORE_NAME_TAKEN` o `LAST_STORE`.
   */
  async update(
    actor: BusinessContext,
    changes: UpdateStoreRequest,
    requestId: string,
  ): Promise<StoreDto> {
    const { access, stores, audit } = this.deps;
    const timezone =
      changes.timezone === undefined
        ? undefined
        : timezoneOrThrow(changes.timezone);

    return access.write(actor, async (tx, current) => {
      const { businessId } = current;
      const storeId = current.storeId!;
      const store = await stores.find(tx, businessId, storeId);
      if (!store) throw storeNotFound();
      const changed = () =>
        apiError(
          409,
          'STORE_CHANGED',
          'Otra persona cambió este local. Vuelve a cargarlo.',
          { currentRevision: store.revision },
        );
      if (store.revision !== changes.revision) throw changed();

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
      if (fields.every((field) => next[field] === store[field])) return store;

      if (
        store.active &&
        !next.active &&
        (await stores.countActive(tx, businessId)) <= 1
      ) {
        throw apiError(
          409,
          'LAST_STORE',
          'No puedes desactivar el único local activo.',
        );
      }
      const updated = await savingName(() =>
        stores.update(tx, businessId, storeId, {
          ...next,
          nameKey: nameKey(next.name),
          revision: store.revision,
        }),
      );
      if (!updated) throw changed();
      await audit.record(tx, {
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
    });
  }
}
