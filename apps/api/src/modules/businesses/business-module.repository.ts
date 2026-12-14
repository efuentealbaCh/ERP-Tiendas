/** Módulos de un negocio (`business_modules`). Sin fila, desactivado. */
import { MODULE_KEYS, type ModuleKey } from '@app/types';
import { and, eq, sql } from 'drizzle-orm';
import { businessModules } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export class BusinessModuleRepository {
  /** El estado de todos los módulos. */
  async states(
    tx: Tx,
    businessId: string,
  ): Promise<Record<ModuleKey, boolean>> {
    const rows = await tx.db
      .select({ module: businessModules.module })
      .from(businessModules)
      .where(
        and(
          eq(businessModules.businessId, businessId),
          eq(businessModules.enabled, true),
        ),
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
    const rows = await tx.db
      .select({ enabled: businessModules.enabled })
      .from(businessModules)
      .where(
        and(
          eq(businessModules.businessId, businessId),
          eq(businessModules.module, module),
        ),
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
    await tx.db
      .insert(businessModules)
      .values({ businessId, module, enabled, updatedByUserId: byUserId })
      .onConflictDoUpdate({
        target: [businessModules.businessId, businessModules.module],
        set: { enabled, updatedAt: sql`now()`, updatedByUserId: byUserId },
      });
  }
}
