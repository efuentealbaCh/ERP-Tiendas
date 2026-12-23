import type {
  InvitationDto,
  InvitationPendingDetails,
  InvitationSentResponse,
  MemberDto,
  StoreDto,
  UpdateMemberRequest,
} from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute } from '@tanstack/react-router';
import {
  KeyRound,
  MailX,
  Pencil,
  Send,
  UserPlus,
  UserRoundCheck,
  UserRoundX,
} from 'lucide-react';
import { useState } from 'react';
import { useForm, type Control } from 'react-hook-form';
import { Avatar } from '@/components/shared/avatar';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DataTable, ROW_ACTION } from '@/components/shared/data-table';
import { ListSkeleton, ResourceView } from '@/components/shared/feedback';
import { FormActions } from '@/components/shared/form-actions';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { RowMenu } from '@/components/shared/row-menu';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import {
  AccessFields,
  type AccessValues,
} from '@/components/team/access-fields';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useAction } from '@/hooks/use-action';
import { useResource } from '@/hooks/use-resource';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useAuth } from '@/lib/auth';
import { businessPath, useBusiness, useChangeLock } from '@/lib/business';
import { formatDateTime } from '@/lib/format';
import { describeRoles } from '@/lib/labels';
import {
  canEditMember,
  canManageInvitation,
  canResetPin,
  describeStores,
  type TeamActor,
} from '@/lib/team';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { inviteSchema, memberAccessSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/equipo')({ component: TeamGate });

type Dialog =
  | { kind: 'invite' }
  | { kind: 'edit'; member: MemberDto }
  | { kind: 'status'; member: MemberDto }
  | { kind: 'pin'; member: MemberDto; storeId: string }
  | { kind: 'revoke'; invitation: InvitationDto };

function announceSent({ invitation, delivery }: InvitationSentResponse) {
  if (delivery === 'queued') {
    toast(`Enviamos la invitación a ${invitation.email}.`);
  } else {
    toast(
      `La invitación de ${invitation.email} quedó guardada, pero no pudimos enviar el correo. Usa «Reenviar».`,
      'warning',
    );
  }
}

/** Con un cajero activo el equipo no se lee: exige la cuenta (D5). */
function TeamGate() {
  const { acting } = useBusiness();
  if (!acting) return <TeamPage />;
  return (
    <>
      <PageHeader
        title="Equipo"
        description="Quién entra a este negocio, con qué rol y en qué locales."
      />
      <Notice tone="warning" static>
        <strong>Hay un cajero activo.</strong> El equipo, con sus correos e
        invitaciones, se ve solo con tu cuenta. Cierra sesión e ingresa con tu
        correo y clave.
      </Notice>
    </>
  );
}

function TeamPage() {
  const { membership, stores, acting } = useBusiness();
  const { accountRequired, locked } = useChangeLock('members.manage');
  const actor: TeamActor = { ...membership, acting };
  const { refresh } = useAuth();
  const { businessId } = membership;
  const path = (suffix: string) => businessPath(businessId, suffix);

  const members = useResource(
    `members|${businessId}`,
    () => api.request<MemberDto[]>(path('/members')),
    { cache: true },
  );
  const invitations = useResource(
    `invitations|${businessId}`,
    () => api.request<InvitationDto[]>(path('/invitations')),
    { cache: true },
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const resend = useAction();

  const reloadAll = () => {
    void members.reload();
    void invitations.reload();
  };
  const close = () => setDialog(null);
  const done = (text?: string) => {
    close();
    if (text) toast(text);
    reloadAll();
  };
  /** Otra persona se adelantó: se vuelve a cargar y se explica. */
  const stale = (text: string) => {
    close();
    toast(text, 'error');
    reloadAll();
    void refresh();
  };
  const confirm = async (change: () => Promise<unknown>, text: string) => {
    try {
      await change();
    } catch (error) {
      if (!isStale(error)) throw error;
      stale(error.message);
      return;
    }
    done(text);
  };

  const storeName = (id: string) =>
    stores.find((store) => store.id === id)?.name ?? 'Otro local';

  const sendAgain = (invitation: InvitationDto) =>
    void resend.run(async () => {
      try {
        announceSent(
          await api.request<InvitationSentResponse>(
            path(`/invitations/${invitation.id}/resend`),
            { method: 'POST' },
          ),
        );
      } finally {
        void invitations.reload();
      }
    });

  return (
    <>
      <PageHeader
        title="Equipo"
        description="Quién entra a este negocio, con qué rol y en qué locales."
        actions={
          <Button
            type="button"
            disabled={locked}
            onClick={() => setDialog({ kind: 'invite' })}
          >
            <UserPlus aria-hidden />
            Invitar persona
          </Button>
        }
      />
      {accountRequired && (
        <Notice tone="warning" static>
          <strong>Hay un cajero activo.</strong> Puedes consultar el equipo,
          pero no cambiarlo. Para invitar, editar personas o restablecer un PIN,
          cierra sesión e ingresa con tu cuenta.
        </Notice>
      )}

      <ResourceView
        resource={members}
        loading={<ListSkeleton label="Cargando el equipo…" rows={6} media />}
      >
        {(rows) => (
          <DataTable
            caption="Miembros del equipo"
            rows={rows}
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
                          onClick={() =>
                            setDialog({ kind: 'edit', member: row })
                          }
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
                    <RowMenu
                      label={`Acciones de ${row.name}`}
                      disabled={locked}
                    >
                      {editable && (
                        <DropdownMenuItem
                          onSelect={() =>
                            setDialog({ kind: 'edit', member: row })
                          }
                        >
                          <Pencil aria-hidden />
                          Editar roles y locales
                        </DropdownMenuItem>
                      )}
                      {pins.map((pin) => (
                        <DropdownMenuItem
                          key={pin.storeId}
                          onSelect={() =>
                            setDialog({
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
                          onSelect={() =>
                            setDialog({ kind: 'status', member: row })
                          }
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
        )}
      </ResourceView>

      {resend.error && <Notice tone="error">{resend.error}</Notice>}
      <ResourceView resource={invitations} loading={null}>
        {(rows) =>
          rows.length > 0 && (
            <section
              aria-labelledby="invitations-title"
              className="grid grid-cols-[minmax(0,1fr)] gap-2 pt-3"
            >
              <h2 id="invitations-title" className="font-semibold">
                Invitaciones sin aceptar
              </h2>
              <DataTable
                caption="Invitaciones sin aceptar"
                rows={rows}
                rowKey={(row) => row.id}
                columns={[
                  {
                    header: 'Correo',
                    cell: (row) => (
                      <div className="grid min-w-0 justify-items-start gap-0.5">
                        <span className="font-medium break-all">
                          {row.email}
                        </span>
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
                          disabled={locked || resend.pending}
                        >
                          <DropdownMenuItem onSelect={() => sendAgain(row)}>
                            <Send aria-hidden />
                            Reenviar
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            destructive
                            onSelect={() =>
                              setDialog({ kind: 'revoke', invitation: row })
                            }
                          >
                            <MailX aria-hidden />
                            Revocar
                          </DropdownMenuItem>
                        </RowMenu>
                      ),
                  },
                ]}
              />
            </section>
          )
        }
      </ResourceView>

      {dialog?.kind === 'invite' && (
        <InviteDialog
          path={path('/invitations')}
          actor={actor}
          stores={assignableStores(actor, stores)}
          onClose={close}
          onSent={(sent) => {
            announceSent(sent);
            done();
          }}
          onPending={() => void invitations.reload()}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditDialog
          path={path(`/members/${dialog.member.membershipId}`)}
          member={dialog.member}
          actor={actor}
          stores={assignableStores(actor, stores, dialog.member.storeIds)}
          onClose={close}
          onSaved={() =>
            done(`Guardamos los cambios de ${dialog.member.name}.`)
          }
          onStale={stale}
        />
      )}
      {dialog?.kind === 'status' && (
        <ConfirmDialog
          title={`${dialog.member.active ? 'Desactivar' : 'Reactivar'} a ${dialog.member.name}`}
          description={
            dialog.member.active
              ? 'Pierde el acceso a este negocio de inmediato. No se borra nada.'
              : 'Vuelve a entrar con los mismos roles y locales.'
          }
          confirmLabel={dialog.member.active ? 'Desactivar' : 'Reactivar'}
          destructive={dialog.member.active}
          onClose={close}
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
      {dialog?.kind === 'pin' && (
        <ConfirmDialog
          title={`Restablecer el PIN de ${dialog.member.name}`}
          description={`Se borra su PIN de ${storeName(dialog.storeId)}. Tendrá que crear uno nuevo en «Mi cuenta».`}
          confirmLabel="Restablecer PIN"
          destructive
          onClose={close}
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
      {dialog?.kind === 'revoke' && (
        <ConfirmDialog
          title="Revocar la invitación"
          description={`El enlace enviado a ${dialog.invitation.email} dejará de servir.`}
          confirmLabel="Revocar"
          destructive
          onClose={close}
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

/** Los locales de la persona que gestiona; activos o ya asignados. */
function assignableStores(
  actor: TeamActor,
  stores: StoreDto[],
  assigned: readonly string[] = [],
): StoreDto[] {
  return stores.filter(
    (store) =>
      (actor.storeIds.length === 0 || actor.storeIds.includes(store.id)) &&
      (store.active || assigned.includes(store.id)),
  );
}

/** Códigos que significan «lo que ves ya cambió». */
const STALE_CODES = new Set([
  'MEMBER_CHANGED',
  'MEMBER_NOT_FOUND',
  'INVITATION_NOT_FOUND',
  'INVITATION_UNAVAILABLE',
]);
const isStale = (error: unknown): error is ApiError =>
  error instanceof ApiError && STALE_CODES.has(error.code);

type InviteValues = AccessValues & { email: string };

function InviteDialog({
  path,
  actor,
  stores,
  onClose,
  onSent,
  onPending,
}: {
  path: string;
  actor: TeamActor;
  stores: StoreDto[];
  onClose: () => void;
  onSent: (sent: InvitationSentResponse) => void;
  onPending: () => void;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const resend = useAction();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      email: '',
      roles: [],
      allStores: actor.storeIds.length === 0,
      storeIds: [],
    },
  });

  const submit = handleSubmit(async ({ email, roles, allStores, storeIds }) => {
    setFailure(null);
    setPendingId(null);
    try {
      onSent(
        await api.request<InvitationSentResponse>(path, {
          method: 'POST',
          body: { email, roles, storeIds: allStores ? [] : storeIds },
        }),
      );
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVITATION_PENDING') {
        const details = error.details as InvitationPendingDetails | undefined;
        setPendingId(details?.invitationId ?? null);
        onPending();
      }
      setFailure(
        applyFormErrors(setError, error, ['email', 'roles', 'storeIds']),
      );
    }
  });

  return (
    <Modal
      title="Invitar persona"
      description="Le enviamos un enlace por correo. Vence en 24 horas."
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Correo"
          type="email"
          autoComplete="off"
          data-autofocus
          error={errors.email?.message}
          {...register('email')}
        />
        <AccessFields
          control={control as unknown as Control<AccessValues>}
          allStoresField={register('allStores')}
          actor={actor}
          stores={stores}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        {resend.error && <Notice tone="error">{resend.error}</Notice>}
        {pendingId && (
          <Button
            type="button"
            variant="outline"
            disabled={resend.pending}
            onClick={() =>
              void resend.run(async () => {
                onSent(
                  await api.request<InvitationSentResponse>(
                    `${path}/${pendingId}/resend`,
                    { method: 'POST' },
                  ),
                );
              })
            }
          >
            Reenviar la invitación pendiente
          </Button>
        )}
        <FormActions onClose={onClose}>
          <SubmitButton pending={isSubmitting}>Enviar invitación</SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}

function EditDialog({
  path,
  member,
  actor,
  stores,
  onClose,
  onSaved,
  onStale,
}: {
  path: string;
  member: MemberDto;
  actor: TeamActor;
  stores: StoreDto[];
  onClose: () => void;
  onSaved: () => void;
  onStale: (message: string) => void;
}) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { isSubmitting },
  } = useForm<AccessValues>({
    resolver: zodResolver(memberAccessSchema),
    defaultValues: {
      roles: member.roles,
      allStores: member.storeIds.length === 0,
      storeIds: member.storeIds,
    },
  });

  const submit = handleSubmit(async ({ roles, allStores, storeIds }) => {
    setFailure(null);
    const body: UpdateMemberRequest = {
      roles,
      storeIds: allStores ? [] : storeIds,
      revision: member.revision,
    };
    try {
      await api.request(path, { method: 'PATCH', body });
      onSaved();
    } catch (error) {
      if (isStale(error)) onStale(error.message);
      else {
        setFailure(applyFormErrors(setError, error, ['roles', 'storeIds']));
      }
    }
  });

  return (
    <Modal
      title={member.name}
      description={member.email}
      media={<Avatar name={member.name} />}
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <AccessFields
          control={control}
          allStoresField={register('allStores')}
          actor={actor}
          stores={stores}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <FormActions onClose={onClose}>
          <SubmitButton pending={isSubmitting} pendingLabel="Guardando…">
            Guardar cambios
          </SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}
