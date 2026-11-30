import {
  DEFAULT_TIMEZONE,
  type AuditAction,
  type AuditActorKind,
  type AuditEntity,
  type AuditEntryDto,
  type AuditQuery,
} from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';
import type { AuditPosition } from './audit-cursor';

/** Una fila lista para guardar: `before` y `after` ya vienen filtrados. */
export interface AuditRow {
  readonly businessId: string | null;
  readonly storeId: string | null;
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
  readonly after: AuditPosition | null;
  readonly limit: number;
}

interface ListedRow {
  id: string;
  at: Date;
  cursorAt: string;
  storeId: string | null;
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

const SELECT = `
  SELECT id, at,
         to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
           AS "cursorAt",
         store_id AS "storeId", actor_kind AS "actorKind",
         actor_user_id AS "actorUserId", actor_name AS "actorName",
         authorized_by_user_id AS "authorizedByUserId",
         authorized_by_name AS "authorizedByName",
         action, entity, entity_id AS "entityId", before, after, reason
  FROM audit_log`;

function toEntry(row: ListedRow): AuditEntryDto {
  return {
    id: row.id,
    at: row.at.toISOString(),
    storeId: row.storeId,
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

// Sin RETURNING: `erp_platform` solo tiene INSERT y fallaría.
const INSERT = `
  INSERT INTO audit_log (
    business_id, store_id, actor_kind, actor_user_id, actor_name,
    authorized_by_user_id, authorized_by_name, action, entity, entity_id,
    before, after, reason, request_id
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`;

const json = (value: Record<string, unknown> | null) =>
  value === null ? null : JSON.stringify(value);

export class AuditRepository {
  /**
   * Las entradas de un negocio, de la más nueva a la más antigua. Va con
   * `TenantDb.run`; solo se filtran columnas fijas, con parámetros.
   */
  async list(
    tx: Tx,
    businessId: string,
    search: AuditSearch,
  ): Promise<{ entry: AuditEntryDto; position: AuditPosition }[]> {
    const params: unknown[] = [];
    const param = (value: unknown) => `$${params.push(value)}`;
    const where = [`business_id = ${param(businessId)}`];

    if (search.visible === 'any_store') {
      where.push('store_id IS NOT NULL');
    } else if (search.visible !== 'business') {
      where.push(`store_id = ANY (${param(search.visible)}::uuid[])`);
    }
    for (const [column, value] of [
      ['store_id', search.storeId],
      ['entity', search.entity],
      ['entity_id', search.entityId],
      ['action', search.action],
    ] as const) {
      if (value !== undefined) where.push(`${column} = ${param(value)}`);
    }
    // Días completos en la zona del negocio.
    if (search.from !== undefined) {
      where.push(
        `at >= ${param(search.from)}::date::timestamp
           AT TIME ZONE ${param(DEFAULT_TIMEZONE)}`,
      );
    }
    if (search.to !== undefined) {
      where.push(
        `at < (${param(search.to)}::date + 1)::timestamp
           AT TIME ZONE ${param(DEFAULT_TIMEZONE)}`,
      );
    }
    if (search.after) {
      where.push(
        `(at, id) < (${param(search.after.at)}::timestamptz,
                     ${param(search.after.id)}::uuid)`,
      );
    }

    const { rows } = await tx.query<ListedRow>(
      `${SELECT} WHERE ${where.join(' AND ')}
       ORDER BY audit_log.at DESC, id DESC LIMIT ${param(search.limit)}`,
      params,
    );
    return rows.map((row) => ({
      entry: toEntry(row),
      position: { at: row.cursorAt, id: row.id },
    }));
  }

  async insert(tx: Tx, row: AuditRow): Promise<void> {
    await tx.query(INSERT, [
      row.businessId,
      row.storeId,
      row.actorKind,
      row.actorUserId,
      row.actorName,
      row.authorizedByUserId,
      row.authorizedByName,
      row.action,
      row.entity,
      row.entityId,
      json(row.before),
      json(row.after),
      row.reason,
      row.requestId,
    ]);
  }
}
