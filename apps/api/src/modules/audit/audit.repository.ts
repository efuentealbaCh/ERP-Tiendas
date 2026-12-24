import {
  AUDIT_AREAS,
  DEFAULT_TIMEZONE,
  type AuditAction,
  type AuditActorKind,
  type AuditEntity,
  type AuditEntryDto,
  type AuditQuery,
} from '@app/types';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  sql,
  type SQL,
} from 'drizzle-orm';
import { auditLog } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';
import type { InstantPosition } from '../../http/instant-cursor';

/** Una fila lista para guardar: `before` y `after` ya vienen filtrados. */
export interface AuditRow {
  readonly businessId: string | null;
  readonly storeId: string | null;
  /** El local del dispositivo cuando el cambio se hizo con un PIN. */
  readonly actingStoreId: string | null;
  readonly actorKind: AuditActorKind;
  readonly actorUserId: string | null;
  readonly actorName: string;
  readonly authorizedByUserId: string | null;
  readonly authorizedByName: string | null;
  readonly action: AuditAction;
  readonly entity: AuditEntity;
  readonly entityId: string | null;
  readonly before: Record<string, unknown> | null;
  readonly after: Record<string, unknown> | null;
  readonly reason: string | null;
  readonly requestId: string | null;
}

/**
 * Qué entradas del negocio se pueden ver: todas, solo las que tienen un local,
 * o solo las de estos locales.
 */
export type AuditVisibility = 'business' | 'any_store' | readonly string[];

export interface AuditSearch extends Omit<AuditQuery, 'cursor' | 'limit'> {
  readonly visible: AuditVisibility;
  /** Solo entradas anteriores a esta. */
  readonly after: InstantPosition | null;
  readonly limit: number;
}

interface ListedRow {
  id: string;
  at: Date;
  cursorAt: string;
  storeId: string | null;
  actingStoreId: string | null;
  actorKind: AuditActorKind;
  actorUserId: string | null;
  actorName: string;
  authorizedByUserId: string | null;
  authorizedByName: string | null;
  action: AuditAction;
  entity: AuditEntity;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

const LISTED = {
  id: auditLog.id,
  at: auditLog.at,
  cursorAt: sql<string>`to_char(${auditLog.at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  storeId: auditLog.storeId,
  actingStoreId: auditLog.actingStoreId,
  actorKind: auditLog.actorKind,
  actorUserId: auditLog.actorUserId,
  actorName: auditLog.actorName,
  authorizedByUserId: auditLog.authorizedByUserId,
  authorizedByName: auditLog.authorizedByName,
  action: auditLog.action,
  entity: auditLog.entity,
  entityId: auditLog.entityId,
  before: auditLog.before,
  after: auditLog.after,
  reason: auditLog.reason,
};

/** El comienzo de un día calendario en la zona del negocio. */
const dayStart = (day: SQL) =>
  sql`${day}::timestamp AT TIME ZONE ${DEFAULT_TIMEZONE}`;

/** Una entrada sin el nombre de lo que cambió, que es de otros módulos. */
export type ListedEntry = Omit<AuditEntryDto, 'subject'>;

function toEntry(row: ListedRow): ListedEntry {
  return {
    id: row.id,
    at: row.at.toISOString(),
    storeId: row.storeId,
    actingStoreId: row.actingStoreId,
    actor: {
      kind: row.actorKind,
      userId: row.actorUserId,
      name: row.actorName,
    },
    authorizedBy: row.authorizedByUserId
      ? { userId: row.authorizedByUserId, name: row.authorizedByName! }
      : null,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    before: row.before,
    after: row.after,
    reason: row.reason,
  };
}

export class AuditRepository {
  /**
   * Las entradas de un negocio, de la más nueva a la más antigua. Va con
   * `TenantDb.run`.
   */
  async list(
    tx: Tx,
    businessId: string,
    search: AuditSearch,
  ): Promise<{ entry: ListedEntry; position: InstantPosition }[]> {
    const { visible, storeId, actorUserId, area, entity, entityId, action } =
      search;
    const { from, to, after } = search;
    const rows = await tx.db
      .select(LISTED)
      .from(auditLog)
      .where(
        and(
          eq(auditLog.businessId, businessId),
          visible === 'business'
            ? undefined
            : visible === 'any_store'
              ? isNotNull(auditLog.storeId)
              : inArray(auditLog.storeId, visible),
          storeId === undefined ? undefined : eq(auditLog.storeId, storeId),
          actorUserId === undefined
            ? undefined
            : eq(auditLog.actorUserId, actorUserId),
          area === undefined
            ? undefined
            : inArray(auditLog.entity, AUDIT_AREAS[area]),
          entity === undefined ? undefined : eq(auditLog.entity, entity),
          entityId === undefined ? undefined : eq(auditLog.entityId, entityId),
          action === undefined ? undefined : eq(auditLog.action, action),
          from === undefined
            ? undefined
            : gte(auditLog.at, dayStart(sql`${from}::date`)),
          to === undefined
            ? undefined
            : lt(auditLog.at, dayStart(sql`(${to}::date + 1)`)),
          after
            ? sql`(${auditLog.at}, ${auditLog.id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(search.limit);
    return rows.map((row) => ({
      entry: toEntry(row),
      position: { at: row.cursorAt, id: row.id },
    }));
  }

  /** Sin `returning`: `erp_platform` solo tiene INSERT y fallaría. */
  async insert(tx: Tx, row: AuditRow): Promise<void> {
    await tx.db.insert(auditLog).values({
      businessId: row.businessId,
      storeId: row.storeId,
      actingStoreId: row.actingStoreId,
      actorKind: row.actorKind,
      actorUserId: row.actorUserId,
      actorName: row.actorName,
      authorizedByUserId: row.authorizedByUserId,
      authorizedByName: row.authorizedByName,
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      before: row.before,
      after: row.after,
      reason: row.reason,
      requestId: row.requestId,
    });
  }
}
