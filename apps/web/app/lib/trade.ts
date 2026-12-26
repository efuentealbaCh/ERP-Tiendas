/** Cálculos y textos del panel «Ventas y compras». */
import {
  TRADE_DAYS,
  type IsoDate,
  type ModuleKey,
  type TopItem,
  type TradeBucket,
  type TradeDays,
} from '@app/types';
import { formatClp, formatQuantity } from '@app/utils';

const TRADE_PERIOD_LABELS: Record<TradeDays, string> = {
  7: '7 días',
  28: '4 semanas',
  91: '13 semanas',
};

/** Los períodos, para elegir uno con `Segmented`. */
export const TRADE_PERIODS = TRADE_DAYS.map((value) => ({
  value,
  label: TRADE_PERIOD_LABELS[value],
}));

/** Con qué se compara cada período. */
export const PREVIOUS_LABELS: Record<TradeDays, string> = {
  7: 'los 7 días anteriores',
  28: 'las 4 semanas anteriores',
  91: 'las 13 semanas anteriores',
};

export type SeriesKey = 'sales' | 'purchases';

/** El color de cada serie es siempre el mismo, en la leyenda y en las barras. */
export const SERIES: Record<
  SeriesKey,
  { label: string; one: string; many: string; fill: string; stroke: string }
> = {
  sales: {
    label: 'Ventas',
    one: 'venta',
    many: 'ventas',
    fill: 'fill-chart-sales',
    stroke: 'stroke-chart-sales',
  },
  purchases: {
    label: 'Compras',
    one: 'compra',
    many: 'compras',
    fill: 'fill-chart-purchases',
    stroke: 'stroke-chart-purchases',
  },
};

const integer = new Intl.NumberFormat('es-CL');
const oneDecimal = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 });
// Un `IsoDate` ya es un día del local: se escribe sin volver a cambiar de zona.
const shortDay = new Intl.DateTimeFormat('es-CL', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const longDay = new Intl.DateTimeFormat('es-CL', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const plain = (text: string) => text.replaceAll('.', '').replace('-', ' ');

export const formatCount = (count: number) => integer.format(count);

/** `23 dic`. */
export const formatShortDay = (day: IsoDate) =>
  plain(shortDay.format(new Date(day)));

/** Un día (`mié, 23 dic`) o un tramo (`17 dic al 23 dic`). */
export const formatBucket = ({ from, to }: Pick<TradeBucket, 'from' | 'to'>) =>
  from === to
    ? plain(longDay.format(new Date(from)))
    : `${formatShortDay(from)} al ${formatShortDay(to)}`;

/** Para un eje: `$500 mil`, `$1,5 M`. */
export function formatCompactClp(amount: number): string {
  if (amount >= 1_000_000) return `$${oneDecimal.format(amount / 1_000_000)} M`;
  if (amount >= 10_000) return `$${oneDecimal.format(amount / 1000)} mil`;
  return formatClp(amount);
}

/** El cambio entre dos montos, en porcentaje. `null` si antes no hubo nada. */
export function describeChange(
  total: number,
  previous: number,
): { trend: 'up' | 'down' | 'same'; percent: string } | null {
  if (previous === 0) return null;
  const percent = Math.round(((total - previous) / previous) * 100);
  return {
    trend: percent === 0 ? 'same' : percent > 0 ? 'up' : 'down',
    percent: `${formatCount(Math.abs(percent))} %`,
  };
}

/** `51 ventas`, `1 compra`. */
export const describeCount = (count: number, series: SeriesKey) => {
  const { one, many } = SERIES[series];
  return `${formatCount(count)} ${count === 1 ? one : many}`;
};

/** Monto promedio de cada documento; `null` si no hubo. */
export const averageOf = (total: number, count: number) =>
  count > 0 ? Math.round(total / count) : null;

/** Lo que hay para mostrar según los módulos del negocio; `null` si nada. */
export function tradeTitle(modules: readonly ModuleKey[]): string | null {
  const [sales, purchases] = [
    modules.includes('pos'),
    modules.includes('inventory'),
  ];
  if (sales && purchases) return 'Ventas y compras';
  if (sales) return 'Ventas';
  return purchases ? 'Compras' : null;
}

export const DEFAULT_TRADE_DAYS: TradeDays = 28;

/** El período que llega en la dirección; el habitual no se escribe en ella. */
export const parseTradeDays = (value: unknown): TradeDays | undefined =>
  TRADE_DAYS.find((days) => days === value && days !== DEFAULT_TRADE_DAYS);

/** Lo que compara cada columna de la tabla de ventas y compras. */
const TRADE_VALUES = {
  fecha: ({ to }) => Date.parse(to),
  ventas: ({ sales }) => sales,
  cantidad: ({ salesCount }) => salesCount,
  promedio: ({ sales, salesCount }) => averageOf(sales, salesCount),
  cambio: ({ sales, previousSales }) =>
    previousSales > 0 ? sales / previousSales : null,
  compras: ({ purchases }) => purchases,
  diferencia: ({ sales, purchases }) => sales - purchases,
} as const satisfies Record<string, (bucket: TradeBucket) => number | null>;
export type TradeSort = keyof typeof TRADE_VALUES;

export const parseTradeSort = (value: unknown): TradeSort | undefined =>
  typeof value === 'string' && Object.hasOwn(TRADE_VALUES, value)
    ? (value as TradeSort)
    : undefined;

/** Ordena los tramos. Los que no tienen el dato van siempre al final. */
export function sortBuckets(
  buckets: readonly TradeBucket[],
  by: TradeSort,
  ascending: boolean,
): TradeBucket[] {
  const valueOf = TRADE_VALUES[by];
  return buckets.toSorted((a, b) => {
    const [left, right] = [valueOf(a), valueOf(b)];
    if (left === null || right === null) {
      return Number(left === null) - Number(right === null);
    }
    return ascending ? left - right : right - left;
  });
}

/** `312 unidades`, `84,5 kg` o, un servicio, `12 veces`. */
export function describeSold({
  quantity,
  unit,
}: Pick<TopItem, 'quantity' | 'unit'>): string {
  if (unit === null) {
    return `${formatCount(quantity)} ${quantity === 1 ? 'vez' : 'veces'}`;
  }
  if (unit === 'unit') {
    return `${formatCount(quantity)} ${quantity === 1 ? 'unidad' : 'unidades'}`;
  }
  // Con punto de miles: un período largo suma toneladas.
  const text = formatQuantity(quantity, unit);
  return text.replace(/^\d+/, (whole) => formatCount(Number(whole)));
}

/** Marcas del eje desde 0, en pasos de 1, 2 o 5, hasta cubrir `max`. */
export function axisTicks(max: number, target = 4): number[] {
  const rough = Math.max(max, 1) / target;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    magnitude * ([1, 2, 5, 10].find((n) => n * magnitude >= rough) ?? 10),
  );
  const count = Math.ceil(Math.max(max, 1) / step);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}
