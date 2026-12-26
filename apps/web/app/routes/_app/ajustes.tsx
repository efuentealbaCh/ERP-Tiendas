import { DEFAULT_TIMEZONE, type BusinessDto, type StoreDto } from '@app/types';
import { formatRut } from '@app/utils';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CircleCheck, Pencil, Plus, Power } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { LogoSection } from '@/components/settings/logo-section';
import { ModulesForm } from '@/components/settings/modules-form';
import { StoreForm } from '@/components/settings/store-form';
import { timezoneLabel } from '@/lib/labels';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ROW_ACTION } from '@/components/shared/data-table';
import { ItemMenu } from '@/components/shared/item-menu';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { RowMenu } from '@/components/shared/row-menu';
import { Section } from '@/components/shared/section';
import { StatusBadge } from '@/components/shared/status-badge';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useItemActions } from '@/hooks/use-item-actions';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useAuth } from '@/lib/auth';
import { useBusiness, useChangeLock } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { copyAction, type ItemActions } from '@/lib/item-actions';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { businessSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/ajustes')({
  component: SettingsPage,
});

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
      <Section
        title="1. Crea tu primer local"
        description="Cada local lleva sus propias cajas, su stock y su agenda."
      >
        {hasStore ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
            Listo: «{stores[0]?.name}» quedó creado.
          </p>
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

function Settings() {
  const { business } = useBusiness();
  const { accountRequired } = useChangeLock('settings.manage');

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
      <Section
        title="Datos del negocio"
        description="El nombre que ve tu equipo y el RUT de la empresa."
      >
        {/* Con cada revisión nueva el formulario parte de lo guardado. */}
        <BusinessForm key={business.revision} />
      </Section>
      <LogoSection />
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

function BusinessForm() {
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
    try {
      await api.request<BusinessDto>(businessPath(business.id), {
        method: 'PATCH',
        body: { name, rut: rut || null, revision: business.revision },
      });
      toast('Guardamos los datos del negocio.');
      // El nombre también aparece en el selector de negocio.
      await Promise.all([reload(), refresh()]);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'BUSINESS_CHANGED') {
        toast(error.message, 'error');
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
  const { history } = useItemActions();
  const path = businessPath(membership.businessId, '/stores');
  const [dialog, setDialog] = useState<StoreDialog | null>(null);
  const close = () => setDialog(null);

  const saved = async (store: StoreDto) => {
    await reload();
    close();
    toast(`Guardamos «${store.name}».`);
  };
  /** Otra persona cambió el local: se vuelve a cargar y se explica. */
  const stale = async (text: string) => {
    await reload();
    close();
    toast(text, 'error');
  };
  const setActive = async (store: StoreDto) => {
    try {
      await api.request(`${path}/${store.id}`, {
        method: 'PATCH',
        body: { active: !store.active, revision: store.revision },
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'STORE_CHANGED') {
        throw error;
      }
      return stale(error.message);
    }
    await reload();
    close();
    toast(`«${store.name}» quedó ${store.active ? 'desactivado' : 'activo'}.`);
  };

  const actionsOf = (store: StoreDto): ItemActions => [
    {
      label: 'Editar',
      icon: Pencil,
      disabled: locked,
      onSelect: () => setDialog({ kind: 'edit', store }),
    },
    copyAction('la dirección', store.address),
    history(store.id),
    {
      label: store.active ? 'Desactivar' : 'Reactivar',
      icon: Power,
      destructive: store.active,
      disabled: locked,
      onSelect: () => setDialog({ kind: 'status', store }),
    },
  ];

  return (
    <Section
      title="Locales"
      description="Cada local lleva sus propias cajas, su stock y su agenda."
      action={
        <Button
          type="button"
          variant="outline"
          disabled={locked}
          onClick={() => setDialog({ kind: 'create' })}
        >
          <Plus aria-hidden />
          Agregar local
        </Button>
      }
    >
      <ul aria-label="Locales del negocio" className="-mx-3 grid">
        {stores.map((store) => (
          <ItemMenu key={store.id} actions={actionsOf(store)}>
            <li className="relative flex min-h-14 items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm has-[[data-row-action]]:hover:bg-muted data-[state=open]:bg-muted">
              <div className="grid min-w-0 justify-items-start gap-0.5">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  {locked ? (
                    <span className="font-medium wrap-anywhere">
                      {store.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      data-row-action
                      aria-label={`Editar el local ${store.name}`}
                      className={cn(ROW_ACTION, 'min-w-0 wrap-anywhere')}
                      onClick={() => setDialog({ kind: 'edit', store })}
                    >
                      {store.name}
                    </button>
                  )}
                  {!store.active && <StatusBadge>Desactivado</StatusBadge>}
                </span>
                <span className="text-xs wrap-anywhere text-muted-foreground">
                  {store.address ?? 'Sin dirección'}
                  {store.timezone !== DEFAULT_TIMEZONE &&
                    `. Hora de ${timezoneLabel(store.timezone)}`}
                </span>
              </div>
              <RowMenu
                label={`Acciones de ${store.name}`}
                actions={actionsOf(store)}
              />
            </li>
          </ItemMenu>
        ))}
      </ul>
      {dialog?.kind === 'create' && (
        <Modal title="Agregar local" onClose={close}>
          <StoreForm path={path} submitLabel="Crear local" onSaved={saved} />
        </Modal>
      )}
      {dialog?.kind === 'edit' && (
        <Modal title="Editar local" onClose={close}>
          <StoreForm
            path={path}
            store={dialog.store}
            submitLabel="Guardar cambios"
            onSaved={saved}
            onStale={(text) => void stale(text)}
          />
        </Modal>
      )}
      {dialog?.kind === 'status' && (
        <ConfirmDialog
          title={`${dialog.store.active ? 'Desactivar' : 'Reactivar'} «${dialog.store.name}»`}
          description={
            dialog.store.active
              ? 'No se podrá operar en este local. Su información se conserva.'
              : 'El local volverá a estar disponible.'
          }
          confirmLabel={dialog.store.active ? 'Desactivar' : 'Reactivar'}
          destructive={dialog.store.active}
          onClose={close}
          onConfirm={() => setActive(dialog.store)}
        />
      )}
    </Section>
  );
}
