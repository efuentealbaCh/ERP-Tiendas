/**
 * Ítems del catálogo y sus códigos de barras (`catalog_items`, `item_barcodes`):
 * va con `TenantDb.run` y cada consulta filtra además por `business_id`. Los
 * ítems nunca se borran, solo se desactivan.
 */
import type { ItemKind, ProductUnit, TaxRate } from '@app/types';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  smallint,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { catalogItems, itemBarcodes } from '../../infra/database/schema';
import type { Tx } from '../../infra/database/tenant-db';
import type { CatalogPosition } from './catalog-cursor';

/** Los campos que se escriben; los de otro tipo van en `null`. */
export interface ItemData {
  readonly categoryId: string | null;
  readonly name: string;
  /** `nameKey(name)`. */
  readonly nameKey: string;
  readonly price: number | null;
  readonly taxRate: TaxRate;
  readonly sku: string | null;
  readonly unit: ProductUnit | null;
  readonly minStock: number | null;
  readonly cost: number | null;
  readonly tracksExpiry: boolean | null;
  readonly durationMinutes: number | null;
  readonly bufferBeforeMinutes: number | null;
  readonly bufferAfterMinutes: number | null;
  readonly requiresDeposit: boolean | null;
}

export interface ItemRow extends ItemData {
  readonly id: string;
  readonly kind: ItemKind;
  readonly sortKey: string;
  readonly currency: 'CLP';
  readonly active: boolean;
  readonly photoKey: string | null;
  readonly revision: number;
  /** Ordenados. */
  readonly barcodes: string[];
  /** El precio propio del local pedido; `null` sin local o sin precio propio. */
  readonly storePrice: number | null;
}

export interface ItemSearch {
  readonly storeId: string | null;
  /** Coincide por código, `sku` exacto o parte del nombre. */
  readonly q?: {
    /** Código ya normalizado, o `null` si el texto no es un código. */
    readonly code: string | null;
    readonly sku: string;
    readonly nameKey: string;
  };
  /** Código ya normalizado. */
  readonly barcode?: string;
  readonly kind?: ItemKind;
  readonly categoryId?: string | 'none';
  /** `null`: activos e inactivos. */
  readonly active: boolean | null;
  readonly after: CatalogPosition | null;
  readonly limit: number;
}

/** El código que ya usa otro ítem, con su posición en la lista pedida. */
export interface TakenBarcode {
  readonly barcode: string;
  readonly index: number;
  readonly itemId: string;
}

/*
 * El `GRANT INSERT` de `erp_app` es por columna y Drizzle nombra todas las de
 * la tabla: se inserta con una definición que solo tiene las permitidas.
 */
const itemInsert = pgTable('catalog_items', {
  businessId: uuid('business_id').notNull(),
  kind: text('kind').$type<ItemKind>().notNull(),
  categoryId: uuid('category_id'),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  price: integer('price'),
  taxRate: smallint('tax_rate').$type<TaxRate>().notNull(),
  sku: text('sku'),
  unit: text('unit').$type<ProductUnit>(),
  minStock: integer('min_stock'),
  cost: integer('cost'),
  tracksExpiry: boolean('tracks_expiry'),
  durationMinutes: smallint('duration_minutes'),
  bufferBeforeMinutes: smallint('buffer_before_minutes'),
  bufferAfterMinutes: smallint('buffer_after_minutes'),
  requiresDeposit: boolean('requires_deposit'),
});

// Nombres calificados a mano: Drizzle omite la tabla de las columnas dentro de
// un `sql` en la lista del select, y no distinguiría la subconsulta del ítem.
const barcodes = sql<string[]>`coalesce((
  SELECT array_agg(b.code ORDER BY b.code) FROM item_barcodes AS b
  WHERE b.business_id = catalog_items.business_id AND b.item_id = catalog_items.id
), '{}')`;

