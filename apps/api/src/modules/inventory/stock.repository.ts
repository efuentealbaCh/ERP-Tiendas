/**
 * Stock de un local: va con `TenantDb.run` y cada consulta filtra además por
 * `business_id`. Parte del catálogo, así que también salen los productos que el
 * local nunca registró.
 */
import type { ProductUnit, StockStatus } from '@app/types';
import type { Tx } from '../../infra/database/tenant-db';
import type { CatalogPosition } from '../catalog/catalog-cursor';

export interface StockRow {
  readonly id: string;
  readonly name: string;
  readonly sortKey: string;
  readonly categoryId: string | null;
  readonly sku: string | null;
  readonly photoKey: string | null;
  readonly unit: ProductUnit;
  readonly quantity: number | null;
  readonly minStock: number;
  readonly cost: number | null;
  readonly status: StockStatus;
}

export interface StockSearch {
  readonly q: {
    readonly code: string | null;
    readonly sku: string;
    readonly nameKey: string;
  } | null;
  readonly categoryId: string | null;
  readonly status: StockStatus | null;
  readonly after: CatalogPosition | null;
  readonly limit: number;
}

const STOCK = `
  FROM catalog_items i
  LEFT JOIN stock_levels s
    ON s.business_id = $1 AND s.store_id = $2 AND s.item_id = i.id
  WHERE i.business_id = $1 AND i.kind = 'product' AND i.active`;
const STATUS = `
  CASE WHEN s.quantity IS NULL THEN 'untracked'
       WHEN s.quantity <= 0 THEN 'out'
       WHEN s.quantity <= i.min_stock THEN 'low'
       ELSE 'ok' END`;

export class StockRepository {
  /** `strpos` y no `LIKE`: en el texto buscado no hay comodines que escapar. */
  async list(
    tx: Tx,
    businessId: string,
    storeId: string,
    { q, categoryId, status, after, limit }: StockSearch,
  ): Promise<StockRow[]> {
    const { rows } = await tx.query<StockRow>(
      `SELECT i.id, i.name, i.sort_key AS "sortKey", i.category_id AS "categoryId",
              i.sku, i.photo_key AS "photoKey", i.unit, s.quantity,
              i.min_stock AS "minStock", i.cost, ${STATUS} AS status
       ${STOCK}
         AND ($3::text IS NULL OR i.sku = $4 OR strpos(i.name_key, nullif($3, '')) > 0
              OR EXISTS (SELECT 1 FROM item_barcodes b
                         WHERE b.business_id = $1 AND b.item_id = i.id AND b.code = $5))
         AND ($6::text IS NULL
              OR CASE $6 WHEN 'none' THEN i.category_id IS NULL
                         ELSE i.category_id::text = $6 END)
         AND ($7::text IS NULL OR ${STATUS} = $7 OR ($7 = 'low' AND ${STATUS} = 'out'))
         AND ($8::text IS NULL OR (i.sort_key, i.id) > ($8 COLLATE "C", $9::uuid))
       ORDER BY i.sort_key, i.id
       LIMIT $10`,
      [
        businessId,
        storeId,
        q?.nameKey ?? null,
        q?.sku ?? null,
        q?.code ?? null,
        categoryId,
        status,
        after?.sortKey ?? null,
        after?.id ?? null,
        limit,
      ],
    );
    return rows;
  }

  /** `value` no cuenta stock negativo ni productos sin costo. */
  async summary(tx: Tx, businessId: string, storeId: string) {
    const { rows } = await tx.query<
      Record<'products' | 'low' | 'out' | 'value', string>
    >(
      `SELECT count(*) AS products,
              count(*) FILTER (WHERE s.quantity <= i.min_stock) AS low,
              count(*) FILTER (WHERE s.quantity <= 0) AS out,
              coalesce(round(sum(greatest(s.quantity, 0)::numeric * i.cost
                / CASE i.unit WHEN 'unit' THEN 1 ELSE 1000 END)), 0) AS value
       ${STOCK}`,
      [businessId, storeId],
    );
    const { products, low, out, value } = rows[0]!;
    return {
      products: Number(products),
      low: Number(low),
      out: Number(out),
      value: Number(value),
    };
  }
}
