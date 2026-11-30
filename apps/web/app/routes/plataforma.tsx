import {
  BUSINESS_STATUSES,
  type BusinessStatus,
  type CreateBusinessResponse,
  type EmailDelivery,
  type InviteOwnerResponse,
  type MeResponse,
  type OwnerState,
  type Page,
  type PlatformBusinessDto,
} from '@app/types';
import { cleanLine, formatRut } from '@app/utils';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ShieldAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { RequireSession } from '@/components/auth/require-session';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { DataTable } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState, Loading } from '@/components/shared/feedback';
import { SelectField, TextareaField } from '@/components/shared/form-controls';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { usePaged } from '@/hooks/use-paged';
import { api } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { formatDateTime } from '@/lib/format';
import { BUSINESS_STATUS_LABELS } from '@/lib/labels';
import {
  newBusinessSchema,
  ownerInviteSchema,
  reactivateSchema,
  suspendSchema,
} from '@/lib/validation';

// Área del operador: sin menú de negocio y sin acceso a los datos de ninguno.
export const Route = createFileRoute('/plataforma')({
  ssr: false,
  component: () => (
    <RequireSession>{(me) => <PlatformArea me={me} />}</RequireSession>
  ),
});

function PlatformArea({ me }: { me: MeResponse }) {
  return (
    <main className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-6 p-4 lg:p-8">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <p className="mr-auto min-w-0 truncate text-sm text-muted-foreground">
          {me.user.email}
        </p>
        {me.memberships.length > 0 && (
          <Button asChild variant="ghost">
            <Link to="/inicio">Ir a mi negocio</Link>
          </Button>
        )}
        <Button asChild variant="ghost">
          <Link to="/cuenta">Mi cuenta</Link>
        </Button>
        <SignOutButton />
      </div>
      {me.user.isPlatformAdmin ? (
        <Businesses />
      ) : (
        <>
          <h1 className="sr-only">Sin acceso</h1>
          <EmptyState
            icon={ShieldAlert}
            title="Sin acceso"
            description="Esta área es solo para el operador de la plataforma."
          />
        </>
      )}
    </main>
  );
}

const OWNER_STATES: Record<
  OwnerState,
  { label: string; tone: 'success' | 'warning' | 'danger' }
> = {
  active: { label: 'Dueño activo', tone: 'success' },
  invited: { label: 'Invitación enviada', tone: 'warning' },
  invitation_expired: { label: 'Invitación vencida', tone: 'danger' },
  none: { label: 'Sin dueño', tone: 'danger' },
};

interface Message {
  tone: 'success' | 'warning';
  text: string;
}

function deliveryMessage(
  delivery: EmailDelivery,
  done: string,
  email: string,
): Message {
  return delivery === 'queued'
    ? { tone: 'success', text: `${done} Enviamos la invitación a ${email}.` }
    : {
        tone: 'warning',
        text: `${done} Pero no pudimos enviar el correo a ${email}: usa «Invitar dueño» para reenviarlo.`,
      };
}

type Dialog = {
  kind: 'suspend' | 'reactivate' | 'invite';
  business: PlatformBusinessDto;
};

