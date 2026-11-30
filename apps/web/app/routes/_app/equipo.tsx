import { assignableRoles } from '@app/utils';
import { createFileRoute } from '@tanstack/react-router';
import { DataTable } from '@/components/shared/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { MEMBERS, ROLE_LABELS } from '@/lib/demo/data';
import { useDemoSession } from '@/lib/demo/session';

export const Route = createFileRoute('/_app/equipo')({ component: TeamPage });

function TeamPage() {
  const { role } = useDemoSession();

  return (
    <>
      <PageHeader
        title="Equipo"
        description="El dueño invita a sus empleados y les asigna roles y locales."
        actions={<Button disabled>Invitar persona</Button>}
      />
      <p className="text-sm text-muted-foreground">
        Roles que puedes asignar:{' '}
        {assignableRoles([role])
          .map((key) => ROLE_LABELS[key])
          .join(', ')}
        .
      </p>
      <DataTable
        caption="Miembros del equipo"
        rows={MEMBERS}
        columns={[
          { header: 'Nombre', cell: (row) => row.name },
          { header: 'Correo', cell: (row) => row.email },
          {
            header: 'Roles',
            cell: (row) => row.roles.map((key) => ROLE_LABELS[key]).join(', '),
          },
          { header: 'Locales', cell: (row) => row.stores },
          {
            header: 'Estado',
            cell: (row) =>
              row.pending ? (
                <StatusBadge tone="warning">Invitación pendiente</StatusBadge>
              ) : (
                <StatusBadge tone="success">Activo</StatusBadge>
              ),
          },
        ]}
      />
    </>
  );
}
