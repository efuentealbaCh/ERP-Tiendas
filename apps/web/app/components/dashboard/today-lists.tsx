import type {
  AppointmentDto,
  Page,
  SalesPageDto,
  StockRowDto,
} from '@app/types';
import { can, formatClp, formatQuantity } from '@app/utils';
import { Link, type LinkProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { StockWarning } from '@/components/inventory/stock-level';
import { SaleLines } from '@/components/pos/sale-lines';
import { ResourceView } from '@/components/shared/feedback';
import { Skeleton } from '@/components/ui/skeleton';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { formatTime, todayIn } from '@/lib/dates';
import { accessTo, sectionOf, type NavItem } from '@/lib/navigation';

const ROWS = 5;

interface ListRow {
  key: string;
  lead?: string;
  title: ReactNode;
  detail?: string;
  value?: ReactNode;
}

type Target = Pick<LinkProps, 'to' | 'search'>;

/** Una lista corta del día: el título y cada fila llevan a su sección. */
function TodayList({
  path,
  title,
  empty,
  target,
  load,
}: {
  path: string;
  title: string;
  empty: string;
  target: Target;
  load: () => Promise<ListRow[]>;
}) {
  const rows = useResource(`${path}|${title}`, load, { cache: true });
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] content-start gap-2">
      <h2 className="font-semibold">{title}</h2>
      <ResourceView
        resource={rows}
        loading={
          <div role="status" className="grid gap-5 py-3">
            <span className="sr-only">Cargando: {title}</span>
            {[1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-4" />
            ))}
          </div>
        }
      >
        {(data) =>
          data.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">{empty}</p>
          ) : (
            <ul className="-mx-2 grid grid-cols-[minmax(0,1fr)]">
              {data.map(({ key, lead, title: name, detail, value }) => (
                <li key={key}>
                  <Link
                    {...target}
                    className="focus-ring flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                  >
                    {lead && (
                      <span className="shrink-0 text-muted-foreground tabular-nums">
                        {lead}
                      </span>
                    )}
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate font-medium">{name}</span>
                      {detail && (
                        <span className="truncate text-xs text-muted-foreground">
                          {detail}
                        </span>
                      )}
                    </span>
                    {value && (
                      <span className="flex shrink-0 items-center gap-2 font-medium tabular-nums">
                        {value}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </ResourceView>
    </section>
  );
}

/** Lo que cada rol atiende hoy: citas que vienen, ventas y qué reponer. */
export function TodayLists({
  storePath,
  timeZone,
}: {
  /** `…/stores/:storeId` */
  storePath: string;
  timeZone: string;
}) {
  const {
    membership: { roles },
    enabledModules,
  } = useBusiness();
  const opens = (to: NavItem['to']) => {
    const section = sectionOf(to);
    return section && accessTo(section, roles, enabledModules) === 'allowed';
  };
  const appointments = opens('/agenda') && can(roles, 'agenda.manage');
  const sales = opens('/caja');
  const stock = opens('/inventario');
  if (!appointments && !sales && !stock) return null;
  return (
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {appointments && (
          <TodayList
            path={`${storePath}/appointments`}
            title="Próximas citas de hoy"
            empty="No quedan citas para hoy."
            target={{ to: '/agenda' }}
            load={async () => {
              const list = await api.request<AppointmentDto[]>(
                `${storePath}/appointments`,
                { query: { from: todayIn(timeZone), days: 1 } },
              );
              return list
                .filter(
                  ({ status, endsAt }) =>
                    ['booked', 'confirmed', 'checked_in'].includes(status) &&
                    Date.parse(endsAt) > Date.now(),
                )
                .slice(0, ROWS)
                .map(({ id, startsAt, customer, service }) => ({
                  key: id,
                  lead: formatTime(startsAt, timeZone),
                  title: customer.name,
                  detail: service.name,
                }));
            }}
          />
        )}
        {sales && (
          <TodayList
            path={`${storePath}/sales`}
            title="Últimas ventas de hoy"
            empty="Todavía no hay ventas hoy."
            target={{ to: '/caja', search: { ver: 'ventas' } }}
            load={async () => {
              const { items } = await api.request<SalesPageDto>(
                `${storePath}/sales`,
                { query: { limit: ROWS } },
              );
              return items.map((sale) => ({
                key: sale.id,
                lead: formatTime(sale.soldAt, timeZone),
                title: <SaleLines sale={sale} />,
                value:
                  sale.status === 'voided' ? 'Anulada' : formatClp(sale.total),
              }));
            }}
          />
        )}
        {stock && (
          <TodayList
            path={`${storePath}/inventory`}
            title="Por reponer"
            empty="Todo está sobre su mínimo."
            target={{ to: '/inventario', search: { estado: 'bajo' } }}
            load={async () => {
              const { items } = await api.request<Page<StockRowDto>>(
                `${storePath}/inventory`,
                { query: { status: 'low', limit: ROWS } },
              );
              return items.map((row) => ({
                key: row.itemId,
                title: row.name,
                value: (
                  <>
                    <StockWarning status={row.status} />
                    {row.status !== 'out' &&
                      formatQuantity(row.quantity ?? 0, row.unit)}
                  </>
                ),
              }));
            }}
          />
        )}
      </div>
    </div>
  );
}
