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
import { createFileRoute } from '@tanstack/react-router';
import {
  Building2,
  CirclePause,
  CirclePlay,
  MailPlus,
  Plus,
  SearchX,
  ShieldAlert,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { RequireSession } from '@/components/auth/require-session';
import { Shell } from '@/components/layout/shell';
import { Avatar } from '@/components/shared/avatar';
import { DataTable } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import {
  ClearFilters,
  FilterMenu,
  SearchField,
  Toolbar,
} from '@/components/shared/filters';
import { FormActions } from '@/components/shared/form-actions';
import { TextareaField } from '@/components/shared/form-controls';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { RowMenu } from '@/components/shared/row-menu';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { usePaged } from '@/hooks/use-paged';
import { api } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { formatDateTime } from '@/lib/format';
import { BUSINESS_STATUS_LABELS } from '@/lib/labels';
import { toast } from '@/lib/toast';
import {
  newBusinessSchema,
  ownerInviteSchema,
  reactivateSchema,
  suspendSchema,
} from '@/lib/validation';

// Área del operador, sin acceso a los datos de ningún negocio.
export const Route = createFileRoute('/plataforma')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    q: typeof search.q === 'string' && search.q !== '' ? search.q : undefined,
    estado: BUSINESS_STATUSES.find((status) => status === search.estado),
  }),
  ssr: false,
  component: () => (
    <RequireSession>{(me) => <PlatformArea me={me} />}</RequireSession>
  ),
});

interface Search {
  q?: string;
  estado?: BusinessStatus;
}

