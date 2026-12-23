import type { MemberDto, StoreDto } from '@app/types';
import { KeyRound, Pencil, UserRoundCheck, UserRoundX } from 'lucide-react';
import { Avatar } from '@/components/shared/avatar';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { RowMenu } from '@/components/shared/row-menu';
import { StatusBadge } from '@/components/shared/status-badge';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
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
  const storeNames = new Map(stores.map(({ id, name }) => [id, name]));
  const storeName = (id: string) => storeNames.get(id) ?? 'Otro local';
  return (
    <DataTable
      caption="Miembros del equipo"
      rows={members}
      rowKey={(row) => row.membershipId}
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
        {
          header: 'Acciones',
          hideHeader: true,
          className: 'w-12 text-right',
          cell: (row) => {
            const editable = canEditMember(actor, row);
            const pins = canResetPin(actor, row) ? row.pins : [];
            if (!editable && pins.length === 0) return null;
            return (
              <RowMenu label={`Acciones de ${row.name}`} disabled={locked}>
                {editable && (
                  <DropdownMenuItem
                    onSelect={() => onOpen({ kind: 'edit', member: row })}
                  >
                    <Pencil aria-hidden />
                    Editar roles y locales
                  </DropdownMenuItem>
                )}
                {pins.map((pin) => (
                  <DropdownMenuItem
                    key={pin.storeId}
                    onSelect={() =>
                      onOpen({
                        kind: 'pin',
                        member: row,
                        storeId: pin.storeId,
                      })
                    }
                  >
                    <KeyRound aria-hidden />
                    Restablecer PIN de {storeName(pin.storeId)}
                  </DropdownMenuItem>
                ))}
                {editable && (
                  <DropdownMenuItem
                    destructive={row.active}
                    onSelect={() => onOpen({ kind: 'status', member: row })}
                  >
                    {row.active ? (
                      <UserRoundX aria-hidden />
                    ) : (
                      <UserRoundCheck aria-hidden />
                    )}
                    {row.active ? 'Desactivar' : 'Reactivar'}
                  </DropdownMenuItem>
                )}
              </RowMenu>
            );
          },
        },
      ]}
    />
  );
}
