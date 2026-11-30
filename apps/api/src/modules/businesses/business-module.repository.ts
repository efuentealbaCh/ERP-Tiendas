/** Módulos de un negocio (`business_modules`). Sin fila, desactivado. */
import { MODULE_KEYS, type ModuleKey } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';

export class BusinessModuleRepository {
  /** El estado de todos los módulos. */
  async states(
    tx: Tx,
    businessId: string,
  ): Promise<Record<ModuleKey, boolean>> {
    const { rows } = await tx.query<{ module: ModuleKey }>(
      `SELECT module FROM business_modules
       WHERE business_id = $1 AND enabled`,
      [businessId],
    );
    const on = new Set(rows.map((row) => row.module));
    return Object.fromEntries(
      MODULE_KEYS.map((key) => [key, on.has(key)]),
    ) as Record<ModuleKey, boolean>;
  }

  async isEnabled(
    tx: Tx,
    businessId: string,
    module: ModuleKey,
  ): Promise<boolean> {
    const { rows } = await tx.query<{ enabled: boolean }>(
      `SELECT enabled FROM business_modules
       WHERE business_id = $1 AND module = $2`,
      [businessId, module],
    );
    return rows[0]?.enabled ?? false;
  }

  async save(
    tx: Tx,
    businessId: string,
    module: ModuleKey,
    enabled: boolean,
    byUserId: string,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO business_modules
         (business_id, module, enabled, updated_by_user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (business_id, module) DO UPDATE
       SET enabled = EXCLUDED.enabled, updated_at = now(),
           updated_by_user_id = EXCLUDED.updated_by_user_id`,
      [businessId, module, enabled, byUserId],
    );
  }
}
