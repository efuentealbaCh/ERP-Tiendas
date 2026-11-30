import { formatClp } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DataTable } from '@/components/shared/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { PRODUCTS } from '@/lib/demo/data';

export const Route = createFileRoute('/_app/inventario')({
  component: InventoryPage,
});

/** Referencia para cualquier pantalla de listado. */
function InventoryPage() {
  return (
    <>
      <PageHeader
        title="Inventario"
        description="Stock del local actual."
        actions={<Button disabled>Nuevo movimiento</Button>}
      />
      <DataTable
        caption="Stock por producto"
        rows={PRODUCTS}
        columns={[
          { header: 'Producto', cell: (row) => row.name },
          {
            header: 'Precio',
            numeric: true,
            cell: (row) => formatClp(row.price),
          },
          { header: 'Stock', numeric: true, cell: (row) => row.stock },
          { header: 'Mínimo', numeric: true, cell: (row) => row.minStock },
          {
            header: 'Estado',
            cell: (row) =>
              row.stock <= row.minStock ? (
                <StatusBadge tone="warning">Stock bajo</StatusBadge>
              ) : (
                <StatusBadge tone="success">Disponible</StatusBadge>
              ),
          },
        ]}
      />
    </>
  );
}