function Businesses() {
  const [filters, setFilters] = useState<{
    q: string;
    status: BusinessStatus | '';
  }>({ q: '', status: '' });
  const list = usePaged(`${filters.status}|${filters.q}`, (cursor) =>
    api.request<Page<PlatformBusinessDto>>('/platform/businesses', {
      query: {
        q: filters.q,
        status: filters.status || undefined,
        cursor,
      },
    }),
  );
  const [message, setMessage] = useState<Message | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const done = (next: Message) => {
    setDialog(null);
    setMessage(next);
    void list.reload();
  };

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setFilters({
      q: cleanLine(String(data.get('q') ?? '')),
      status: String(data.get('status') ?? '') as BusinessStatus | '',
    });
  }

  return (
    <>
      <PageHeader
        title="Plataforma"
        description="El operador crea cada negocio e invita a su primer dueño."
      />
      <NewBusiness onCreated={done} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <section aria-labelledby="businesses-title" className="grid gap-3">
        <h2 id="businesses-title" className="text-lg font-semibold">
          Negocios
        </h2>
        <form
          role="search"
          method="post"
          onSubmit={search}
          className="grid items-end gap-3 sm:grid-cols-[1fr_12rem_auto]"
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Buscar por nombre
            <Input name="q" type="search" maxLength={100} />
          </label>
          <SelectField label="Estado" name="status" defaultValue="">
            <option value="">Todos</option>
            {BUSINESS_STATUSES.map((status) => (
              <option key={status} value={status}>
                {BUSINESS_STATUS_LABELS[status]}
              </option>
            ))}
          </SelectField>
          <Button type="submit" variant="outline">
            Buscar
          </Button>
        </form>

        {list.error !== null && (
          <ErrorState error={list.error} onRetry={() => void list.retry()} />
        )}
        {list.items === null ? (
          list.error === null && <Loading />
        ) : (
          <DataTable
            caption="Negocios"
            emptyMessage={
              filters.q || filters.status
                ? 'Ningún negocio coincide con la búsqueda.'
                : 'Todavía no hay negocios. Crea el primero.'
            }
            rows={list.items}
            columns={[
              {
                header: 'Negocio',
                cell: (row) => (
                  <div className="grid">
                    <span className="font-medium">{row.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {row.rut ? `${formatRut(row.rut)} · ` : ''}
                      creado el {formatDateTime(row.createdAt)}
                    </span>
                  </div>
                ),
              },
              {
                header: 'Dueño',
                cell: (row) => (
                  <div className="grid justify-items-start gap-1">
                    <span>{row.owner.name ?? row.owner.email ?? '—'}</span>
                    {row.owner.name && (
                      <span className="text-xs text-muted-foreground">
                        {row.owner.email}
                      </span>
                    )}
                    <StatusBadge tone={OWNER_STATES[row.owner.state].tone}>
                      {OWNER_STATES[row.owner.state].label}
                    </StatusBadge>
                  </div>
                ),
              },
              {
                header: 'Estado',
                cell: (row) => (
                  <StatusBadge
                    tone={row.status === 'active' ? 'success' : 'danger'}
                  >
                    {BUSINESS_STATUS_LABELS[row.status]}
                  </StatusBadge>
                ),
              },
              {
                header: 'Acciones',
                cell: (row) => (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Invitar dueño a ${row.name}`}
                      onClick={() =>
                        setDialog({ kind: 'invite', business: row })
                      }
                    >
                      Invitar dueño
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`${row.status === 'active' ? 'Suspender' : 'Reactivar'} ${row.name}`}
                      onClick={() =>
                        setDialog({
                          kind:
                            row.status === 'active' ? 'suspend' : 'reactivate',
                          business: row,
                        })
                      }
                    >
                      {row.status === 'active' ? 'Suspender' : 'Reactivar'}
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
        {list.nextCursor && (
          <Button
            type="button"
            variant="outline"
            className="justify-self-center"
            disabled={list.loading}
            onClick={() => void list.loadMore()}
          >
            {list.loading ? 'Cargando…' : 'Cargar más'}
          </Button>
        )}
      </section>

      {dialog?.kind === 'invite' && (
        <InviteOwner
          business={dialog.business}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {(dialog?.kind === 'suspend' || dialog?.kind === 'reactivate') && (
        <ChangeStatus
          action={dialog.kind}
          business={dialog.business}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </>
  );
}

function NewBusiness({ onCreated }: { onCreated: (message: Message) => void }) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(newBusinessSchema),
    defaultValues: { name: '', rut: '', ownerEmail: '' },
  });

  const submit = handleSubmit(async ({ name, rut, ownerEmail }) => {
    setFailure(null);
    try {
      const created = await api.request<CreateBusinessResponse>(
        '/platform/businesses',
        {
          method: 'POST',
          body: { name, rut: rut || null, ownerEmail },
        },
      );
      reset();
      onCreated(
        deliveryMessage(
          created.delivery,
          `Creamos «${created.business.name}».`,
          ownerEmail,
        ),
      );
    } catch (error) {
      setFailure(
        applyFormErrors(setError, error, ['name', 'rut', 'ownerEmail']),
      );
    }
  });

  return (
    <Card>
      <CardContent className="grid gap-4">
        <h2 className="text-lg font-semibold">Crear un negocio</h2>
        <form
          noValidate
          method="post"
          className="grid items-start gap-4 sm:grid-cols-3"
          onSubmit={submit}
        >
          <FormField
            label="Nombre del negocio"
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <FormField
            label="RUT (opcional)"
            autoComplete="off"
            placeholder="12.345.678-5"
            error={errors.rut?.message}
            {...register('rut')}
          />
          <FormField
            label="Correo del dueño"
            type="email"
            autoComplete="off"
            error={errors.ownerEmail?.message}
            {...register('ownerEmail')}
          />
          {failure && (
            <Notice tone="error" className="sm:col-span-3">
              {failure}
            </Notice>
          )}
          <SubmitButton
            pending={isSubmitting}
            pendingLabel="Creando…"
            className="sm:col-start-3 sm:justify-self-end"
          >
            Crear e invitar
          </SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

interface DialogProps {
  business: PlatformBusinessDto;
  onClose: () => void;
  onDone: (message: Message) => void;
}

function InviteOwner({ business, onClose, onDone }: DialogProps) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(ownerInviteSchema),
    defaultValues: {
      // Con una invitación abierta, enviar la misma dirección la reenvía.
      email:
        business.owner.state === 'active' ? '' : (business.owner.email ?? ''),
    },
  });

  const submit = handleSubmit(async ({ email }) => {
    setFailure(null);
    try {
      const sent = await api.request<InviteOwnerResponse>(
        `/platform/businesses/${business.id}/owner-invitations`,
        { method: 'POST', body: { email } },
      );
      onDone(
        deliveryMessage(sent.delivery, 'Invitación de dueño lista.', email),
      );
    } catch (error) {
      setFailure(applyFormErrors(setError, error, ['email']));
    }
  });

  return (
    <Modal
      title="Invitar dueño"
      description={`${business.name}. Si esa dirección ya tiene una invitación abierta, se reenvía con un enlace nuevo.`}
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Correo del dueño"
          type="email"
          autoComplete="off"
          error={errors.email?.message}
          {...register('email')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <SubmitButton pending={isSubmitting}>Enviar invitación</SubmitButton>
      </form>
    </Modal>
  );
}

function ChangeStatus({
  action,
  business,
  onClose,
  onDone,
}: DialogProps & { action: 'suspend' | 'reactivate' }) {
  const suspend = action === 'suspend';
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(suspend ? suspendSchema : reactivateSchema),
    defaultValues: { reason: '' },
  });

  const submit = handleSubmit(async ({ reason }) => {
    setFailure(null);
    try {
      await api.request(`/platform/businesses/${business.id}/${action}`, {
        method: 'POST',
        body: reason ? { reason } : {},
      });
      onDone({
        tone: 'success',
        text: `«${business.name}» quedó ${suspend ? 'suspendido' : 'activo'}.`,
      });
    } catch (error) {
      setFailure(applyFormErrors(setError, error, ['reason']));
    }
  });

  return (
    <Modal
      title={suspend ? 'Suspender negocio' : 'Reactivar negocio'}
      description={
        suspend
          ? `${business.name} quedará en solo lectura: podrá consultar, pero no cambiar nada.`
          : `${business.name} volverá a funcionar con normalidad.`
      }
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <TextareaField
          label={suspend ? 'Motivo' : 'Motivo (opcional)'}
          error={errors.reason?.message}
          {...register('reason')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <SubmitButton
          pending={isSubmitting}
          variant={suspend ? 'destructive' : 'default'}
        >
          {suspend ? 'Suspender' : 'Reactivar'}
        </SubmitButton>
      </form>
    </Modal>
  );
}
