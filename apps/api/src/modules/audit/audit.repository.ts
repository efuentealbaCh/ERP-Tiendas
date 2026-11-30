import type { AuditAction, AuditActorKind, AuditEntity } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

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
