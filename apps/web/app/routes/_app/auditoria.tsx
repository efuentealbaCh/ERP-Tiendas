import { createFileRoute } from '@tanstack/react-router';
import { DataTable } from '@/components/shared/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { AUDIT_ENTRIES } from '@/lib/demo/data';

export const Route = createFileRoute('/_app/auditoria')({
  component: AuditPage,
});

function AuditPage() {
  return (
    <>
      <PageHeader
        title="Auditoría"
        description="Quién hizo cada cambio y quién lo autorizó. No se puede editar ni borrar."
      />
      <DataTable
        caption="Registro de auditoría"
        rows={AUDIT_ENTRIES}
        columns={[
          { header: 'Fecha', cell: (row) => row.at },
          { header: 'Quién', cell: (row) => row.actor },
          { header: 'Autorizó', cell: (row) => row.authorizedBy ?? '—' },
          { header: 'Acción', cell: (row) => row.action },
          { header: 'Detalle', cell: (row) => row.detail },
        ]}
      />
    </>
  );
}
