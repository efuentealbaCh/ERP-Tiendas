import type { CursorQuery, Uuid } from './common.js';

/**
 * Contratos del catálogo (diseño de la fase 2, sección 7). Rutas bajo
 * `/api/businesses/:businessId/catalog` y `/stores/:storeId/catalog`.
 */

export const ITEM_KINDS = ['product', 'service'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Unidad de venta de un producto: unidades, kilos o litros. */
export const PRODUCT_UNITS = ['unit', 'kg', 'l'] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

/** Unidades base por unidad de venta: las cantidades se guardan en unidades, g o ml. */
export const UNIT_BASE_FACTOR = { unit: 1, kg: 1000, l: 1000 } as const;

/** IVA 19 % o exento (D1: sin impuestos adicionales por ahora). */
export const TAX_RATES = [19, 0] as const;
export type TaxRate = (typeof TAX_RATES)[number];

export const MAX_PRICE = 999_999_999;
export const CATEGORY_NAME_MAX = 60;
export const ITEM_NAME_MAX = 120;
export const SKU_MAX = 40;
export const MAX_BARCODES_PER_ITEM = 10;
export const SERVICE_DURATION_MAX = 1440;
export const SERVICE_BUFFER_MAX = 240;
/** Largo máximo de `q` en el listado (R12). */
export const CATALOG_QUERY_MAX = 100;
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
/** Tipos que acepta una ruta de imagen; el formato real lo deciden los bytes. */
export const PHOTO_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

/** Una imagen del bucket público (foto de un ítem o logo del negocio). */
export interface MediaImageDto {
  /** 256 px de lado mayor, WebP. */
  thumbnailUrl: string;
  /** 1024 px de lado mayor, WebP. */
  fullUrl: string;
}

export interface CategoryDto {
  id: Uuid;
  name: string;
  active: boolean;
  revision: number;
  /** Ítems de la categoría, activos o no: la pantalla lo muestra en las inactivas. */
  itemCount: number;
}

/** `POST …/catalog/categories` */
export interface CreateCategoryRequest {
  name: string;
}

/** `PATCH …/catalog/categories/:categoryId` */
export interface UpdateCategoryRequest {
  name?: string;
  active?: boolean;
  revision: number;
}

interface CatalogItemBase {
  id: Uuid;
  name: string;
  categoryId: Uuid | null;
  taxRate: TaxRate;
  currency: 'CLP';
  active: boolean;
  photo: MediaImageDto | null;
  /** Sube con cada cambio de datos o códigos; no con la foto ni con precios por local. */
  revision: number;
}

export interface ProductDto extends CatalogItemBase {
  kind: 'product';
  /** Con IVA, por unidad de venta (catálogo). */
  price: number;
  sku: string | null;
  unit: ProductUnit;
  /** En unidad base (unidades, g o ml). */
  minStock: number;
  tracksExpiry: boolean;
  /** Normalizados con `normalizeBarcode`, ordenados. */
  barcodes: string[];
  /** Neto por unidad de venta. Solo con `catalog.cost.view`; si no, la propiedad no viaja. */
  cost?: number | null;
}

export interface ServiceDto extends CatalogItemBase {
  kind: 'service';
  /** `null`: «a cotizar». */
  price: number | null;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  requiresDeposit: boolean;
}

export type CatalogItemDto = ProductDto | ServiceDto;

/** De dónde sale el precio que rige. */
export type PriceSource = 'store' | 'catalog';

/** Fila del listado: el ítem más el precio que rige y de dónde sale. */
export type CatalogItemRowDto = CatalogItemDto & {
  /** En `GET …/stores/:storeId/catalog/items`, el del local; sin local, el del catálogo. */
  effectivePrice: number | null;
  priceSource: PriceSource;
};

/** Detalle: además, los precios propios de los locales a los que llega la persona. */
export type CatalogItemDetailDto = CatalogItemDto & {
  storePrices: StorePriceDto[];
};

export interface CreateProductRequest {
  kind: 'product';
  name: string;
  categoryId?: Uuid | null;
  price: number;
  /** Por defecto 19. */
  taxRate?: TaxRate;
  sku?: string | null;
  /** Por defecto `'unit'`. */
  unit?: ProductUnit;
  /** Por defecto 0, en unidad base. */
  minStock?: number;
  cost?: number | null;
  /** Por defecto `false`. */
  tracksExpiry?: boolean;
  /** Se guardan en la misma transacción que el producto: o todo o nada. */
  barcodes?: string[];
}

export interface CreateServiceRequest {
  kind: 'service';
  name: string;
  categoryId?: Uuid | null;
  /** `null`: «a cotizar». */
  price: number | null;
  taxRate?: TaxRate;
  durationMinutes: number;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
  requiresDeposit?: boolean;
}

export type CreateCatalogItemRequest =
  CreateProductRequest | CreateServiceRequest;

/** Sin `kind` (no cambia). `barcodes`, si viene, es la lista completa. */
export type UpdateProductRequest = Partial<
  Omit<CreateProductRequest, 'kind'>
> & { active?: boolean; revision: number };

export type UpdateServiceRequest = Partial<
  Omit<CreateServiceRequest, 'kind'>
> & { active?: boolean; revision: number };

export type CatalogActiveFilter = 'true' | 'false' | 'all';

/** `GET …/catalog/items` y `GET …/stores/:storeId/catalog/items` */
export interface CatalogItemQuery extends CursorQuery {
  /** Nombre (contiene, con `nameKey`), `sku` exacto o código de barras exacto. */
  q?: string;
  /** Solo el código de barras, exacto (normalizado). Uno inválido da una página vacía. */
  barcode?: string;
  kind?: ItemKind;
  /** `'none'`: sin categoría. Una categoría ajena o inexistente da una página vacía. */
  categoryId?: Uuid | 'none';
  /** Por defecto `'true'`. */
  active?: CatalogActiveFilter;
}

export interface StorePriceDto {
  storeId: Uuid;
  itemId: Uuid;
  price: number;
  currency: 'CLP';
}

/** `PUT …/stores/:storeId/catalog/items/:itemId/price` */
export interface SetStorePriceRequest {
  price: number;
}

/** `GET …/stores/:storeId/catalog/lookup?code=` */
export interface CatalogLookupQuery {
  code: string;
}

export interface CatalogLookupResponse {
  item: ProductDto;
  /** El precio que rige en el local. */
  price: number;
  priceSource: PriceSource;
}
