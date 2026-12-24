import type { AuditEntryDto } from '@app/types';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Modal } from '@/components/shared/modal';
import { Button } from '@/components/ui/button';
import {
  ACTION_LABELS,
  currentValue,
  describeActing,
  describeEntry,
  previousValue,
  type AuditContext,
} from '@/lib/audit';
import { dayOf, formatLongDay, formatTime } from '@/lib/dates';
import { BUSINESS_TIMEZONE } from '@/lib/format';
import { actorName } from './audit-table';

/** Todo lo que guarda una entrada del registro. */
export function AuditDetail({
  entry,
  context,
  onClose,
}: {
  entry: AuditEntryDto;
  context: AuditContext;
  onClose: () => void;
}) {
  const { subject, changes } = describeEntry(entry, context);
  const acting = describeActing(entry.actingStoreId, context);
  const day = dayOf(entry.at, BUSINESS_TIMEZONE);
  return (
    <Modal
      place="side"
      title={ACTION_LABELS[entry.action] ?? entry.action}
      description={subject}
      onClose={onClose}
      footer={
        entry.entityId && (
          <Button asChild variant="secondary">
            <Link
              to="/auditoria"
              search={{ elemento: entry.entityId }}
              onClick={onClose}
            >
              Ver su historial
            </Link>
          </Button>
        )
      }
    >
      <dl className="grid gap-4 text-sm">
        {changes.map((change) => {
          const previous = previousValue(change);
          return (
            <Detail key={change.field} label={change.label}>
              {previous !== null && (
                <>
                  <span className="sr-only">Antes: </span>
                  <del className="text-muted-foreground">{previous}</del>
                  <span className="sr-only">. Ahora:</span>{' '}
                </>
              )}
              {currentValue(change)}
            </Detail>
          );
        })}
        {entry.reason && <Detail label="Motivo">{entry.reason}</Detail>}
        <Detail label="Quién">
          {actorName(entry)}
          {acting && `, ${acting}`}
        </Detail>
        {entry.authorizedBy && (
          <Detail label="Autorizó">{entry.authorizedBy.name}</Detail>
        )}
        <Detail label="Cuándo">
          {formatLongDay(day)} de {day.slice(0, 4)},{' '}
          {formatTime(entry.at, BUSINESS_TIMEZONE)}
        </Detail>
        {entry.storeId && (
          <Detail label="Local">
            {context.storeNames.get(entry.storeId) ?? 'Otro local'}
          </Detail>
        )}
      </dl>
    </Modal>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium wrap-anywhere tabular-nums">
        {children}
      </dd>
    </div>
  );
}
