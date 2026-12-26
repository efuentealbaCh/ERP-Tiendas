import type { TradeDays, TradeDto, TradeTotal } from '@app/types';
import { formatClp } from '@app/utils';
import { Link } from '@tanstack/react-router';
import { Table2 } from 'lucide-react';
import { ErrorState } from '@/components/shared/feedback';
import { ItemMenu } from '@/components/shared/item-menu';
import { Segmented } from '@/components/shared/filters';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useItemActions } from '@/hooks/use-item-actions';
import { useTrade } from '@/hooks/use-trade';
import {
  averageOf,
  describeCount,
  describeSold,
  parseTradeDays,
  PREVIOUS_LABELS,
  SERIES,
  TRADE_PERIODS,
  type SeriesKey,
} from '@/lib/trade';
import { cn } from '@/lib/utils';
import { Change } from './change';
import { TradeChart } from './trade-chart';

/** Total de una serie. Con su color, también es la leyenda del gráfico. */
function SeriesTotal({
  series,
  amount: { total, previousTotal, count },
}: {
  series: SeriesKey;
  amount: TradeTotal & { count: number };
}) {
  const average = averageOf(total, count);
  return (
    <div className="grid content-start gap-1">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <svg aria-hidden width={10} height={10}>
          <rect width={10} height={10} rx={3} className={SERIES[series].fill} />
        </svg>
        {SERIES[series].label}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-3xl font-semibold tracking-tight tabular-nums">
          {formatClp(total)}
        </span>
        <Change
          total={total}
          previous={previousTotal}
          good={series === 'sales' ? 'up' : undefined}
        />
      </span>
      {average !== null && (
        <span className="text-sm text-muted-foreground tabular-nums">
          {describeCount(count, series)}, {formatClp(average)} en promedio
        </span>
      )}
    </div>
  );
}

function TopItems({ items }: { items: TradeDto['topItems'] }) {
  const max = items[0]?.total ?? 0;
  const { catalogItem } = useItemActions();
  return (
    <section aria-labelledby="mas-vendido" className="grid gap-5">
      <h3 id="mas-vendido" className="font-semibold">
        Lo más vendido
      </h3>
      <ol className="grid gap-4">
        {items.map((item) => (
          <ItemMenu
            key={item.itemId}
            actions={catalogItem({ id: item.itemId })}
          >
            <li className="-mx-2 -my-1.5 grid gap-1.5 rounded-lg px-2 py-1.5 text-sm data-[state=open]:bg-muted">
              <div className="flex items-start justify-between gap-3">
                <Link
                  to="/catalogo/$itemId"
                  params={{ itemId: item.itemId }}
                  className="focus-ring min-w-0 rounded-sm font-medium wrap-anywhere hover:text-primary"
                >
                  {item.name}
                </Link>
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
          </ItemMenu>
        ))}
      </ol>
    </section>
  );
}

function TradeContent({ trade }: { trade: TradeDto }) {
  const { sales, purchases, buckets, topItems } = trade;
  const series: SeriesKey[] = [
    ...(sales ? (['sales'] as const) : []),
    ...(purchases ? (['purchases'] as const) : []),
  ];
  const empty = buckets.every((b) => b.sales === 0 && b.purchases === 0);
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-10',
        topItems.length > 0 && 'xl:grid-cols-[minmax(0,1fr)_18rem]',
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          {sales && <SeriesTotal series="sales" amount={sales} />}
          {purchases && <SeriesTotal series="purchases" amount={purchases} />}
        </div>
        {empty ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            Este local no tiene movimientos en el período.
          </p>
        ) : (
          <TradeChart buckets={buckets} series={series} />
        )}
      </div>
      {topItems.length > 0 && <TopItems items={topItems} />}
    </div>
  );
}

/** Ventas y compras de un local. Se monta con `key` por local. */
export function TradePanel({
  path,
  title,
  days,
  onDays,
}: {
  /** `…/stores/:storeId/dashboard` */
  path: string;
  title: string;
  days: TradeDays;
  onDays: (days: TradeDays) => void;
}) {
  const { shown, busy, error, reload } = useTrade(path, { days });

  return (
    <section
      aria-labelledby="ventas-y-compras"
      className="grid grid-cols-[minmax(0,1fr)] gap-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="ventas-y-compras" className="text-lg font-semibold">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">
            Con IVA. Se compara con {PREVIOUS_LABELS[shown?.query.days ?? days]}
            .
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Período"
            name="periodo"
            value={days}
            onChange={onDays}
            options={TRADE_PERIODS}
          />
          <Button asChild variant="outline">
            <Link
              to="/inicio/ventas-y-compras"
              search={{ dias: parseTradeDays(days) }}
            >
              <Table2 aria-hidden />
              Ver detalle
            </Link>
          </Button>
        </div>
      </div>
      {error !== null && (
        <ErrorState error={error} onRetry={() => void reload()} />
      )}
      {shown ? (
        <div
          aria-busy={busy}
          className="transition-opacity duration-150 aria-busy:opacity-60"
        >
          <TradeContent trade={shown.trade} />
        </div>
      ) : (
        error === null && (
          <div
            role="status"
            aria-label="Cargando ventas y compras"
            className="grid gap-6"
          >
            <Skeleton className="h-22 w-full" />
            <Skeleton className="h-60 w-full" />
          </div>
        )
      )}
    </section>
  );
}
