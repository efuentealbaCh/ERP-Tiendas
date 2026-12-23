/**
 * Lectura del registro (diseño de la fase 1, sección 10). El dueño ve todo el
 * negocio, también lo que hizo la plataforma; el resto con permiso, solo las
 * entradas de sus locales. Con un cajero activo, solo las del local del
 * dispositivo.
 */
import {
  PAGE_LIMIT_DEFAULT,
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
import { AuditRepository, type AuditVisibility } from './audit.repository';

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
        const rows = yield* db.runEffect(actor.businessId, (tx) =>
          dbEffect(() =>
            repository.list(tx, actor.businessId, {
              ...filters,
              visible: visibleTo(actor),
              after,
              // Una de más dice si hay otra página.
              limit: limit + 1,
            }),
          ),
        );

        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: page.map(({ entry }) => entry),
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
