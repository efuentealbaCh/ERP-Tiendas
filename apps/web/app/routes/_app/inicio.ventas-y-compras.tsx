import type { IsoDate, TradeDays, TradeDto, TradeGroup } from '@app/types';
import { can, formatClp } from '@app/utils';
import {
  createFileRoute,
  Link,
  linkOptions,
  Navigate,
} from '@tanstack/react-router';
import { ChartColumn } from 'lucide-react';
import { Change } from '@/components/dashboard/change';
import {
  DataTable,
  ROW_ACTION,
  type Column,
  type Sort,
} from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState, ListSkeleton } from '@/components/shared/feedback';
import { Segmented, Toolbar } from '@/components/shared/filters';
import { PageHeader } from '@/components/shared/page-header';
import { useTrade } from '@/hooks/use-trade';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { copyAction, openActions } from '@/lib/item-actions';
import { todayIn } from '@/lib/dates';
import {
  averageOf,
  DEFAULT_TRADE_DAYS,
  describeCount,
  formatBucket,
  formatCount,
  formatShortDay,
  parseTradeDays,
  parseTradeSort,
  sortBuckets,
  TRADE_PERIODS,
  tradeTitle,
  type TradeSort,
} from '@/lib/trade';
import { cn } from '@/lib/utils';

interface Search {
  dias?: TradeDays;
  por?: 'semana';
  /** Sin valor, de la fecha más reciente a la más antigua. */
  orden?: TradeSort;
  sentido?: 'asc';
}

export const Route = createFileRoute('/_app/inicio/ventas-y-compras')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    dias: parseTradeDays(search.dias),
    por: search.por === 'semana' ? 'semana' : undefined,
    orden: parseTradeSort(search.orden),
    sentido: search.sentido === 'asc' ? 'asc' : undefined,
  }),
  component: TradePage,
});

type Bucket = TradeDto['buckets'][number];

const NOTHING = <span className="text-muted-foreground">–</span>;

/** Un monto; en cero queda en segundo plano. */
const amount = (value: number) => (
  <span className={cn(value === 0 && 'text-muted-foreground')}>
    {formatClp(value)}
  </span>
);

const SalesChange = ({ bucket }: { bucket: Bucket }) => (
  <Change
    total={bucket.sales}
    previous={bucket.previousSales}
    good="up"
    plain
  />
);

function TradeTable({
  trade: { sales, purchases, buckets },
  today,
  sort,
  linkToSales,
}: {
  trade: TradeDto;
  today: IsoDate;
  sort: Omit<Sort, 'by'> & { by: TradeSort };
  /** Un día con ventas las abre en la caja. */
  linkToSales: boolean;
}) {
  const main = sales ? 'sales' : 'purchases';
  const max = Math.max(1, ...buckets.map((bucket) => bucket[main]));
  const average = sales && averageOf(sales.total, sales.count);
  const dateOf = (bucket: Bucket) =>
    bucket.from === today
      ? `hoy, ${formatShortDay(today)}`
      : formatBucket(bucket);

  const hasSales = (bucket: Bucket) =>
    linkToSales && bucket.from === bucket.to && bucket.salesCount > 0;
  const salesOf = (bucket: Bucket) =>
    linkOptions({
      to: '/caja',
      search: {
        ver: 'ventas',
        dia: bucket.to === today ? undefined : bucket.to,
      },
    });

  const columns: Column<Bucket>[] = [
    {
      header: 'Fecha',
      sort: 'fecha',
      total: 'Total',
      className: '@xl:whitespace-nowrap',
      cell: (bucket) => (
        <div className="grid gap-0.5">
          {hasSales(bucket) ? (
            <Link {...salesOf(bucket)} data-row-action className={ROW_ACTION}>
              {dateOf(bucket)}
            </Link>
          ) : (
            <span className="font-medium">{dateOf(bucket)}</span>
          )}
          {sales && (
            <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground @xl:hidden">
              {describeCount(bucket.salesCount, 'sales')}
              <SalesChange bucket={bucket} />
            </span>
          )}
        </div>
      ),
    },
    {
      header: 'Proporción',
      hideHeader: true,
      from: 'lg',
      className: 'w-full',
      cell: (bucket) => (
        <svg aria-hidden width="100%" height={8} className="block min-w-24">
          <rect
            width={`${(bucket[main] / max) * 100}%`}
            height={8}
            rx={3}
            className={sales ? 'fill-chart-sales' : 'fill-chart-purchases'}
          />
        </svg>
      ),
    },
  ];
  if (sales) {
    columns.push(
      {
        header: 'Ventas',
        sort: 'ventas',
        numeric: true,
        total: formatClp(sales.total),
        cell: (bucket) => amount(bucket.sales),
      },
      {
        header: 'Frente a 7 días antes',
        sort: 'cambio',
        numeric: true,
        from: 'md',
        cell: (bucket) =>
          bucket.previousSales > 0 ? <SalesChange bucket={bucket} /> : NOTHING,
      },
      {
        header: 'N.º de ventas',
        sort: 'cantidad',
        numeric: true,
        from: 'md',
        total: formatCount(sales.count),
        cell: (bucket) =>
          bucket.salesCount > 0 ? formatCount(bucket.salesCount) : NOTHING,
      },
      {
        header: 'Promedio',
        sort: 'promedio',
        numeric: true,
        from: 'lg',
        total: average === null ? undefined : formatClp(average),
        cell: (bucket) => {
          const each = averageOf(bucket.sales, bucket.salesCount);
          return each === null ? NOTHING : formatClp(each);
        },
      },
    );
  }
  if (purchases) {
    columns.push({
      header: 'Compras',
      sort: 'compras',
      numeric: true,
      total: formatClp(purchases.total),
      cell: (bucket) => amount(bucket.purchases),
    });
  }
  if (sales && purchases) {
    columns.push({
      header: 'Diferencia',
      sort: 'diferencia',
      numeric: true,
      from: 'lg',
      total: formatClp(sales.total - purchases.total),
      cell: (bucket) => amount(bucket.sales - bucket.purchases),
    });
  }

  return (
    <DataTable
      caption="Ventas y compras del período"
      rows={sortBuckets(buckets, sort.by, sort.ascending)}
      rowKey={(bucket) => bucket.from}
      columns={columns}
      sort={sort}
      menu={{
        label: (bucket) => `Acciones de ${dateOf(bucket)}`,
        from: 'lg',
        actions: (bucket) => [
          ...(hasSales(bucket)
            ? openActions('Ver las ventas del día', salesOf(bucket))
            : []),
          copyAction('las ventas', sales && formatClp(bucket.sales)),
          copyAction('las compras', purchases && formatClp(bucket.purchases)),
        ],
      }}
    />
  );
}

