/** Cálculos y textos del panel «Ventas y compras». */
import type { IsoDate, TopItem, TradeBucket, TradeDays } from '@app/types';
import { formatClp, formatQuantity } from '@app/utils';

export const TRADE_PERIOD_LABELS: Record<TradeDays, string> = {
  7: '7 días',
  28: '4 semanas',
  91: '13 semanas',
};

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
  { label: string; fill: string; stroke: string }
> = {
  sales: {
    label: 'Ventas',
    fill: 'fill-chart-sales',
    stroke: 'stroke-chart-sales',
  },
  purchases: {
    label: 'Compras',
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

/** Cambio frente a `previous`, para leerlo como una frase. */
export function describeChange(
  { total, previousTotal }: { total: number; previousTotal: number },
  previous: string,
): { trend: 'up' | 'down' | 'same'; text: string } {
  if (previousTotal === 0) {
    return { trend: 'same', text: `Sin datos de ${previous}` };
  }
  const percent = Math.round(((total - previousTotal) / previousTotal) * 100);
  if (percent === 0) return { trend: 'same', text: `Igual que ${previous}` };
  return {
    trend: percent > 0 ? 'up' : 'down',
    text: `${formatCount(Math.abs(percent))} % ${percent > 0 ? 'más' : 'menos'} que ${previous}`,
  };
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
