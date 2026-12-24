import type { DashboardDto, IsoDate, TradeDays } from '@app/types';
import { can, formatClp } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { LayoutDashboard } from 'lucide-react';
import { Change } from '@/components/dashboard/change';
import { TodayLists } from '@/components/dashboard/today-lists';
import { TradePanel } from '@/components/dashboard/trade-panel';
import { EmptyState } from '@/components/shared/empty-state';
import { ResourceView } from '@/components/shared/feedback';
import { PageHeader } from '@/components/shared/page-header';
import { Stat, Stats, StatsSkeleton } from '@/components/shared/stat-card';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { formatLongDay, formatLongWeekday, todayIn } from '@/lib/dates';
import { accessTo, sectionOf, type NavItem } from '@/lib/navigation';
import {
  DEFAULT_TRADE_DAYS,
  describeCount,
  formatCount,
  parseTradeDays,
  tradeTitle,
} from '@/lib/trade';

export const Route = createFileRoute('/_app/inicio/')({
  validateSearch: (search: Record<string, unknown>): { dias?: TradeDays } => ({
    dias: parseTradeDays(search.dias),
  }),
  component: Dashboard,
});

/** Las cifras de hoy que la api entrega para el rol y los módulos. */
function TodayFigures({
  path,
  today,
  alone,
}: {
  path: string;
  today: IsoDate;
  alone: boolean;
}) {
  const { membership, enabledModules, stores } = useBusiness();
  const figures = useResource(path, () => api.request<DashboardDto>(path), {
    cache: true,
  });
  /** Una cifra lleva a su sección solo si la persona puede abrirla. */
  const link = (to: NavItem['to']) => {
    const section = sectionOf(to);
    return section &&
      accessTo(section, membership.roles, enabledModules) === 'allowed'
      ? to
      : undefined;
  };
  return (
    <ResourceView
      resource={figures}
      loading={<StatsSkeleton label="Cargando las cifras" count={4} hint />}
    >
      {(data) => {
        const { salesToday, lowStock, appointmentsToday, creditOwed } = data;
        if (Object.values(data).every((figure) => figure === null)) {
          return alone ? (
            <EmptyState
              icon={LayoutDashboard}
              title="Todavía no hay cifras para tu rol"
              description="Usa el menú para ir a tus secciones."
            />
          ) : null;
        }
        return (
          <Stats label="Indicadores">
            {salesToday && (
              <Stat
                label={
                  salesToday.count > 0
                    ? `${describeCount(salesToday.count, 'sales')} hoy`
                    : 'Ventas de hoy'
                }
                value={formatClp(salesToday.total)}
                badge={
                  <Change
                    total={salesToday.total}
                    previous={salesToday.previousTotal}
                    good="up"
                  />
                }
                // «Iban»: es lo vendido hasta esta misma hora.
                hint={
                  salesToday.previousTotal > 0 &&
                  `El ${formatLongWeekday(today)} pasado iban ${formatClp(salesToday.previousTotal)}`
                }
                to={link('/caja')}
                search={{ ver: 'ventas' }}
              />
            )}
            {appointmentsToday !== null && (
              <Stat
                label="Citas de hoy"
                value={formatCount(appointmentsToday)}
                to={link('/agenda')}
              />
            )}
            {lowStock !== null && (
              <Stat
                label="Productos con poco stock"
                value={formatCount(lowStock)}
                tone={lowStock > 0 ? 'warning' : undefined}
                to={link('/inventario')}
                search={{ estado: 'bajo' }}
              />
            )}
            {creditOwed !== null && (
              <Stat
                label="Fiado por cobrar"
                value={formatClp(creditOwed)}
                hint={
                  // La deuda es del negocio: se aclara si hay más de un local.
                  (stores.length > 1 || membership.storeIds.length > 0) &&
                  'Todos los locales'
                }
                to={link('/clientes')}
                search={{ fiado: 'deben' }}
              />
            )}
          </Stats>
        );
      }}
    </ResourceView>
  );
}

function Dashboard() {
  const { dias } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { membership, enabledModules, store } = useBusiness();
  if (!store) {
    return (
      <>
        <PageHeader title="Inicio" />
        <EmptyState
          icon={LayoutDashboard}
          title="No hay un local activo"
          description="El inicio muestra las cifras de un local. El dueño puede activar uno en Ajustes."
        />
      </>
    );
  }

  const storePath = businessPath(
    membership.businessId,
    `/stores/${encodeURIComponent(store.id)}`,
  );
  const path = `${storePath}/dashboard`;
  const today = todayIn(store.timezone);
  const title = tradeTitle(enabledModules);
  const showTrade = can(membership.roles, 'reports.view') && title !== null;

  return (
    <>
      <PageHeader title="Inicio" description={formatLongDay(today)} />
      <TodayFigures path={path} today={today} alone={!showTrade} />
      {showTrade && (
        <TradePanel
          key={store.id}
          path={path}
          title={title}
          days={dias ?? DEFAULT_TRADE_DAYS}
          onDays={(days) =>
            void navigate({
              search: { dias: parseTradeDays(days) },
              replace: true,
              resetScroll: false,
            })
          }
        />
      )}
      <TodayLists
        key={`${store.id}-hoy`}
        storePath={storePath}
        timeZone={store.timezone}
      />
    </>
  );
}
