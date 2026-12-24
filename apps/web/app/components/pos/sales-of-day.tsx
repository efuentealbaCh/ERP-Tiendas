import type { IsoDate, SaleDto, SalesPageDto } from '@app/types';
import { formatClp, formatQuantity } from '@app/utils';
import { ChevronLeft, ChevronRight, PanelRight, Receipt } from 'lucide-react';
import { useState } from 'react';
import { SaleLines } from '@/components/pos/sale-lines';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import { Modal } from '@/components/shared/modal';
import { Stat, Stats } from '@/components/shared/stat-card';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { usePaged } from '@/hooks/use-paged';
import { api } from '@/lib/api';
import { addDays, formatLongDay, formatTime } from '@/lib/dates';
import { copyAction } from '@/lib/item-actions';
import { formatCount } from '@/lib/trade';
import { cn } from '@/lib/utils';

/** Las ventas de un día del local, con su total. */
export function SalesOfDay({
  path,
  day,
  today,
  timeZone,
  onDay,
}: {
  /** `…/stores/:storeId/sales` */
  path: string;
  day: IsoDate;
  today: IsoDate;
  timeZone: string;
  onDay: (day: IsoDate) => void;
}) {
  const [open, setOpen] = useState<SaleDto | null>(null);
  const sales = usePaged(path, day, (cursor) =>
    api.request<SalesPageDto>(path, { query: { date: day, cursor } }),
  );
  const { first } = sales;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex items-center gap-1">
        <h2 className="mr-auto text-lg font-semibold">{formatLongDay(day)}</h2>
        {day !== today && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onDay(today)}
          >
            Hoy
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Día anterior"
          onClick={() => onDay(addDays(day, -1))}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Día siguiente"
          disabled={day >= today}
          onClick={() => onDay(addDays(day, 1))}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      <PagedView
        list={sales}
        loading={<ListSkeleton label="Cargando las ventas…" />}
      >
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState icon={Receipt} title="No hay ventas este día" />
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
              {first && first.count > 0 && (
                <Stats label="Resumen del día">
                  <Stat label="Vendido" value={formatClp(first.total)} />
                  <Stat label="Ventas" value={formatCount(first.count)} />
                  <Stat
                    label="Promedio por venta"
                    value={formatClp(Math.round(first.total / first.count))}
                  />
                  {first.voided > 0 && (
                    <Stat label="Anuladas" value={formatCount(first.voided)} />
                  )}
                </Stats>
              )}
              <DataTable
                caption="Ventas del día, de la más reciente a la más antigua"
                rows={rows}
                rowKey={(sale) => sale.id}
                selected={open?.id}
                menu={{
                  label: (sale) =>
                    `Acciones de la venta de las ${formatTime(sale.soldAt, timeZone)}`,
                  from: 'md',
                  actions: (sale) => [
                    {
                      label: 'Ver detalle',
                      icon: PanelRight,
                      onSelect: () => setOpen(sale),
                    },
                    copyAction('el total', formatClp(sale.total)),
                  ],
                }}
                columns={[
                  {
                    header: 'Hora',
                    className: 'tabular-nums text-muted-foreground',
                    cell: (sale) => (
                      <time dateTime={sale.soldAt}>
                        {formatTime(sale.soldAt, timeZone)}
                      </time>
                    ),
                  },
                  {
                    header: 'Venta',
                    className: 'w-full',
                    cell: (sale) => (
                      <div className="grid gap-0.5">
                        <button
                          type="button"
                          data-row-action
                          className={cn(
                            ROW_ACTION,
                            'line-clamp-2 cursor-pointer @xl:line-clamp-1 wrap-anywhere',
                          )}
                          onClick={() => setOpen(sale)}
                        >
                          <SaleLines sale={sale} />
                        </button>
                        {sale.customerName && (
                          <span className="text-xs text-muted-foreground">
                            {sale.customerName}
                          </span>
                        )}
                      </div>
                    ),
                  },
                  {
                    header: 'Total',
                    numeric: true,
                    className: 'whitespace-nowrap',
                    cell: (sale) => <SaleTotal sale={sale} />,
                  },
                ]}
              />
            </div>
          )
        }
      </PagedView>
      {open && (
        <Modal
          place="side"
          title={`Venta de las ${formatTime(open.soldAt, timeZone)}`}
          description={open.customerName ?? 'Sin cliente'}
          onClose={() => setOpen(null)}
        >
          {open.status === 'voided' && (
            <StatusBadge tone="danger">Anulada: no suma al día</StatusBadge>
          )}
          <ul className="grid gap-3.5 text-sm">
            {open.lines.map((line) => (
              <li
                key={line.id}
                className="flex items-start justify-between gap-4"
              >
                <span className="grid min-w-0">
                  <span className="font-medium wrap-anywhere">{line.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatQuantity(line.quantity, line.unit ?? 'unit')} a{' '}
                    {formatClp(line.unitPrice)}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatClp(line.total)}
                </span>
              </li>
            ))}
          </ul>
          <p className="flex items-baseline justify-between pt-2 font-semibold tabular-nums">
            Total
            <span
              className={cn(
                'text-2xl tracking-tight',
                open.status === 'voided' &&
                  'text-muted-foreground line-through',
              )}
            >
              {formatClp(open.total)}
            </span>
          </p>
        </Modal>
      )}
    </div>
  );
}

function SaleTotal({ sale }: { sale: SaleDto }) {
  if (sale.status !== 'voided') {
    return <span className="font-medium">{formatClp(sale.total)}</span>;
  }
  return (
    <span className="grid justify-items-end gap-0.5">
      <span className="text-muted-foreground line-through">
        {formatClp(sale.total)}
      </span>
      <StatusBadge tone="danger">Anulada</StatusBadge>
    </span>
  );
}
