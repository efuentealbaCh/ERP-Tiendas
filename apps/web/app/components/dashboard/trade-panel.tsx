import {
  TRADE_DAYS,
  type TradeDays,
  type TradeDto,
  type TradeTotal,
} from '@app/types';
import { formatClp } from '@app/utils';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { ErrorState } from '@/components/shared/feedback';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import {
  describeChange,
  describeSold,
  formatBucket,
  formatCount,
  TRADE_PERIOD_LABELS,
} from '@/lib/trade';
import { cn } from '@/lib/utils';
import { SERIES, TradeChart, type SeriesKey } from './trade-chart';

/** Total de una serie. Con su color, también es la leyenda del gráfico. */
function SeriesTotal({
  series,
  amount,
  days,
  detail,
}: {
  series: SeriesKey;
  amount: TradeTotal;
  days: TradeDays;
  detail?: string;
}) {
  const { trend, text } = describeChange(amount, days);
  const Arrow = { up: ArrowUp, down: ArrowDown, same: null }[trend];
  return (
    <div className="grid content-start gap-1">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <svg aria-hidden width={10} height={10}>
          <rect width={10} height={10} rx={3} className={SERIES[series].fill} />
        </svg>
        {SERIES[series].label}
      </span>
      <span className="text-3xl font-semibold tracking-tight">
        {formatClp(amount.total)}
      </span>
      <span className="flex items-start gap-1 text-sm text-muted-foreground">
        {Arrow && <Arrow aria-hidden className="mt-0.5 size-4 shrink-0" />}
        {text}
      </span>
      {detail && (
        <span className="text-sm text-muted-foreground">{detail}</span>
      )}
    </div>
  );
}

function TradeTable({
  buckets,
  series,
}: {
  buckets: TradeDto['buckets'];
  series: readonly SeriesKey[];
}) {
  return (
    <details>
      <summary className="w-fit cursor-pointer rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
        Ver en tabla
      </summary>
      <Table className="mt-3">
        <TableHeader>
          <TableRow className="border-0">
            <TableHead>Fecha</TableHead>
            {series.map((key) => (
              <TableHead key={key} className="text-right">
                {SERIES[key].label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {buckets.toReversed().map((bucket) => (
            <TableRow key={bucket.from} className="border-0">
              <TableCell>{formatBucket(bucket)}</TableCell>
              {series.map((key) => (
                <TableCell key={key} className="text-right tabular-nums">
                  {formatClp(bucket[key])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  );
}

function TopItems({ items }: { items: TradeDto['topItems'] }) {
  const max = items[0]?.total ?? 0;
  return (
    <Card>
      <CardContent className="grid gap-5">
        <h3 className="font-semibold">Lo más vendido</h3>
        <ol className="grid gap-4">
          {items.map((item) => (
            <li key={item.itemId} className="grid gap-1.5">
              <div className="flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0 font-medium break-words">
                  {item.name}
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatClp(item.total)}
                </span>
              </div>
              <svg aria-hidden width="100%" height={6}>
                <rect
                  width={`${(item.total / max) * 100}%`}
                  height={6}
                  rx={3}
                  className="fill-chart-sales"
                />
              </svg>
              <span className="text-xs text-muted-foreground">
                {describeSold(item)}
              </span>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function TradeContent({ trade, days }: { trade: TradeDto; days: TradeDays }) {
  const { sales, purchases, buckets, topItems } = trade;
  const series: SeriesKey[] = [
    ...(sales ? (['sales'] as const) : []),
    ...(purchases ? (['purchases'] as const) : []),
  ];
  const empty = buckets.every((b) => b.sales === 0 && b.purchases === 0);
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] items-start gap-4',
        topItems.length > 0 && 'xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]',
      )}
    >
      <Card>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <div className="flex flex-wrap gap-x-6 gap-y-5 2xl:gap-x-12">
            {sales && (
              <SeriesTotal
                series="sales"
                amount={sales}
                days={days}
                detail={
                  sales.count > 0
                    ? `${formatCount(sales.count)} ventas de ${formatClp(Math.round(sales.total / sales.count))} en promedio`
                    : undefined
                }
              />
            )}
            {purchases && (
              <SeriesTotal series="purchases" amount={purchases} days={days} />
            )}
          </div>
          {empty ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              Este local no tiene movimientos en el período.
            </p>
          ) : (
            <>
              <TradeChart buckets={buckets} series={series} />
              <TradeTable buckets={buckets} series={series} />
            </>
          )}
        </CardContent>
      </Card>
      {topItems.length > 0 && <TopItems items={topItems} />}
    </div>
  );
}

/** Ventas y compras de un local. Se monta con `key` por local. */
export function TradePanel({ path, title }: { path: string; title: string }) {
  const [days, setDays] = useState<TradeDays>(28);
  const { data, error, reload } = useResource(`${path}|${days}`, async () => ({
    days,
    trade: await api.request<TradeDto>(`${path}/trade`, { query: { days } }),
  }));
  // Al cambiar de período se conserva lo anterior hasta que llega lo nuevo.
  const [shown, setShown] = useState(data);
  if (data !== null && data !== shown) setShown(data);

  return (
    <section aria-labelledby="ventas-y-compras" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="ventas-y-compras" className="text-lg font-semibold">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">
            Valores con IVA incluido.
          </p>
        </div>
        <select
          aria-label="Período"
          className="h-9 rounded-md border border-input bg-card px-3 text-base focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:text-sm"
          value={days}
          onChange={(event) => {
            const chosen = TRADE_DAYS.find(
              (option) => String(option) === event.target.value,
            );
            if (chosen) setDays(chosen);
          }}
        >
          {TRADE_DAYS.map((option) => (
            <option key={option} value={option}>
              {TRADE_PERIOD_LABELS[option]}
            </option>
          ))}
        </select>
      </div>
      {error !== null && (
        <ErrorState error={error} onRetry={() => void reload()} />
      )}
      {shown ? (
        <div
          aria-busy={data === null && error === null}
          className="transition-opacity duration-150 aria-busy:opacity-60"
        >
          <TradeContent {...shown} />
        </div>
      ) : (
        error === null && (
          <div
            role="status"
            aria-label="Cargando ventas y compras"
            className="h-120 rounded-xl bg-muted"
          />
        )
      )}
    </section>
  );
}
