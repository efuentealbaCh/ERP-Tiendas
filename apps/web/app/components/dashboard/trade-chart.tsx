import type { TradeBucket } from '@app/types';
import { formatClp } from '@app/utils';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useWidth } from '@/hooks/use-width';
import {
  axisTicks,
  formatBucket,
  formatCompactClp,
  formatShortDay,
} from '@/lib/trade';

export type SeriesKey = 'sales' | 'purchases';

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

const HEIGHT = 240;
const TOP = 8;
const BASELINE = HEIGHT - 26;
const LEFT = 60;
const RIGHT = 14;
const LABEL_SPACE = 56;
const TOOLTIP_WIDTH = 164;

/** Columna con las esquinas redondeadas solo arriba. */
function columnPath(x: number, width: number, height: number): string {
  const radius = Math.min(4, width / 2, height);
  const top = BASELINE - height;
  return `M${x},${BASELINE}V${top + radius}q0,${-radius} ${radius},${-radius}h${width - 2 * radius}q${radius},0 ${radius},${radius}V${BASELINE}Z`;
}

function Tooltip({
  bucket,
  series,
  center,
  width,
}: {
  bucket: TradeBucket;
  series: readonly SeriesKey[];
  center: number;
  width: number;
}) {
  // Al costado de la columna, sin taparla; del lado donde cabe.
  const right = center + 16;
  const x =
    right + TOOLTIP_WIDTH <= width
      ? right
      : Math.max(0, center - 16 - TOOLTIP_WIDTH);
  return (
    <g transform={`translate(${x},${TOP})`} className="pointer-events-none">
      <rect
        width={TOOLTIP_WIDTH}
        height={30 + series.length * 20}
        rx={8}
        className="fill-popover stroke-border"
      />
      <text x={12} y={20} className="fill-muted-foreground text-xs">
        {formatBucket(bucket)}
      </text>
      {series.map((key, index) => {
        const y = 40 + index * 20;
        return (
          <g key={key}>
            <line
              x1={12}
              x2={22}
              y1={y - 4}
              y2={y - 4}
              strokeWidth={2}
              className={SERIES[key].stroke}
            />
            <text x={28} y={y} className="fill-foreground text-xs">
              <tspan className="font-semibold">{formatClp(bucket[key])}</tspan>{' '}
              <tspan className="fill-muted-foreground">
                {SERIES[key].label.toLowerCase()}
              </tspan>
            </text>
          </g>
        );
      })}
    </g>
  );
}

/**
 * Columnas de ventas y compras por tramo. Con el puntero o las flechas se lee
 * cada tramo. La leyenda y la tabla van fuera, en `TradePanel`.
 */
export function TradeChart({
  buckets,
  series,
}: {
  buckets: readonly TradeBucket[];
  series: readonly SeriesKey[];
}) {
  const { ref, width } = useWidth();
  const [selected, setSelected] = useState<number | null>(null);
  const last = buckets.length - 1;
  const active = selected === null ? null : Math.min(selected, last);

  const ticks = axisTicks(
    Math.max(...buckets.flatMap((b) => series.map((key) => b[key]))),
  );
  const max = ticks.at(-1)!;
  const heightOf = (amount: number) => (amount / max) * (BASELINE - TOP);

  const band = Math.max(0, width - LEFT - RIGHT) / buckets.length;
  const gap = band < 14 ? 1 : 2;
  const column = Math.max(
    2,
    Math.min(24, (band * 0.76 - gap * (series.length - 1)) / series.length),
  );
  const group = column * series.length + gap * (series.length - 1);
  const centerOf = (index: number) => LEFT + band * (index + 0.5);
  const labelEvery = Math.max(1, Math.ceil(LABEL_SPACE / band));

  function point(event: PointerEvent<SVGSVGElement>) {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const index = Math.floor((x - LEFT) / band);
    setSelected(index >= 0 && index <= last ? index : null);
  }

  function move(event: KeyboardEvent) {
    const from = active ?? last;
    const target = {
      ArrowLeft: from - 1,
      ArrowRight: from + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (event.key === 'Escape') setSelected(null);
    if (target === undefined) return;
    event.preventDefault();
    setSelected(Math.max(0, Math.min(last, target)));
  }

  const current = buckets[active ?? last]!;
  return (
    <div ref={ref} className="h-60">
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="slider"
          tabIndex={0}
          aria-label="Valores por fecha"
          aria-valuemin={1}
          aria-valuemax={buckets.length}
          aria-valuenow={(active ?? last) + 1}
          aria-valuetext={`${formatBucket(current)}: ${series
            .map(
              (key) =>
                `${SERIES[key].label.toLowerCase()} ${formatClp(current[key])}`,
            )
            .join(', ')}`}
          className="block touch-pan-y rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setSelected(null)}
          onKeyDown={move}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) {
              setSelected((index) => index ?? last);
            }
          }}
          onBlur={() => setSelected(null)}
        >
          {ticks.map((tick) => {
            const y = BASELINE - heightOf(tick);
            return (
              <g key={tick}>
                <line
                  x1={LEFT}
                  x2={width - RIGHT}
                  y1={y}
                  y2={y}
                  className="stroke-border"
                />
                <text
                  x={LEFT - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-muted-foreground text-xs tabular-nums"
                >
                  {formatCompactClp(tick)}
                </text>
              </g>
            );
          })}
          {active !== null && (
            <rect
              x={LEFT + band * active}
              y={TOP}
              width={band}
              height={BASELINE - TOP}
              className="fill-foreground/5"
            />
          )}
          {buckets.map((bucket, index) => (
            <g key={bucket.from}>
              {series.map((key, position) =>
                bucket[key] > 0 ? (
                  <path
                    key={key}
                    d={columnPath(
                      centerOf(index) - group / 2 + position * (column + gap),
                      column,
                      Math.max(1, heightOf(bucket[key])),
                    )}
                    className={SERIES[key].fill}
                  />
                ) : null,
              )}
              {(last - index) % labelEvery === 0 &&
                centerOf(index) >= LEFT + 12 && (
                  <text
                    x={centerOf(index)}
                    y={HEIGHT - 6}
                    textAnchor="middle"
                    className="fill-muted-foreground text-xs"
                  >
                    {formatShortDay(bucket.to)}
                  </text>
                )}
            </g>
          ))}
          {active !== null && (
            <Tooltip
              bucket={current}
              series={series}
              center={centerOf(active)}
              width={width}
            />
          )}
        </svg>
      )}
    </div>
  );
}
