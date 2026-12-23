import type { InvitationDto, StoreDto } from '@app/types';
import { MailX, Send } from 'lucide-react';
import { DataTable } from '@/components/shared/data-table';
import { RowMenu } from '@/components/shared/row-menu';
import { StatusBadge } from '@/components/shared/status-badge';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { formatDateTime } from '@/lib/format';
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
  return (
    <DataTable
      caption="Invitaciones sin aceptar"
      rows={invitations}
      rowKey={(row) => row.id}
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
        {
          header: 'Acciones',
          hideHeader: true,
          className: 'w-12 text-right',
          cell: (row) =>
            canManageInvitation(actor, row) && (
              <RowMenu
                label={`Acciones de la invitación de ${row.email}`}
                disabled={locked}
              >
                <DropdownMenuItem onSelect={() => onResend(row)}>
                  <Send aria-hidden />
                  Reenviar
                </DropdownMenuItem>
                <DropdownMenuItem destructive onSelect={() => onRevoke(row)}>
                  <MailX aria-hidden />
                  Revocar
                </DropdownMenuItem>
              </RowMenu>
            ),
        },
      ]}
    />
  );
}
