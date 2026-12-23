import type { IsoDate } from '@app/types';
import { createFileRoute } from '@tanstack/react-router';
import { Store } from 'lucide-react';
import { Register } from '@/components/pos/register';
import { SalesOfDay } from '@/components/pos/sales-of-day';
import { EmptyState } from '@/components/shared/empty-state';
import { Segmented } from '@/components/shared/filters';
import { PageHeader } from '@/components/shared/page-header';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { parseDay, todayIn } from '@/lib/dates';

interface SearchParams {
  ver?: 'ventas';
  dia?: IsoDate;
}

export const Route = createFileRoute('/_app/caja')({
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    ver: search.ver === 'ventas' ? 'ventas' : undefined,
    dia: parseDay(search.dia),
  }),
  component: PosPage,
});

function PosPage() {
  const { store, membership } = useBusiness();
  const { ver, dia } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!store) {
    return (
      <>
        <PageHeader title="Caja" />
        <EmptyState
          icon={Store}
          title="No hay un local activo"
          description="Se vende en un local. El dueño puede activar uno en Ajustes."
        />
      </>
    );
  }
  const today = todayIn(store.timezone);
  return (
    <>
      <PageHeader
        title="Caja"
        actions={
          <Segmented
            label="Qué ver"
            name="ver-caja"
            value={ver ?? 'vender'}
            onChange={(value) =>
              void navigate({
                search: value === 'ventas' ? { ver: 'ventas' } : {},
                replace: true,
              })
            }
            options={[
              { value: 'vender', label: 'Vender' },
              { value: 'ventas', label: 'Ventas del día' },
            ]}
          />
        }
      />
      {ver === 'ventas' ? (
        <SalesOfDay
          key={store.id}
          path={businessPath(
            membership.businessId,
            `/stores/${encodeURIComponent(store.id)}/sales`,
          )}
          // Un día que aún no llega no tiene ventas que mostrar.
          day={dia && dia < today ? dia : today}
          today={today}
          timeZone={store.timezone}
          onDay={(day) =>
            void navigate({
              search: { ver: 'ventas', dia: day === today ? undefined : day },
              replace: true,
            })
          }
        />
      ) : (
        <Register key={store.id} store={store} />
      )}
    </>
  );
}