function storePrice(storeId: string | null) {
  if (storeId === null) return sql<number | null>`NULL::int`;
  return sql<number | null>`(
    SELECT p.price FROM store_prices AS p
    WHERE p.business_id = catalog_items.business_id
      AND p.store_id = ${storeId}
      AND p.item_id = catalog_items.id
  )`;
}

function columns(storeId: string | null) {
  return {
    id: catalogItems.id,
    kind: catalogItems.kind,
    categoryId: catalogItems.categoryId,
    name: catalogItems.name,
    nameKey: catalogItems.nameKey,
    sortKey: catalogItems.sortKey,
    price: catalogItems.price,
    taxRate: catalogItems.taxRate,
    currency: catalogItems.currency,
    active: catalogItems.active,
    sku: catalogItems.sku,
    unit: catalogItems.unit,
    minStock: catalogItems.minStock,
    cost: catalogItems.cost,
    tracksExpiry: catalogItems.tracksExpiry,
    durationMinutes: catalogItems.durationMinutes,
    bufferBeforeMinutes: catalogItems.bufferBeforeMinutes,
    bufferAfterMinutes: catalogItems.bufferAfterMinutes,
    requiresDeposit: catalogItems.requiresDeposit,
    photoKey: catalogItems.photoKey,
    revision: catalogItems.revision,
    barcodes,
    storePrice: storePrice(storeId),
  };
}

/** Ítems que tienen este código. */
function withBarcode(businessId: string, code: string): SQL {
  return inArray(
    catalogItems.id,
    sql`(SELECT ${itemBarcodes.itemId} FROM ${itemBarcodes}
         WHERE ${itemBarcodes.businessId} = ${businessId}
           AND ${itemBarcodes.code} = ${code})`,
  );
}

