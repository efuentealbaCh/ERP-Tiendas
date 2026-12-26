import type { MediaImageDto, ProductUnit } from './catalog.js';
import type {
  CursorQuery,
  IsoDate,
  IsoDateTime,
  Page,
  Uuid,
} from './common.js';

/**
 * Lecturas de la operación diaria: stock, ventas, citas y clientes. Todavía no
 * hay rutas que escriban; cada fase agrega las suyas.
 */

// --- Inventario: `/api/businesses/:businessId/stores/:storeId/inventory` ---

/**
 * `untracked`: el local nunca registró stock de ese producto. `out` es sin
 * unidades (o en negativo) y `low`, en el mínimo o por debajo.
 */
export const STOCK_STATUSES = ['ok', 'low', 'out', 'untracked'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

/** `GET …/inventory`: productos activos, en orden alfabético. */
export interface StockQuery extends CursorQuery {
  /** Nombre, SKU o código de barras. */
  q?: string;
  categoryId?: Uuid | 'none';
  /** `low` incluye los agotados, igual que la cifra del inicio. */
  status?: StockStatus;
}

export interface StockRowDto {
  itemId: Uuid;
  name: string;
  categoryId: Uuid | null;
  sku: string | null;
  photo: MediaImageDto | null;
  unit: ProductUnit;
  /** En unidad base. `null` sin registro en el local. */
  quantity: number | null;
  /** En unidad base. */
  minStock: number;
  /** Neto por unidad de venta. */
  cost: number | null;
  status: StockStatus;
}

/** `GET …/inventory/summary` */
export interface StockSummaryDto {
  products: number;
  /** En el mínimo o por debajo, con los agotados. */
  low: number;
  out: number;
  /** Neto, al costo de cada producto; no cuenta stock negativo ni sin costo. */
  value: number;
}

// --- Caja: `/api/businesses/:businessId/stores/:storeId/sales` ---

export const SALE_STATUSES = ['completed', 'voided'] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

/** `GET …/sales`: las de un día del local, de la más reciente a la más antigua. */
export interface SalesQuery extends CursorQuery {
  /** Por defecto, hoy en el local. */
  date?: IsoDate;
}

export interface SaleLineDto {
  id: Uuid;
  name: string;
  /** `null` en un servicio. */
  unit: ProductUnit | null;
  /** En unidad base. */
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface SaleDto {
  id: Uuid;
  soldAt: IsoDateTime;
  status: SaleStatus;
  /** Con IVA. */
  total: number;
  customerName: string | null;
  lines: SaleLineDto[];
}

/** Una página de ventas con las cifras del día completo. */
export interface SalesPageDto extends Page<SaleDto> {
  date: IsoDate;
  /** Las anuladas se cuentan aparte y nunca suman. */
  count: number;
  total: number;
  voided: number;
}

// --- Agenda: `/api/businesses/:businessId/stores/:storeId/appointments` ---

export const APPOINTMENT_STATUSES = [
  'booked',
  'confirmed',
  'checked_in',
  'completed',
  'cancelled',
  'no_show',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const AGENDA_DAYS_MAX = 7;

/** `GET …/appointments`: citas que empiezan en esos días del local. */
export interface AppointmentsQuery {
  from: IsoDate;
  /** Entre 1 y `AGENDA_DAYS_MAX`. */
  days: number;
}

export interface AppointmentDto {
  id: Uuid;
  startsAt: IsoDateTime;
  endsAt: IsoDateTime;
  status: AppointmentStatus;
  service: { id: Uuid; name: string; price: number | null };
  customer: { id: Uuid; name: string; phone: string | null };
}

// --- Clientes: `/api/businesses/:businessId/customers` ---

export const CUSTOMER_FILTERS = ['credit', 'debt'] as const;
export type CustomerFilter = (typeof CUSTOMER_FILTERS)[number];

/** `GET …/customers`: en orden alfabético. */
export interface CustomersQuery extends CursorQuery {
  /** Nombre o teléfono. */
  q?: string;
  /** `credit`: con fiado habilitado; `debt`: con saldo pendiente. */
  filter?: CustomerFilter;
}

export interface CustomerRowDto {
  id: Uuid;
  name: string;
  phone: string | null;
  /** `null`: sin fiado. */
  creditLimit: number | null;
  /** Lo que debe hoy en todo el negocio. */
  balance: number;
}

/** `GET …/customers/summary` */
export interface CustomersSummaryDto {
  customers: number;
  /** Con saldo pendiente. */
  debtors: number;
  owed: number;
}

export interface AccountMovementDto {
  id: Uuid;
  at: IsoDateTime;
  /** `charge` es una compra fiada; `payment`, un abono. */
  kind: 'charge' | 'payment';
  amount: number;
}

/** `GET …/customers/:customerId` */
export interface CustomerDetailDto extends CustomerRowDto {
  /** Los más recientes primero, hasta `CUSTOMER_MOVEMENTS`. */
  movements: AccountMovementDto[];
}
export const CUSTOMER_MOVEMENTS = 50;
