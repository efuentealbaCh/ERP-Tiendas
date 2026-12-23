import type { DashboardDto, IsoDate } from '@app/types';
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
import { formatCount } from '@/lib/trade';

export const Route = createFileRoute('/_app/inicio')({ component: Dashboard });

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
  const { membership, enabledModules } = useBusiness();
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
      loading={
        <StatsSkeleton
          label="Cargando las cifras"
          count={4}
          hint
          change={
            enabledModules.includes('pos') && can(membership.roles, 'pos.sell')
          }
        />
      }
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
                label="Ventas de hoy"
                value={formatClp(salesToday.total)}
                hint={
                  <>
                    <span>
                      {`${formatCount(salesToday.count)} ${salesToday.count === 1 ? 'venta' : 'ventas'}`}
                    </span>
                    {salesToday.previousTotal > 0 && (
                      <Change
                        amount={salesToday}
                        previous={`el ${formatLongWeekday(today)} pasado a esta hora`}
                      />
                    )}
                  </>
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
                label="Con poco stock"
                value={formatCount(lowStock)}
                tone={lowStock > 0 ? 'warning' : undefined}
                hint={lowStock === 1 ? 'producto' : 'productos'}
                to={link('/inventario')}
                search={{ estado: 'bajo' }}
              />
            )}
            {creditOwed !== null && (
              <Stat
                label="Fiado por cobrar"
                value={formatClp(creditOwed)}
                hint="de todos los locales"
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
  const titles = [
    enabledModules.includes('pos') && 'Ventas',
    enabledModules.includes('inventory') && 'Compras',
  ].filter((title) => title !== false);
  const showTrade = can(membership.roles, 'reports.view') && titles.length > 0;

  return (
    <>
      <PageHeader title="Inicio" description={formatLongDay(today)} />
      <TodayFigures path={path} today={today} alone={!showTrade} />
      {showTrade && (
        <TradePanel
          key={store.id}
          path={path}
          title={titles.length === 2 ? 'Ventas y compras' : titles[0]!}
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
