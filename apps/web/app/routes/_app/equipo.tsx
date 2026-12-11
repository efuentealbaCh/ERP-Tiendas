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
import { useState, type ReactNode } from 'react';
import { useForm, type Control } from 'react-hook-form';
import { DataTable } from '@/components/shared/data-table';
import { ResourceView } from '@/components/shared/feedback';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import {
  AccessFields,
  type AccessValues,
} from '@/components/team/access-fields';
import { Button } from '@/components/ui/button';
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
import { inviteSchema, memberAccessSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/equipo')({ component: TeamGate });

interface Message {
  tone: 'success' | 'warning' | 'error';
  text: string;
}

type Dialog =
  | { kind: 'invite' }
  | { kind: 'edit'; member: MemberDto }
  | { kind: 'status'; member: MemberDto }
  | { kind: 'pin'; member: MemberDto; storeId: string }
  | { kind: 'revoke'; invitation: InvitationDto };

function sentMessage({
  invitation,
  delivery,
}: InvitationSentResponse): Message {
  return delivery === 'queued'
    ? { tone: 'success', text: `Enviamos la invitación a ${invitation.email}.` }
    : {
        tone: 'warning',
        text: `La invitación de ${invitation.email} quedó guardada, pero no pudimos enviar el correo. Usa «Reenviar».`,
      };
}

/** Con un cajero activo el equipo no se lee: exige la cuenta (D5). */
function TeamGate() {
  const { acting } = useBusiness();
  if (!acting) return <TeamPage />;
  return (
    <>
      <PageHeader
        title="Equipo"
        description="Invita a tus empleados y define sus roles y locales."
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

  const members = useResource(`members|${businessId}`, () =>
    api.request<MemberDto[]>(path('/members')),
  );
  const invitations = useResource(`invitations|${businessId}`, () =>
    api.request<InvitationDto[]>(path('/invitations')),
  );
  const [message, setMessage] = useState<Message | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const resend = useAction();

  const reloadAll = () => {
    void members.reload();
    void invitations.reload();
  };
  const close = () => setDialog(null);
  const done = (next: Message) => {
    close();
    setMessage(next);
    reloadAll();
  };
  /** Otra persona se adelantó: se vuelve a cargar y se explica. */
  const stale = (text: string) => {
    done({ tone: 'error', text });
    void refresh();
  };

  const storeName = (id: string) =>
    stores.find((store) => store.id === id)?.name ?? 'Otro local';

  return (
    <>
      <PageHeader
        title="Equipo"
        description="Invita a tus empleados y define sus roles y locales."
        actions={
          <Button
            type="button"
            disabled={locked}
            onClick={() => setDialog({ kind: 'invite' })}
          >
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
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {resend.error && <Notice tone="error">{resend.error}</Notice>}

      <section aria-labelledby="members-title" className="grid gap-3">
        <h2 id="members-title" className="text-lg font-semibold">
          Personas
        </h2>
        <ResourceView resource={members}>
          {(rows) => (
            <DataTable
              caption="Miembros del equipo"
              emptyMessage="Todavía no hay personas en el equipo."
              rows={rows.map((member) => ({
                ...member,
                id: member.membershipId,
              }))}
              columns={[
                {
                  header: 'Persona',
                  cell: (row) => (
                    <div className="grid">
                      <span className="font-medium">
                        {row.name}
                        {row.isSelf && ' (tú)'}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {row.email}
                      </span>
                    </div>
                  ),
                },
                { header: 'Roles', cell: (row) => describeRoles(row.roles) },
                {
                  header: 'Locales',
                  cell: (row) => describeStores(row.storeIds, stores),
                },
                {
                  header: 'Estado',
                  cell: (row) =>
                    row.active ? (
                      <StatusBadge tone="success">Activo</StatusBadge>
                    ) : (
                      <StatusBadge>Desactivado</StatusBadge>
                    ),
                },
                {
                  header: 'PIN de caja',
                  cell: (row) =>
                    row.pins.length === 0 ? (
                      <span className="text-muted-foreground">Sin PIN</span>
                    ) : (
                      <ul className="grid gap-1">
                        {row.pins.map((pin) => (
                          <li key={pin.storeId} className="flex gap-2">
                            <span className="self-center">
                              {storeName(pin.storeId)}
                            </span>
                            {pin.locked && (
                              <StatusBadge tone="danger">Bloqueado</StatusBadge>
                            )}
                            {canResetPin(actor, row) && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={locked}
                                aria-label={`Restablecer el PIN de ${row.name} en ${storeName(pin.storeId)}`}
                                onClick={() =>
                                  setDialog({
                                    kind: 'pin',
                                    member: row,
                                    storeId: pin.storeId,
                                  })
                                }
                              >
                                Restablecer
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    ),
                },
                {
                  header: 'Acciones',
                  cell: (row) =>
                    canEditMember(actor, row) ? (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={locked}
                          aria-label={`Editar a ${row.name}`}
                          onClick={() =>
                            setDialog({ kind: 'edit', member: row })
                          }
                        >
                          Editar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={locked}
                          aria-label={`${row.active ? 'Desactivar' : 'Reactivar'} a ${row.name}`}
                          onClick={() =>
                            setDialog({ kind: 'status', member: row })
                          }
                        >
                          {row.active ? 'Desactivar' : 'Reactivar'}
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Solo lectura
                      </span>
                    ),
                },
              ]}
            />
          )}
        </ResourceView>
      </section>

      <section aria-labelledby="invitations-title" className="grid gap-3">
        <h2 id="invitations-title" className="text-lg font-semibold">
          Invitaciones abiertas
        </h2>
        <ResourceView resource={invitations}>
          {(rows) => (
            <DataTable
              caption="Invitaciones abiertas"
              emptyMessage="No hay invitaciones pendientes."
              rows={rows}
              columns={[
                {
                  header: 'Correo',
                  cell: (row) => (
                    <div className="grid">
                      <span>{row.email}</span>
                      <span className="text-xs text-muted-foreground">
                        Invitó {row.invitedByName}
                      </span>
                    </div>
                  ),
                },
                { header: 'Roles', cell: (row) => describeRoles(row.roles) },
                {
                  header: 'Locales',
                  cell: (row) => describeStores(row.storeIds, stores),
                },
                {
                  header: 'Estado',
                  cell: (row) => (
                    <div className="grid justify-items-start gap-1">
                      <StatusBadge
                        tone={row.status === 'expired' ? 'danger' : 'warning'}
                      >
                        {row.status === 'expired' ? 'Vencida' : 'Pendiente'}
                      </StatusBadge>
                      <span className="text-xs text-muted-foreground">
                        {row.status === 'expired' ? 'Venció' : 'Vence'}{' '}
                        {formatDateTime(row.expiresAt)}
                      </span>
                    </div>
                  ),
                },
                {
                  header: 'Acciones',
                  cell: (row) =>
                    canManageInvitation(actor, row) ? (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={locked || resend.pending}
                          aria-label={`Reenviar la invitación de ${row.email}`}
                          onClick={() =>
                            void resend.run(async () => {
                              setMessage(null);
                              try {
                                const sent =
                                  await api.request<InvitationSentResponse>(
                                    path(`/invitations/${row.id}/resend`),
                                    { method: 'POST' },
                                  );
                                setMessage(sentMessage(sent));
                              } finally {
                                void invitations.reload();
                              }
                            })
                          }
                        >
                          Reenviar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={locked}
                          aria-label={`Revocar la invitación de ${row.email}`}
                          onClick={() =>
                            setDialog({ kind: 'revoke', invitation: row })
                          }
                        >
                          Revocar
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Solo lectura
                      </span>
                    ),
                },
              ]}
            />
          )}
        </ResourceView>
      </section>

      {dialog?.kind === 'invite' && (
        <InviteDialog
          path={path('/invitations')}
          actor={actor}
          stores={assignableStores(actor, stores)}
          onClose={close}
          onSent={(sent) => done(sentMessage(sent))}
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
            done({
              tone: 'success',
              text: `Guardamos los cambios de ${dialog.member.name}.`,
            })
          }
          onStale={stale}
        />
      )}
      {dialog?.kind === 'status' && (
        <Confirm
          title={`${dialog.member.active ? 'Desactivar' : 'Reactivar'} a ${dialog.member.name}`}
          description={
            dialog.member.active
              ? 'Pierde el acceso a este negocio de inmediato. No se borra nada.'
              : 'Vuelve a entrar con los mismos roles y locales.'
          }
          confirmLabel={dialog.member.active ? 'Desactivar' : 'Reactivar'}
          destructive={dialog.member.active}
          onClose={close}
          onStale={stale}
          onConfirm={async () => {
            const body: UpdateMemberRequest = {
              active: !dialog.member.active,
              revision: dialog.member.revision,
            };
            await api.request(path(`/members/${dialog.member.membershipId}`), {
              method: 'PATCH',
              body,
            });
            done({
              tone: 'success',
              text: `${dialog.member.name} quedó ${dialog.member.active ? 'sin acceso' : 'con acceso'}.`,
            });
          }}
        />
      )}
      {dialog?.kind === 'pin' && (
        <Confirm
          title={`Restablecer el PIN de ${dialog.member.name}`}
          description={`Se borra su PIN de ${storeName(dialog.storeId)}. Tendrá que crear uno nuevo en «Mi cuenta».`}
          confirmLabel="Restablecer PIN"
          destructive
          onClose={close}
          onStale={stale}
          onConfirm={async () => {
            await api.request(
              path(
                `/stores/${dialog.storeId}/members/${dialog.member.membershipId}/pin`,
              ),
              { method: 'DELETE' },
            );
            done({
              tone: 'success',
              text: `Restablecimos el PIN de ${dialog.member.name}.`,
            });
          }}
        />
      )}
      {dialog?.kind === 'revoke' && (
        <Confirm
          title="Revocar la invitación"
          description={`El enlace enviado a ${dialog.invitation.email} dejará de servir.`}
          confirmLabel="Revocar"
          destructive
          onClose={close}
          onStale={stale}
          onConfirm={async () => {
            await api.request(
              path(`/invitations/${dialog.invitation.id}/revoke`),
              { method: 'POST' },
            );
            done({ tone: 'success', text: 'Revocamos la invitación.' });
          }}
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

function Confirm({
  title,
  description,
  confirmLabel,
  destructive,
  onClose,
  onConfirm,
  onStale,
}: {
  title: string;
  description: string;
  confirmLabel: ReactNode;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  onStale: (message: string) => void;
}) {
  const { pending, error, run } = useAction();
  return (
    <Modal title={title} description={description} onClose={onClose}>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          type="button"
          variant={destructive ? 'destructive' : 'default'}
          disabled={pending}
          onClick={() =>
            void run(async () => {
              try {
                await onConfirm();
              } catch (caught) {
                if (!isStale(caught)) throw caught;
                onStale(caught.message);
              }
            })
          }
        >
          {pending ? 'Enviando…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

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
        <SubmitButton pending={isSubmitting}>Enviar invitación</SubmitButton>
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
      title={`Editar a ${member.name}`}
      description={member.email}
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
        <SubmitButton pending={isSubmitting} pendingLabel="Guardando…">
          Guardar cambios
        </SubmitButton>
      </form>
    </Modal>
  );
}
