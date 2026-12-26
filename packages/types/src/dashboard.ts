import type { ProductUnit } from './catalog.js';
import type { IsoDate, Uuid } from './common.js';

/**
 * Contratos del inicio. Rutas bajo
 * `/api/businesses/:businessId/stores/:storeId/dashboard`. Los días son los de
 * la zona horaria del local.
 */

/**
 * Largo del período, contando hoy. Son semanas completas: así se compara con
 * uno anterior que tiene los mismos días de la semana.
 */
export const TRADE_DAYS = [7, 28, 91] as const;
export type TradeDays = (typeof TRADE_DAYS)[number];

/** Cómo se agrupa el período. Una semana son 7 días que terminan hoy. */
export const TRADE_GROUPS = ['day', 'week'] as const;
export type TradeGroup = (typeof TRADE_GROUPS)[number];

/** `GET …/dashboard`. Una cifra es `null` si el rol o los módulos no la alcanzan. */
export interface DashboardDto {
  /**
   * Las anuladas se excluyen. Con IVA. `previousTotal` es el mismo día de la
   * semana pasada hasta esta hora.
   */
  salesToday: (TradeTotal & { count: number }) | null;
  /** Productos activos con stock registrado en el local, en el mínimo o por debajo. */
  lowStock: number | null;
  /** Sin contar las canceladas ni las inasistencias. */
  appointmentsToday: number | null;
  /** De todo el negocio: la deuda no es de un local. */
  creditOwed: number | null;
}

/** `GET …/dashboard/trade`. Requiere `reports.view`. */
export interface TradeQuery {
  days: TradeDays;
  /** Por defecto por día y, en el período más largo, por semana. */
  by?: TradeGroup;
}

/** Montos con IVA. */
export interface TradeTotal {
  total: number;
  /** El período anterior, hasta esta misma hora. */
  previousTotal: number;
}

/** Un día o una semana. Lo de un módulo apagado va en 0. */
export interface TradeBucket {
  from: IsoDate;
  to: IsoDate;
  sales: number;
  salesCount: number;
  /** El mismo tramo, 7 días antes; lo que aún no termina, hasta esta hora. */
  previousSales: number;
  purchases: number;
  purchasesCount: number;
}

export interface TopItem {
  itemId: Uuid;
  name: string;
  /** En unidad base. */
  quantity: number;
  /** `null` en un servicio. */
  unit: ProductUnit | null;
  total: number;
}

export interface TradeDto {
  /** `null` sin el módulo de caja. */
  sales: (TradeTotal & { count: number }) | null;
  /** Recepciones confirmadas; `null` sin el módulo de inventario. */
  purchases: (TradeTotal & { count: number }) | null;
  /** Del más antiguo al más reciente, sin saltos. */
  buckets: TradeBucket[];
  /** Los que más vendieron en monto, de mayor a menor. */
  topItems: TopItem[];
}
