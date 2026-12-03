import type { BusinessDto, StoreDto } from '@app/types';
import { formatRut } from '@app/utils';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { ModulesForm } from '@/components/settings/modules-form';
import { StoreForm, timezoneLabel } from '@/components/settings/store-form';
import { DataTable } from '@/components/shared/data-table';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAction } from '@/hooks/use-action';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useAuth } from '@/lib/auth';
import { businessPath, useBusiness, useChangeLock } from '@/lib/business';
import { businessSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/ajustes')({
  component: SettingsPage,
});

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

function SettingsPage() {
  const { stores } = useBusiness();
  // Se decide al entrar: así la bienvenida no desaparece al crear el local.
  const [welcome, setWelcome] = useState(() => stores.length === 0);

  return welcome ? (
    <Welcome onFinish={() => setWelcome(false)} />
  ) : (
    <Settings />
  );
}

/** Primer ingreso (D7): el negocio nace sin locales ni módulos. */
function Welcome({ onFinish }: { onFinish: () => void }) {
  const { business, membership, stores, readOnly, reload } = useBusiness();
  const hasStore = stores.length > 0;

  return (
    <>
      <PageHeader
        title={`Bienvenido a ${business.name}`}
        description="Dos pasos para empezar. Después puedes cambiar todo en Ajustes."
      />
      <Section title="1. Crea tu primer local">
        {hasStore ? (
          <Notice tone="success">
            Listo: «{stores[0]?.name}» quedó creado.
          </Notice>
        ) : readOnly ? (
          <p className="text-sm text-muted-foreground">
            No se pueden crear locales mientras el negocio esté suspendido.
          </p>
        ) : (
          <StoreForm
            path={businessPath(membership.businessId, '/stores')}
            submitLabel="Crear local"
            onSaved={reload}
          />
        )}
      </Section>
      <Section
        title="2. Elige los módulos"
        description="Activa lo que tu negocio necesita."
      >
        {hasStore ? (
          <>
            <ModulesForm />
            <Button asChild className="justify-self-start">
              <Link to="/inicio" onClick={onFinish}>
                Terminar e ir al inicio
              </Link>
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Primero crea tu local.
          </p>
        )}
      </Section>
    </>
  );
}

interface Message {
  tone: 'success' | 'error';
  text: string;
}

function Settings() {
  const { business } = useBusiness();
  const { accountRequired } = useChangeLock('settings.manage');
  const [businessMessage, setBusinessMessage] = useState<Message | null>(null);

  return (
    <>
      <PageHeader
        title="Ajustes"
        description="Datos, locales y módulos del negocio."
      />
      {accountRequired && (
        <Notice tone="warning" static>
          <strong>Hay un cajero activo.</strong> Puedes consultar los ajustes,
          pero no cambiarlos. Para editar el negocio, sus locales o sus módulos,
          cierra sesión e ingresa con tu cuenta.
        </Notice>
      )}
      <Section title="Datos del negocio">
        {businessMessage && (
          <Notice tone={businessMessage.tone}>{businessMessage.text}</Notice>
        )}
        {/* Con cada revisión nueva el formulario parte de lo guardado. */}
        <BusinessForm key={business.revision} onMessage={setBusinessMessage} />
      </Section>
      <Stores />
      <Section
        title="Módulos"
        description="Las secciones de un módulo apagado no se muestran. No se borra nada."
      >
        <ModulesForm />
      </Section>
    </>
  );
}

function BusinessForm({
  onMessage,
}: {
  onMessage: (message: Message | null) => void;
}) {
  const { business, reload } = useBusiness();
  const { locked } = useChangeLock('settings.manage');
  const { refresh } = useAuth();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      name: business.name,
      rut: business.rut ? formatRut(business.rut) : '',
    },
  });

  const submit = handleSubmit(async ({ name, rut }) => {
    setFailure(null);
    onMessage(null);
    try {
      await api.request<BusinessDto>(businessPath(business.id), {
        method: 'PATCH',
        body: { name, rut: rut || null, revision: business.revision },
      });
      onMessage({ tone: 'success', text: 'Guardamos los datos del negocio.' });
      // El nombre también aparece en el selector de negocio.
      await Promise.all([reload(), refresh()]);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'BUSINESS_CHANGED') {
        onMessage({ tone: 'error', text: error.message });
        await reload();
        return;
      }
      setFailure(applyFormErrors(setError, error, ['name', 'rut']));
    }
  });

  return (
    <form
      noValidate
      method="post"
      className="grid items-start gap-4 sm:grid-cols-2"
      onSubmit={submit}
    >
      <FormField
        label="Nombre del negocio"
        readOnly={locked}
        error={errors.name?.message}
        {...register('name')}
      />
      <FormField
        label="RUT (opcional)"
        placeholder="12.345.678-5"
        readOnly={locked}
        error={errors.rut?.message}
        {...register('rut')}
      />
      {failure && (
        <Notice tone="error" className="sm:col-span-2">
          {failure}
        </Notice>
      )}
      <SubmitButton
        pending={isSubmitting}
        pendingLabel="Guardando…"
        disabled={locked}
        className="justify-self-start"
      >
        Guardar datos
      </SubmitButton>
    </form>
  );
}

