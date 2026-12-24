import type { InvitationDto, StoreDto } from '@app/types';
import { MailX, Send } from 'lucide-react';
import { DataTable } from '@/components/shared/data-table';
import { StatusBadge } from '@/components/shared/status-badge';
import { useItemActions } from '@/hooks/use-item-actions';
import { formatDateTime } from '@/lib/format';
import { copyAction } from '@/lib/item-actions';
import { describeRoles } from '@/lib/labels';
import {
  canManageInvitation,
  describeStores,
  type TeamActor,
} from '@/lib/team';

/** Las invitaciones que nadie ha aceptado todavía. */
export function InvitationsTable({
  invitations,
  stores,
  actor,
  locked,
  onResend,
  onRevoke,
}: {
  invitations: readonly InvitationDto[];
  stores: readonly StoreDto[];
  actor: TeamActor;
  locked: boolean;
  onResend: (invitation: InvitationDto) => void;
  onRevoke: (invitation: InvitationDto) => void;
}) {
  const { history } = useItemActions();
  return (
    <DataTable
      caption="Invitaciones sin aceptar"
      rows={invitations}
      rowKey={(row) => row.id}
      menu={{
        label: (row) => `Acciones de la invitación de ${row.email}`,
        actions: (row) => {
          const manages = canManageInvitation(actor, row);
          return [
            manages && {
              label: 'Reenviar',
              icon: Send,
              disabled: locked,
              onSelect: () => onResend(row),
            },
            copyAction('el correo', row.email),
            history(row.id),
            manages && {
              label: 'Revocar',
              icon: MailX,
              destructive: true,
              disabled: locked,
              onSelect: () => onRevoke(row),
            },
          ];
        },
      }}
      columns={[
        {
          header: 'Correo',
          cell: (row) => (
            <div className="grid min-w-0 justify-items-start gap-0.5">
              <span className="font-medium break-all">{row.email}</span>
              <span className="text-xs text-muted-foreground">
                Invitó {row.invitedByName}
              </span>
              <span className="text-xs text-muted-foreground @xl:hidden">
                {describeRoles(row.roles)}
              </span>
            </div>
          ),
        },
        {
          header: 'Rol',
          from: 'md',
          cell: (row) => describeRoles(row.roles),
        },
        {
          header: 'Locales',
          from: 'lg',
          cell: (row) => describeStores(row.storeIds, stores),
        },
        {
          header: 'Vencimiento',
          cell: (row) =>
            row.status === 'expired' ? (
              <StatusBadge tone="danger">Vencida</StatusBadge>
            ) : (
              <span className="tabular-nums">
                {formatDateTime(row.expiresAt)}
              </span>
            ),
        },
      ]}
    />
  );
}
