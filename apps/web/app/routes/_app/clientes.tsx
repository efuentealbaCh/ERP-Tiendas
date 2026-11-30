import { can, formatClp } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DataTable } from '@/components/shared/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { CUSTOMERS } from '@/lib/demo/data';
import { useBusiness } from '@/lib/business';

export const Route = createFileRoute('/_app/clientes')({
  component: CustomersPage,
});

function CustomersPage() {
  const { roles } = useBusiness().membership;

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Cuenta corriente y límite de fiado."
        actions={
          can(roles, 'customers.credit.manage') && (
            <Button disabled>Cambiar límite</Button>
          )
        }
      />
      <DataTable
        caption="Clientes"
        rows={CUSTOMERS}
        columns={[
          { header: 'Nombre', cell: (row) => row.name },
          { header: 'Teléfono', cell: (row) => row.phone },
          {
            header: 'Límite',
            numeric: true,
            cell: (row) =>
              row.creditLimit === null ? '—' : formatClp(row.creditLimit),
          },
          {
            header: 'Debe',
            numeric: true,
            cell: (row) => formatClp(row.balance),
          },
          {
            header: 'Fiado',
            cell: (row) => {
              if (row.creditLimit === null) {
                return <StatusBadge>No habilitado</StatusBadge>;
              }
              const available = row.creditLimit - row.balance;
              return (
                <StatusBadge
                  tone={
                    available < row.creditLimit * 0.1 ? 'warning' : 'success'
                  }
                >
                  Disponible {formatClp(available)}
                </StatusBadge>
              );
            },
          },
        ]}
      />
    </>
  );
}
