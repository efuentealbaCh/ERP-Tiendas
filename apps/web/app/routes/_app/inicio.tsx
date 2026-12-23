import type { DashboardDto } from '@app/types';
import { can, formatClp } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import {
  CalendarDays,
  HandCoins,
  LayoutDashboard,
  PackageMinus,
  Receipt,
} from 'lucide-react';
import { TradePanel } from '@/components/dashboard/trade-panel';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState } from '@/components/shared/feedback';
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { businessPath, useBusiness } from '@/lib/business';
import { formatCount } from '@/lib/trade';

export const Route = createFileRoute('/_app/inicio')({ component: Dashboard });

function todayIn(timeZone: string): string {
  const text = new Intl.DateTimeFormat('es-CL', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const FIGURES = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-4';

/** Las cifras de hoy que la api entrega para el rol y los módulos. */
function TodayFigures({ path, alone }: { path: string; alone: boolean }) {
  const { data, error, reload } = useResource(path, () =>
    api.request<DashboardDto>(path),
  );
  if (error !== null) {
    return <ErrorState error={error} onRetry={() => void reload()} />;
  }
  if (data === null) {
    return (
      <div role="status" aria-label="Cargando las cifras" className={FIGURES}>
        {[0, 1, 2, 3].map((card) => (
          <div key={card} className="h-28 rounded-xl bg-muted" />
        ))}
      </div>
    );
  }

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
    <section aria-label="Indicadores" className={FIGURES}>
      {salesToday && (
        <StatCard
          icon={Receipt}
          label="Ventas de hoy"
          value={formatClp(salesToday.total)}
          hint={`${formatCount(salesToday.count)} ${salesToday.count === 1 ? 'venta' : 'ventas'}`}
        />
      )}
      {lowStock !== null && (
        <StatCard
          icon={PackageMinus}
          label="Con poco stock"
          value={formatCount(lowStock)}
          hint={
            lowStock === 1
              ? 'producto en su mínimo o por debajo'
              : 'productos en su mínimo o por debajo'
          }
        />
      )}
      {appointmentsToday !== null && (
        <StatCard
          icon={CalendarDays}
          label="Citas de hoy"
          value={formatCount(appointmentsToday)}
        />
      )}
      {creditOwed !== null && (
        <StatCard
          icon={HandCoins}
          label="Fiado por cobrar"
          value={formatClp(creditOwed)}
          hint="de todos los locales"
        />
      )}
    </section>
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

  const path = businessPath(
    membership.businessId,
    `/stores/${encodeURIComponent(store.id)}/dashboard`,
  );
  const titles = [
    enabledModules.includes('pos') && 'Ventas',
    enabledModules.includes('inventory') && 'Compras',
  ].filter((title) => title !== false);
  const showTrade = can(membership.roles, 'reports.view') && titles.length > 0;

  return (
    <>
      <PageHeader title="Inicio" description={todayIn(store.timezone)} />
      <TodayFigures path={path} alone={!showTrade} />
      {showTrade && (
        <TradePanel
          key={store.id}
          path={path}
          title={titles.length === 2 ? 'Ventas y compras' : titles[0]!}
        />
      )}
    </>
  );
}