function PlatformArea({ me }: { me: MeResponse }) {
  const allowed = me.user.isPlatformAdmin;
  return (
    <Shell me={me} business={null} platform={allowed}>
      {allowed ? (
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
    </Shell>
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

/** Avisa cómo salió algo que envía una invitación. */
function announce(delivery: EmailDelivery, done: string, email: string) {
  if (delivery === 'queued') {
    toast(`${done} Enviamos la invitación a ${email}.`);
  } else {
    toast(
      `${done} Pero no pudimos enviar el correo a ${email}: usa «Invitar dueño» para reenviarlo.`,
      'warning',
    );
  }
}

type Dialog =
  | { kind: 'create' }
  | {
      kind: 'suspend' | 'reactivate' | 'invite';
      business: PlatformBusinessDto;
    };

function Businesses() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const query = { q: search.q, status: search.estado };
  const list = usePaged(
    '/platform/businesses',
    JSON.stringify(query),
    (cursor) =>
      api.request<Page<PlatformBusinessDto>>('/platform/businesses', {
        query: { ...query, cursor },
      }),
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const filtered = search.q !== undefined || search.estado !== undefined;

  const setFilter = (name: keyof Search, value: string) =>
    void navigate({
      search: (current) => ({ ...current, [name]: value || undefined }),
      replace: true,
    });
  const close = () => setDialog(null);
  const done = () => {
    close();
    void list.reload();
  };

  return (
    <>
      <PageHeader
        title="Negocios"
        actions={
          <Button type="button" onClick={() => setDialog({ kind: 'create' })}>
            <Plus aria-hidden />
            Crear negocio
          </Button>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Toolbar>
          <SearchField
            label="Buscar un negocio por nombre"
            placeholder="Buscar por nombre"
            value={search.q ?? ''}
            onSearch={(q) => setFilter('q', cleanLine(q))}
          />
          <FilterMenu
            label="Estado"
            value={search.estado ?? ''}
            onChange={(value) => setFilter('estado', value)}
            options={[
              { value: '', label: 'Todos los estados' },
              ...BUSINESS_STATUSES.map((status) => ({
                value: status,
                label: `${BUSINESS_STATUS_LABELS[status]}s`,
              })),
            ]}
          />
          <ClearFilters
            visible={filtered}
            onClear={() => void navigate({ search: {}, replace: true })}
          />
        </Toolbar>
        <PagedView
          list={list}
          loading={<ListSkeleton label="Cargando los negocios…" media />}
        >
          {(rows) =>
            rows.length > 0 ? (
              <BusinessTable rows={rows} onAction={setDialog} />
            ) : filtered ? (
              <EmptyState
                icon={SearchX}
                title="Ningún negocio coincide con la búsqueda"
                description="Prueba con otra parte del nombre o quita el filtro."
              />
            ) : (
              <EmptyState
                icon={Building2}
                title="Todavía no hay negocios"
                description="Crea el primero con el correo de su dueño: recibe una invitación para entrar."
              />
            )
          }
        </PagedView>
      </div>

      {dialog?.kind === 'create' && (
        <NewBusiness onClose={close} onDone={done} />
      )}
      {dialog?.kind === 'invite' && (
        <InviteOwner business={dialog.business} onClose={close} onDone={done} />
      )}
      {(dialog?.kind === 'suspend' || dialog?.kind === 'reactivate') && (
        <ChangeStatus
          action={dialog.kind}
          business={dialog.business}
          onClose={close}
          onDone={done}
        />
      )}
    </>
  );
}

function BusinessTable({
  rows,
  onAction,
}: {
  rows: PlatformBusinessDto[];
  onAction: (dialog: Dialog) => void;
}) {
  return (
    <DataTable
      caption="Negocios"
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          header: 'Negocio',
          cell: (row) => (
            <div className="flex items-center gap-3">
              <Avatar name={row.name} square />
              <div className="grid min-w-0 justify-items-start gap-0.5">
                <span className="font-medium wrap-anywhere">{row.name}</span>
                <span className="text-xs text-muted-foreground">
                  {row.rut ? formatRut(row.rut) : 'Sin RUT'}
                </span>
                {row.status !== 'active' && (
                  <StatusBadge tone="danger">
                    {BUSINESS_STATUS_LABELS[row.status]}
                  </StatusBadge>
                )}
              </div>
            </div>
          ),
        },
        {
          header: 'Dueño',
          from: 'md',
          cell: ({ owner }) => (
            <div className="grid min-w-0 justify-items-start gap-0.5">
              <span className="wrap-anywhere">
                {owner.name ?? owner.email ?? 'Sin dueño'}
              </span>
              {owner.name && (
                <span className="text-xs break-all text-muted-foreground">
                  {owner.email}
                </span>
              )}
              {owner.state !== 'active' && owner.state !== 'none' && (
                <StatusBadge tone={OWNER_STATES[owner.state].tone}>
                  {OWNER_STATES[owner.state].label}
                </StatusBadge>
              )}
            </div>
          ),
        },
        {
          header: 'Creado',
          from: 'lg',
          cell: (row) => (
            <time dateTime={row.createdAt} className="text-muted-foreground">
              {formatDateTime(row.createdAt)}
            </time>
          ),
        },
        {
          header: 'Acciones',
          hideHeader: true,
          className: 'w-12 text-right',
          cell: (row) => (
            <RowMenu label={`Acciones de ${row.name}`}>
              <DropdownMenuItem
                onSelect={() => onAction({ kind: 'invite', business: row })}
              >
                <MailPlus aria-hidden />
                Invitar dueño
              </DropdownMenuItem>
              {row.status === 'active' ? (
                <DropdownMenuItem
                  destructive
                  onSelect={() => onAction({ kind: 'suspend', business: row })}
                >
                  <CirclePause aria-hidden />
                  Suspender
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onSelect={() =>
                    onAction({ kind: 'reactivate', business: row })
                  }
                >
                  <CirclePlay aria-hidden />
                  Reactivar
                </DropdownMenuItem>
              )}
            </RowMenu>
          ),
        },
      ]}
    />
  );
}

function NewBusiness({ onClose, onDone }: Omit<DialogProps, 'business'>) {
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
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
      announce(
        created.delivery,
        `Creamos «${created.business.name}».`,
        ownerEmail,
      );
      onDone();
    } catch (error) {
      setFailure(
        applyFormErrors(setError, error, ['name', 'rut', 'ownerEmail']),
      );
    }
  });

  return (
    <Modal
      title="Crear negocio"
      description="El dueño recibe una invitación por correo; con ella crea sus locales y elige los módulos."
      onClose={onClose}
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Nombre del negocio"
          autoComplete="off"
          data-autofocus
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
        {failure && <Notice tone="error">{failure}</Notice>}
        <FormActions onClose={onClose}>
          <SubmitButton pending={isSubmitting} pendingLabel="Creando…">
            Crear e invitar
          </SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}

interface DialogProps {
  business: PlatformBusinessDto;
  onClose: () => void;
  onDone: () => void;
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
      announce(sent.delivery, 'Invitación de dueño lista.', email);
      onDone();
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
        <FormActions onClose={onClose}>
          <SubmitButton pending={isSubmitting}>Enviar invitación</SubmitButton>
        </FormActions>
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
      toast(`«${business.name}» quedó ${suspend ? 'suspendido' : 'activo'}.`);
      onDone();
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
        <FormActions onClose={onClose}>
          <SubmitButton
            pending={isSubmitting}
            pendingLabel="Guardando…"
            variant={suspend ? 'destructive' : 'default'}
          >
            {suspend ? 'Suspender' : 'Reactivar'}
          </SubmitButton>
        </FormActions>
      </form>
    </Modal>
  );
}
