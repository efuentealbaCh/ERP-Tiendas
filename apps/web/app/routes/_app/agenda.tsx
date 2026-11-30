import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { APPOINTMENTS } from '@/lib/demo/data';

export const Route = createFileRoute('/_app/agenda')({ component: AgendaPage });

function AgendaPage() {
  return (
    <>
      <PageHeader
        title="Agenda"
        description="Citas de hoy."
        actions={<Button disabled>Nueva cita</Button>}
      />
      <ol className="grid gap-2">
        {APPOINTMENTS.map((appointment) => (
          <li
            key={appointment.id}
            className="grid grid-cols-[4rem_1fr] items-center gap-3 rounded-lg border bg-card p-3 sm:grid-cols-[4rem_1fr_auto]"
          >
            <time className="font-semibold tabular-nums">
              {appointment.time}
            </time>
            <div className="grid">
              <span className="font-medium">{appointment.customer}</span>
              <span className="text-sm text-muted-foreground">
                {appointment.service} · {appointment.resource}
              </span>
              {appointment.note && (
                <span className="text-sm text-primary">{appointment.note}</span>
              )}
            </div>
            <div className="col-start-2 sm:col-start-3">
              <StatusBadge>{appointment.status}</StatusBadge>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
