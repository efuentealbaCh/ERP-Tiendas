/**
 * Lectura del registro (diseño de la fase 1, sección 10). El dueño ve todo el
 * negocio, también lo que hizo la plataforma; el resto con permiso, solo las
 * entradas de sus locales. Con un cajero activo, solo las del local del
 * dispositivo.
 */
import {
  PAGE_LIMIT_DEFAULT,
  type AuditEntity,
  type AuditEntryDto,
  type AuditQuery,
  type Page,
} from '@app/types';
import { Context, Effect, Layer } from 'effect';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { cursorPosition } from '../../http/cursor';
import {
  decodeInstantCursor,
  encodeInstantCursor,
} from '../../http/instant-cursor';
import type { Tx } from '../../infra/database/tenant-db';
import { CategoryRepository } from '../catalog/category.repository';
import { ItemRepository } from '../catalog/item.repository';
import { MembershipRepository } from '../members/membership.repository';
import { StoreRepository } from '../stores/store.repository';
import {
  AuditRepository,
  type AuditVisibility,
  type ListedEntry,
} from './audit.repository';

function visibleTo(actor: BusinessContext): AuditVisibility {
  if (actor.roles.includes('owner') && !actor.acting) return 'business';
  return actor.storeIds.length > 0 ? actor.storeIds : 'any_store';
}

export class AuditLogService extends Context.Service<AuditLogService>()(
  '@app/api/AuditLogService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const repository = new AuditRepository();
      const items = new ItemRepository();
      const categories = new CategoryRepository();
      const stores = new StoreRepository();
      const members = new MembershipRepository();

      /**
       * Los nombres de lo que cambió, por id. El registro guarda solo los campos
       * que cambiaron: sin esto, un precio nuevo no dice de qué producto es.
       */
      const subjects = async (
        tx: Tx,
        businessId: string,
        entries: readonly ListedEntry[],
      ): Promise<ReadonlyMap<string, string>> => {
        const names = new Map<string, string>();
        const idsOf = (...entities: readonly AuditEntity[]) =>
          entries.flatMap(({ entity, entityId }) =>
            entityId !== null && entities.includes(entity) ? [entityId] : [],
          );
        const itemIds = idsOf('catalog_item', 'store_price');
        if (itemIds.length > 0) {
          for (const item of await items.names(tx, businessId, itemIds)) {
            names.set(item.id, item.name);
          }
        }
        if (idsOf('category').length > 0) {
          for (const category of await categories.list(tx, businessId)) {
            names.set(category.id, category.name);
          }
        }
        if (idsOf('store').length > 0) {
          for (const store of await stores.list(tx, businessId)) {
            names.set(store.id, store.name);
          }
        }
        if (idsOf('membership', 'member_pin').length > 0) {
          for (const member of await members.listRecords(tx, businessId)) {
            names.set(member.membershipId, member.name);
          }
        }
        return names;
      };

      /**
       * Una página, de la entrada más nueva a la más antigua. Falla con 400
       * `VALIDATION_FAILED` si el cursor no es válido.
       */
      const list = Effect.fn('AuditLogService.list')(function* (
        actor: BusinessContext,
        query: AuditQuery,
      ): Effect.fn.Return<Page<AuditEntryDto>, ServiceError> {
        const { cursor, limit = PAGE_LIMIT_DEFAULT, ...filters } = query;
        const after = yield* cursorPosition(cursor, decodeInstantCursor);
        const { rows, page, names } = yield* db.runEffect(
          actor.businessId,
          (tx) =>
            dbEffect(async () => {
              const rows = await repository.list(tx, actor.businessId, {
                ...filters,
                visible: visibleTo(actor),
                after,
                // Una de más dice si hay otra página.
                limit: limit + 1,
              });
              const page = rows.slice(0, limit);
              const names = await subjects(
                tx,
                actor.businessId,
                page.map(({ entry }) => entry),
              );
              return { rows, page, names };
            }),
        );

        const last = page.at(-1);
        return {
          items: page.map(({ entry }) => ({
            ...entry,
            subject: (entry.entityId && names.get(entry.entityId)) ?? null,
          })),
          nextCursor:
            rows.length > limit && last
              ? encodeInstantCursor(last.position)
              : null,
        };
      });

      return { list };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
