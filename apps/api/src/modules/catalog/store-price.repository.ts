/**
 * Precios propios de un local (`store_prices`): va con `TenantDb.run` y cada
 * consulta filtra además por `business_id`. Sin fila, rige el del catálogo.
 */
import type { StorePriceDto } from '@app/types';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { storePrices } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

const COLUMNS = {
  storeId: storePrices.storeId,
  itemId: storePrices.itemId,
  price: storePrices.price,
  currency: storePrices.currency,
};

export class StorePriceRepository {
  async find(
    tx: Tx,
    businessId: string,
    storeId: string,
    itemId: string,
  ): Promise<number | null> {
    const rows = await tx.db
      .select({ price: storePrices.price })
      .from(storePrices)
      .where(
        and(
          eq(storePrices.businessId, businessId),
          eq(storePrices.storeId, storeId),
          eq(storePrices.itemId, itemId),
        ),
      );
    return rows[0]?.price ?? null;
  }

  /** Los del ítem en esos locales; `'all'`, en todos. */
  async listForItem(
    tx: Tx,
    businessId: string,
    itemId: string,
    storeIds: readonly string[] | 'all',
  ): Promise<StorePriceDto[]> {
    if (storeIds !== 'all' && storeIds.length === 0) return [];
    return tx.db
      .select(COLUMNS)
      .from(storePrices)
      .where(
        and(
          eq(storePrices.businessId, businessId),
          eq(storePrices.itemId, itemId),
          storeIds === 'all'
            ? undefined
            : inArray(storePrices.storeId, [...storeIds]),
        ),
      )
      .orderBy(asc(storePrices.storeId));
  }

  /**
   * SQL propio: el `GRANT INSERT` es por columna y Drizzle nombraría todas las
   * de la tabla.
   */
  async upsert(
    tx: Tx,
    businessId: string,
    storeId: string,
    itemId: string,
    price: number,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO store_prices (business_id, store_id, item_id, price)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (business_id, store_id, item_id)
       DO UPDATE SET price = excluded.price, updated_at = now()`,
      [businessId, storeId, itemId, price],
    );
  }

  /** @returns el precio que tenía, o `null` si no había. */
  async remove(
    tx: Tx,
    businessId: string,
    storeId: string,
    itemId: string,
  ): Promise<number | null> {
    const rows = await tx.db
      .delete(storePrices)
      .where(
        and(
          eq(storePrices.businessId, businessId),
          eq(storePrices.storeId, storeId),
          eq(storePrices.itemId, itemId),
        ),
      )
      .returning({ price: storePrices.price });
    return rows[0]?.price ?? null;
  }
}
