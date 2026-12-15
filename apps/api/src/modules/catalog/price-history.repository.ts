/**
 * Historial de precios (`price_history`, D22): solo inserción, en la misma
 * transacción que el cambio y su auditoría. Lo leerá la exportación contable.
 */
import type { TaxRate } from '@app/types';
import { priceHistory } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';

export type PriceChange =
  | {
      readonly kind: 'catalog';
      readonly price: number | null;
      readonly taxRate: TaxRate;
      readonly cost: number | null;
    }
  | {
      readonly kind: 'store_set';
      readonly storeId: string;
      readonly price: number;
    }
  | { readonly kind: 'store_removed'; readonly storeId: string };

export class PriceHistoryRepository {
  async insert(
    tx: Tx,
    businessId: string,
    itemId: string,
    actor: { readonly userId: string | null; readonly name: string },
    change: PriceChange,
  ): Promise<void> {
    await tx.db.insert(priceHistory).values({
      businessId,
      itemId,
      kind: change.kind,
      storeId: change.kind === 'catalog' ? null : change.storeId,
      price: change.kind === 'store_removed' ? null : change.price,
      taxRate: change.kind === 'catalog' ? change.taxRate : null,
      cost: change.kind === 'catalog' ? change.cost : null,
      actorUserId: actor.userId,
      actorName: actor.name,
    });
  }
}
