import type { MemberDto, StoreDto } from '@app/types';
import {
  KeyRound,
  Pencil,
  ScrollText,
  UserRoundCheck,
  UserRoundX,
} from 'lucide-react';
import { Avatar } from '@/components/shared/avatar';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { StatusBadge } from '@/components/shared/status-badge';
import { useItemActions } from '@/hooks/use-item-actions';
import { copyAction } from '@/lib/item-actions';
import { describeRoles } from '@/lib/labels';
import {
  canEditMember,
  canResetPin,
  describeStores,
  type TeamActor,
  type TeamDialog,
} from '@/lib/team';
import { cn } from '@/lib/utils';

/** Las personas del negocio. Tocar una fila la edita, si se puede. */
export function MembersTable({
  members,
  stores,
  actor,
  locked,
  onOpen,
}: {
  members: readonly MemberDto[];
  stores: readonly StoreDto[];
  actor: TeamActor;
  locked: boolean;
  onOpen: (dialog: TeamDialog) => void;
}) {
  const { history } = useItemActions();
  const storeNames = new Map(stores.map(({ id, name }) => [id, name]));
  const storeName = (id: string) => storeNames.get(id) ?? 'Otro local';
  return (
    <DataTable
      caption="Miembros del equipo"
      rows={members}
      rowKey={(row) => row.membershipId}
      menu={{
        label: (row) => `Acciones de ${row.name}`,
        actions: (row) => {
          const editable = canEditMember(actor, row);
          const changes = history(row.membershipId);
          return [
            editable && {
              label: 'Editar roles y locales',
              icon: Pencil,
              disabled: locked,
              onSelect: () => onOpen({ kind: 'edit', member: row }),
            },
            ...(canResetPin(actor, row) ? row.pins : []).map((pin) => ({
              label: `Restablecer PIN de ${storeName(pin.storeId)}`,
              icon: KeyRound,
              disabled: locked,
              onSelect: () =>
                onOpen({ kind: 'pin', member: row, storeId: pin.storeId }),
            })),
            copyAction('el correo', row.email),
            changes,
            changes && {
              label: 'Ver lo que ha hecho',
              icon: ScrollText,
              link: { to: '/auditoria', search: { persona: row.userId } },
            },
            editable && {
              label: row.active ? 'Desactivar' : 'Reactivar',
              icon: row.active ? UserRoundX : UserRoundCheck,
              destructive: row.active,
              disabled: locked,
              onSelect: () => onOpen({ kind: 'status', member: row }),
            },
          ];
        },
      }}
      columns={[
        {
          header: 'Persona',
          cell: (row) => (
            <div className="flex items-center gap-3">
              <Avatar
                name={row.name}
                className={cn(!row.active && 'opacity-50')}
              />
              <div className="grid min-w-0 justify-items-start gap-0.5">
                {canEditMember(actor, row) && !locked ? (
                  <button
                    type="button"
                    data-row-action
                    aria-label={`Editar a ${row.name}`}
                    className={cn(ROW_ACTION, 'wrap-anywhere')}
                    onClick={() => onOpen({ kind: 'edit', member: row })}
                  >
                    {row.name}
                  </button>
                ) : (
                  <span className="font-medium wrap-anywhere">
                    {row.name}
                    {row.isSelf && (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        (tú)
                      </span>
                    )}
                  </span>
                )}
                <span className="text-xs break-all text-muted-foreground">
                  {row.email}
                </span>
                <span className="text-xs text-muted-foreground @xl:hidden">
                  {describeRoles(row.roles)}
                </span>
                {!row.active && <StatusBadge>Desactivado</StatusBadge>}
              </div>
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
          header: 'PIN de caja',
          from: 'lg',
          cell: (row) =>
            row.pins.length === 0 ? (
              <span className="text-muted-foreground">Sin PIN</span>
            ) : (
              <ul className="grid gap-1">
                {row.pins.map((pin) => (
                  <li
                    key={pin.storeId}
                    className="flex flex-wrap items-center gap-x-2 gap-y-1"
                  >
                    {storeName(pin.storeId)}
                    {pin.locked && (
                      <StatusBadge tone="danger">Bloqueado</StatusBadge>
                    )}
                  </li>
                ))}
              </ul>
            ),
        },
      ]}
    />
  );
}
