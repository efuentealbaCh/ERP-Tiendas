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
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import type { TenantDb } from '../../infra/database/tenant-db';
import { decodeAuditCursor, encodeAuditCursor } from './audit-cursor';
import type { AuditRepository, AuditVisibility } from './audit.repository';

function visibleTo(actor: BusinessContext): AuditVisibility {
  if (actor.roles.includes('owner') && !actor.acting) return 'business';
  return actor.storeIds.length > 0 ? actor.storeIds : 'any_store';
}

function positionOf(cursor: string | undefined) {
  if (cursor === undefined) return null;
  const position = decodeAuditCursor(cursor);
  if (!position) {
    throw apiError(400, 'VALIDATION_FAILED', 'Revisa los datos enviados.', {
      fields: [{ path: 'cursor', message: 'No es un cursor válido.' }],
    });
  }
  return position;
}

export class AuditLogService {
  constructor(
    private readonly db: TenantDb,
    private readonly repository: Pick<AuditRepository, 'list'>,
  ) {}

  /**
   * Una página, de la entrada más nueva a la más antigua.
   *
   * @throws {ApiError} 400 `VALIDATION_FAILED` si el cursor no es válido.
   */
  async list(
    actor: BusinessContext,
    query: AuditQuery,
  ): Promise<Page<AuditEntryDto>> {
    const { cursor, limit = PAGE_LIMIT_DEFAULT, ...filters } = query;
    const after = positionOf(cursor);
    const rows = await this.db.run(actor.businessId, (tx) =>
      this.repository.list(tx, actor.businessId, {
        ...filters,
        visible: visibleTo(actor),
        after,
        // Una de más dice si hay otra página.
        limit: limit + 1,
      }),
    );

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(({ entry }) => entry),
      nextCursor:
        rows.length > limit && last ? encodeAuditCursor(last.position) : null,
    };
  }
}