type StoreDialog =
  | { kind: 'create' }
  | { kind: 'edit'; store: StoreDto }
  | { kind: 'status'; store: StoreDto };

function Stores() {
  const { membership, stores, reload } = useBusiness();
  const { locked } = useChangeLock('settings.manage');
  const path = businessPath(membership.businessId, '/stores');
  const [dialog, setDialog] = useState<StoreDialog | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  const done = async (next: Message) => {
    await reload();
    setDialog(null);
    setMessage(next);
  };
  const saved = (store: StoreDto) =>
    done({ tone: 'success', text: `Guardamos «${store.name}».` });

  return (
    <Section title="Locales">
      <Button
        type="button"
        className="justify-self-start"
        disabled={locked}
        onClick={() => setDialog({ kind: 'create' })}
      >
        Agregar local
      </Button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <DataTable
        caption="Locales del negocio"
        emptyMessage="Todavía no hay locales."
        rows={stores}
        columns={[
          {
            header: 'Local',
            cell: (row) => (
              <div className="grid">
                <span className="font-medium">{row.name}</span>
                <span className="text-xs text-muted-foreground">
                  {row.address ?? 'Sin dirección'}
                </span>
              </div>
            ),
          },
          {
            header: 'Zona horaria',
            cell: (row) => timezoneLabel(row.timezone),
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
            header: 'Acciones',
            cell: (row) => (
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={locked}
                  aria-label={`Editar el local ${row.name}`}
                  onClick={() => setDialog({ kind: 'edit', store: row })}
                >
                  Editar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={locked}
                  aria-label={`${row.active ? 'Desactivar' : 'Reactivar'} el local ${row.name}`}
                  onClick={() => setDialog({ kind: 'status', store: row })}
                >
                  {row.active ? 'Desactivar' : 'Reactivar'}
                </Button>
              </div>
            ),
          },
        ]}
      />
      {dialog?.kind === 'create' && (
        <Modal title="Agregar local" onClose={() => setDialog(null)}>
          <StoreForm path={path} submitLabel="Crear local" onSaved={saved} />
        </Modal>
      )}
      {dialog?.kind === 'edit' && (
        <Modal title="Editar local" onClose={() => setDialog(null)}>
          <StoreForm
            path={path}
            store={dialog.store}
            submitLabel="Guardar cambios"
            onSaved={saved}
            onStale={(text) => void done({ tone: 'error', text })}
          />
        </Modal>
      )}
      {dialog?.kind === 'status' && (
        <StoreStatus
          path={`${path}/${dialog.store.id}`}
          store={dialog.store}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
    </Section>
  );
}

function StoreStatus({
  path,
  store,
  onClose,
  onDone,
}: {
  path: string;
  store: StoreDto;
  onClose: () => void;
  onDone: (message: Message) => Promise<void>;
}) {
  const { pending, error, run } = useAction();
  const label = store.active ? 'Desactivar' : 'Reactivar';

  return (
    <Modal
      title={`${label} «${store.name}»`}
      description={
        store.active
          ? 'No se podrá operar en este local. Su información se conserva.'
          : 'El local volverá a estar disponible.'
      }
      onClose={onClose}
    >
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          type="button"
          variant={store.active ? 'destructive' : 'default'}
          disabled={pending}
          onClick={() =>
            void run(async () => {
              try {
                await api.request(path, {
                  method: 'PATCH',
                  body: { active: !store.active, revision: store.revision },
                });
              } catch (caught) {
                if (
                  caught instanceof ApiError &&
                  caught.code === 'STORE_CHANGED'
                ) {
                  await onDone({ tone: 'error', text: caught.message });
                  return;
                }
                throw caught;
              }
              await onDone({
                tone: 'success',
                text: `«${store.name}» quedó ${store.active ? 'desactivado' : 'activo'}.`,
              });
            })
          }
        >
          {pending ? 'Guardando…' : label}
        </Button>
      </div>
    </Modal>
  );
}
