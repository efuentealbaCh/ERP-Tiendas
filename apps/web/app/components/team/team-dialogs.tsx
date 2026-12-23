import type {
  InvitationSentResponse,
  StoreDto,
  UpdateMemberRequest,
} from '@app/types';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { api } from '@/lib/api';
import { businessPath } from '@/lib/business-path';
import {
  assignableStores,
  isStale,
  type TeamActor,
  type TeamDialog,
} from '@/lib/team';
import { EditMemberDialog } from './edit-member-dialog';
import { InviteDialog } from './invite-dialog';

/** La ventana abierta en la pantalla de equipo y el cambio que hace. */
export function TeamDialogs({
  dialog,
  businessId,
  actor,
  stores,
  onClose,
  onDone,
  onSent,
  onPending,
  onStale,
}: {
  dialog: TeamDialog;
  businessId: string;
  actor: TeamActor;
  stores: StoreDto[];
  onClose: () => void;
  onDone: (text: string) => void;
  onSent: (sent: InvitationSentResponse) => void;
  /** Ya había una invitación pendiente que la lista puede no mostrar. */
  onPending: () => void;
  /** Otra persona se adelantó. */
  onStale: (message: string) => void;
}) {
  const path = (suffix: string) => businessPath(businessId, suffix);
  const confirm = async (change: () => Promise<unknown>, text: string) => {
    try {
      await change();
    } catch (error) {
      if (!isStale(error)) throw error;
      onStale(error.message);
      return;
    }
    onDone(text);
  };
  return (
    <>
      {dialog.kind === 'invite' && (
        <InviteDialog
          path={path('/invitations')}
          actor={actor}
          stores={assignableStores(actor, stores)}
          onClose={onClose}
          onSent={onSent}
          onPending={onPending}
        />
      )}
      {dialog.kind === 'edit' && (
        <EditMemberDialog
          path={path(`/members/${dialog.member.membershipId}`)}
          member={dialog.member}
          actor={actor}
          stores={assignableStores(actor, stores, dialog.member.storeIds)}
          onClose={onClose}
          onSaved={() =>
            onDone(`Guardamos los cambios de ${dialog.member.name}.`)
          }
          onStale={onStale}
        />
      )}
      {dialog.kind === 'status' && (
        <ConfirmDialog
          title={`${dialog.member.active ? 'Desactivar' : 'Reactivar'} a ${dialog.member.name}`}
          description={
            dialog.member.active
              ? 'Pierde el acceso a este negocio de inmediato. No se borra nada.'
              : 'Vuelve a entrar con los mismos roles y locales.'
          }
          confirmLabel={dialog.member.active ? 'Desactivar' : 'Reactivar'}
          destructive={dialog.member.active}
          onClose={onClose}
          onConfirm={() => {
            const { member } = dialog;
            const body: UpdateMemberRequest = {
              active: !member.active,
              revision: member.revision,
            };
            return confirm(
              () =>
                api.request(path(`/members/${member.membershipId}`), {
                  method: 'PATCH',
                  body,
                }),
              `${member.name} quedó ${member.active ? 'sin acceso' : 'con acceso'}.`,
            );
          }}
        />
      )}
      {dialog.kind === 'pin' && (
        <ConfirmDialog
          title={`Restablecer el PIN de ${dialog.member.name}`}
          description={`Se borra su PIN de ${stores.find(({ id }) => id === dialog.storeId)?.name ?? 'otro local'}. Tendrá que crear uno nuevo en «Mi cuenta».`}
          confirmLabel="Restablecer PIN"
          destructive
          onClose={onClose}
          onConfirm={() =>
            confirm(
              () =>
                api.request(
                  path(
                    `/stores/${dialog.storeId}/members/${dialog.member.membershipId}/pin`,
                  ),
                  { method: 'DELETE' },
                ),
              `Restablecimos el PIN de ${dialog.member.name}.`,
            )
          }
        />
      )}
      {dialog.kind === 'revoke' && (
        <ConfirmDialog
          title="Revocar la invitación"
          description={`El enlace enviado a ${dialog.invitation.email} dejará de servir.`}
          confirmLabel="Revocar"
          destructive
          onClose={onClose}
          onConfirm={() =>
            confirm(
              () =>
                api.request(
                  path(`/invitations/${dialog.invitation.id}/revoke`),
                  { method: 'POST' },
                ),
              'Revocamos la invitación.',
            )
          }
        />
      )}
    </>
  );
}
