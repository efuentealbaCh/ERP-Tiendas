import { can, formatClp } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { CalendarDays, HandCoins, PackageMinus, Receipt } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { StatCard } from '@/components/shared/stat-card';
import { APPOINTMENTS, CUSTOMERS, PRODUCTS } from '@/lib/demo/data';
import { useBusiness } from '@/lib/business';

export const Route = createFileRoute('/_app/inicio')({ component: Dashboard });

function Dashboard() {
  const { membership, enabledModules: modules } = useBusiness();
  const role = membership.roles;
  const lowStock = PRODUCTS.filter((p) => p.stock <= p.minStock).length;
  const debt = CUSTOMERS.reduce((total, c) => total + c.balance, 0);

  return (
    <>
      <PageHeader
        title="Inicio"
        description="Resumen del día, con cifras de ejemplo."
      />
      <section
        aria-label="Indicadores"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {modules.includes('pos') && can(role, 'pos.sell') && (
          <StatCard
            icon={Receipt}
            label="Ventas de hoy"
            value={formatClp(184350)}
            hint="23 ventas"
          />
        )}
        {modules.includes('inventory') && can(role, 'inventory.view') && (
          <StatCard
            icon={PackageMinus}
            label="Bajo el stock mínimo"
            value={String(lowStock)}
            hint="productos"
          />
        )}
        {modules.includes('agenda') && can(role, 'agenda.view') && (
          <StatCard
            icon={CalendarDays}
            label="Citas de hoy"
            value={String(APPOINTMENTS.length)}
          />
        )}
        {can(role, 'customers.view') && (
          <StatCard
            icon={HandCoins}
            label="Fiado por cobrar"
            value={formatClp(debt)}
          />
        )}
      </section>
    </>
  );
}