export class ItemRepository {
  async find(
    tx: Tx,
    businessId: string,
    itemId: string,
    storeId: string | null = null,
  ): Promise<ItemRow | null> {
    const rows = await tx.db
      .select(columns(storeId))
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          eq(catalogItems.id, itemId),
        ),
      );
    return rows[0] ?? null;
  }

  /** Los nombres de esos ítems, activos o no. */
  async names(
    tx: Tx,
    businessId: string,
    itemIds: readonly string[],
  ): Promise<{ id: string; name: string }[]> {
    return tx.db
      .select({ id: catalogItems.id, name: catalogItems.name })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          inArray(catalogItems.id, [...new Set(itemIds)]),
        ),
      );
  }

  /**
   * Una página en el orden de D10. `strpos` y no `LIKE`: `%`, `_` y `\` del
   * texto buscado no son comodines y no hay nada que escapar (R12).
   */
  async list(
    tx: Tx,
    businessId: string,
    search: ItemSearch,
  ): Promise<ItemRow[]> {
    const { q, barcode, kind, categoryId, active, after } = search;
    return tx.db
      .select(columns(search.storeId))
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          q === undefined
            ? undefined
            : or(
                q.code === null ? undefined : withBarcode(businessId, q.code),
                eq(catalogItems.sku, q.sku),
                q.nameKey === ''
                  ? undefined
                  : sql`strpos(${catalogItems.nameKey}, ${q.nameKey}) > 0`,
              ),
          barcode === undefined ? undefined : withBarcode(businessId, barcode),
          kind === undefined ? undefined : eq(catalogItems.kind, kind),
          categoryId === undefined
            ? undefined
            : categoryId === 'none'
              ? isNull(catalogItems.categoryId)
              : eq(catalogItems.categoryId, categoryId),
          active === null ? undefined : eq(catalogItems.active, active),
          after
            ? sql`(${catalogItems.sortKey}, ${catalogItems.id}) > (${after.sortKey} COLLATE "C", ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(asc(catalogItems.sortKey), asc(catalogItems.id))
      .limit(search.limit);
  }

  /** El producto con ese código (ya normalizado), activo o no. */
  async findByBarcode(
    tx: Tx,
    businessId: string,
    code: string,
    storeId: string,
  ): Promise<ItemRow | null> {
    const rows = await tx.db
      .select(columns(storeId))
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          withBarcode(businessId, code),
        ),
      );
    return rows[0] ?? null;
  }

  async findBySku(
    tx: Tx,
    businessId: string,
    sku: string,
    storeId: string,
  ): Promise<ItemRow | null> {
    const rows = await tx.db
      .select(columns(storeId))
      .from(catalogItems)
      .where(
        and(eq(catalogItems.businessId, businessId), eq(catalogItems.sku, sku)),
      );
    return rows[0] ?? null;
  }

  /** El otro ítem que ya usa `sku`, si hay. */
  async skuOwner(
    tx: Tx,
    businessId: string,
    sku: string,
    exceptItemId: string | null,
  ): Promise<string | null> {
    const rows = await tx.db
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          eq(catalogItems.sku, sku),
          exceptItemId === null ? undefined : ne(catalogItems.id, exceptItemId),
        ),
      );
    return rows[0]?.id ?? null;
  }

  async insert(
    tx: Tx,
    businessId: string,
    kind: ItemKind,
    data: ItemData,
  ): Promise<string> {
    const rows = await tx.db
      .insert(itemInsert)
      .values({ businessId, kind, ...data })
      .returning({ id: sql<string>`id` });
    return rows[0]!.id;
  }

  /**
   * Cambia la foto sin subir la revisión (8). @returns la clave anterior, o
   * `undefined` si el ítem no existe.
   */
  async setPhotoKey(
    tx: Tx,
    businessId: string,
    itemId: string,
    photoKey: string | null,
  ): Promise<string | null | undefined> {
    const rows = await tx.db
      .update(catalogItems)
      .set({ photoKey, updatedAt: sql`now()` })
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          eq(catalogItems.id, itemId),
        ),
      )
      .returning({ previous: sql<string | null>`old.photo_key` });
    return rows[0]?.previous;
  }

  /** @returns `false` si la revisión ya no es `revision`. */
  async update(
    tx: Tx,
    businessId: string,
    itemId: string,
    data: ItemData & { readonly active: boolean; readonly revision: number },
  ): Promise<boolean> {
    const { revision, ...fields } = data;
    const rows = await tx.db
      .update(catalogItems)
      .set({
        ...fields,
        revision: sql`${catalogItems.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(catalogItems.businessId, businessId),
          eq(catalogItems.id, itemId),
          eq(catalogItems.revision, revision),
        ),
      )
      .returning({ id: catalogItems.id });
    return rows.length > 0;
  }

  /**
   * Deja en el producto exactamente `codes`. Un código de otro producto no se
   * inserta (`DO NOTHING`, porque tras un 23505 la transacción ya no deja leer
   * a su dueño) y se devuelve para responder 409: quien llama deshace todo.
   */
  async replaceBarcodes(
    tx: Tx,
    businessId: string,
    itemId: string,
    current: readonly string[],
    codes: readonly string[],
  ): Promise<TakenBarcode | null> {
    const removed = current.filter((code) => !codes.includes(code));
    if (removed.length > 0) {
      await tx.db
        .delete(itemBarcodes)
        .where(
          and(
            eq(itemBarcodes.businessId, businessId),
            eq(itemBarcodes.itemId, itemId),
            inArray(itemBarcodes.code, removed),
          ),
        );
    }
    for (const [index, code] of codes.entries()) {
      if (current.includes(code)) continue;
      const inserted = await tx.db
        .insert(itemBarcodes)
        .values({ businessId, code, itemId })
        .onConflictDoNothing()
        .returning({ code: itemBarcodes.code });
      if (inserted.length > 0) continue;
      const owner = await tx.db
        .select({ itemId: itemBarcodes.itemId })
        .from(itemBarcodes)
        .where(
          and(
            eq(itemBarcodes.businessId, businessId),
            eq(itemBarcodes.code, code),
          ),
        );
      return { barcode: code, index, itemId: owner[0]!.itemId };
    }
    return null;
  }
}