function TradePage() {
  const { membership, enabledModules, store } = useBusiness();
  const title = tradeTitle(enabledModules);
  if (!store || title === null || !can(membership.roles, 'reports.view')) {
    return <Navigate to="/inicio" replace />;
  }
  return (
    <TradeReport
      key={store.id}
      title={title}
      today={todayIn(store.timezone)}
      path={businessPath(
        membership.businessId,
        `/stores/${encodeURIComponent(store.id)}/dashboard`,
      )}
      linkToSales={
        enabledModules.includes('pos') && can(membership.roles, 'pos.sell')
      }
    />
  );
}

function TradeReport({
  title,
  today,
  path,
  linkToSales,
}: {
  title: string;
  today: IsoDate;
  path: string;
  linkToSales: boolean;
}) {
  const { dias, por, orden = 'fecha', sentido } = Route.useSearch();
  const navigate = Route.useNavigate();
  const days = dias ?? DEFAULT_TRADE_DAYS;
  const by: TradeGroup = por === 'semana' ? 'week' : 'day';
  const { shown, busy, error, reload } = useTrade(path, { days, by });

  const change = (next: Search) =>
    void navigate({
      search: (current) => ({ ...current, ...next }),
      replace: true,
      resetScroll: false,
    });

  /** La columna vigente cambia de sentido; otra parte por su valor más alto. */
  const sortBy = (column: string) => {
    const next = parseTradeSort(column);
    change({
      orden: next === 'fecha' ? undefined : next,
      sentido: next === orden && sentido === undefined ? 'asc' : undefined,
    });
  };

  return (
    <>
      <PageHeader
        parents={[{ label: 'Inicio', link: { to: '/inicio' } }]}
        title={title}
        description={
          by === 'week'
            ? 'Con IVA. Semanas de 7 días, la última termina hoy.'
            : 'Con IVA.'
        }
      />
      <Toolbar>
        <Segmented
          label="Período"
          name="periodo"
          value={days}
          onChange={(value) => change({ dias: parseTradeDays(value) })}
          options={TRADE_PERIODS}
        />
        <Segmented
          label="Agrupar"
          name="agrupar"
          value={by}
          onChange={(value) =>
            change({ por: value === 'week' ? 'semana' : undefined })
          }
          options={[
            { value: 'day', label: 'Por día' },
            { value: 'week', label: 'Por semana' },
          ]}
        />
      </Toolbar>
      {error !== null && (
        <ErrorState error={error} onRetry={() => void reload()} />
      )}
      {shown ? (
        <div
          aria-busy={busy}
          className="min-w-0 transition-opacity duration-150 aria-busy:opacity-60"
        >
          {shown.trade.buckets.every(
            (bucket) => bucket.sales === 0 && bucket.purchases === 0,
          ) ? (
            <EmptyState
              icon={ChartColumn}
              title="Sin movimientos en el período"
            />
          ) : (
            <TradeTable
              trade={shown.trade}
              today={today}
              sort={{
                by: orden,
                ascending: sentido === 'asc',
                onSort: sortBy,
              }}
              linkToSales={linkToSales}
            />
          )}
        </div>
      ) : (
        error === null && <ListSkeleton label="Cargando ventas y compras…" />
      )}
    </>
  );
}
