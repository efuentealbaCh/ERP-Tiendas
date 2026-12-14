/**
 * Locales (`stores`): va con `TenantDb.run`. Cada consulta filtra además por
 * `business_id`. Los locales nunca se borran.
 */
import type { StoreDto } from '@app/types';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { stores } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export interface StoreData {
  readonly name: string;
  /** `nameKey(name)`. */
  readonly nameKey: string;
  readonly address: string | null;
  readonly timezone: string;
}

const COLUMNS = {
  id: stores.id,
  name: stores.name,
  address: stores.address,
  timezone: stores.timezone,
  active: stores.active,
  revision: stores.revision,
};

export class StoreRepository {
  /** Los locales del negocio, ordenados por nombre. */
  async list(tx: Tx, businessId: string): Promise<StoreDto[]> {
    return tx.db
      .select(COLUMNS)
      .from(stores)
      .where(eq(stores.businessId, businessId))
      .orderBy(asc(stores.nameKey), asc(stores.id));
  }

  async find(
    tx: Tx,
    businessId: string,
    storeId: string,
  ): Promise<StoreDto | null> {
    const rows = await tx.db
      .select(COLUMNS)
      .from(stores)
      .where(and(eq(stores.businessId, businessId), eq(stores.id, storeId)));
    return rows[0] ?? null;
  }

  async countActive(tx: Tx, businessId: string): Promise<number> {
    const rows = await tx.db
      .select({ count: count() })
      .from(stores)
      .where(and(eq(stores.businessId, businessId), eq(stores.active, true)));
    return rows[0]!.count;
  }

  async insert(
    tx: Tx,
    businessId: string,
    { name, nameKey, address, timezone }: StoreData,
  ): Promise<StoreDto> {
    const rows = await tx.db
      .insert(stores)
      .values({ businessId, name, nameKey, address, timezone })
      .returning(COLUMNS);
    return rows[0]!;
  }

  /** @returns `null` si la revisión ya no es `revision`. */
  async update(
    tx: Tx,
    businessId: string,
    storeId: string,
    data: StoreData & { readonly active: boolean; readonly revision: number },
  ): Promise<StoreDto | null> {
    const rows = await tx.db
      .update(stores)
      .set({
        name: data.name,
        nameKey: data.nameKey,
        address: data.address,
        timezone: data.timezone,
        active: data.active,
        revision: sql`${stores.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(stores.businessId, businessId),
          eq(stores.id, storeId),
          eq(stores.revision, data.revision),
        ),
      )
      .returning(COLUMNS);
    return rows[0] ?? null;
  }
}
