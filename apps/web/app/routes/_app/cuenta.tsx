import type { CashierCandidate, MeResponse } from '@app/types';
import { PASSWORD_MIN_LENGTH } from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { SelectField } from '@/components/shared/form-controls';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { SubmitButton } from '@/components/shared/submit-button';
import { Card, CardContent } from '@/components/ui/card';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useAuth } from '@/lib/auth';
import { authClient, toBetterAuthApiError } from '@/lib/auth-client';
import {
  businessPath,
  useOptionalBusiness,
  type CurrentBusiness,
} from '@/lib/business';
import { errorMessage } from '@/lib/form-errors';
import { changePasswordSchema, pinFormSchema } from '@/lib/validation';

export const Route = createFileRoute('/_app/cuenta')({
  component: AccountPage,
});

function AccountPage() {
  const { state } = useAuth();
  const business = useOptionalBusiness();
  // Bajo `RequireSession` siempre está lista.
  if (state.status !== 'ready') return null;
  const me: MeResponse = state.me;

  return (
    <>
      <PageHeader title="Mi cuenta" description={me.user.email} />
      {me.acting ? (
        <Notice tone="warning">
          Hay un cajero activo en este equipo. Para cambiar la clave o el PIN,
          cierra sesión e ingresa con tu cuenta.
        </Notice>
      ) : (
        <>
          <ChangePassword email={me.user.email} />
          {business && <StorePin business={business} />}
        </>
      )}
    </>
  );
}

const EMPTY_PASSWORDS = {
  currentPassword: '',
  newPassword: '',
  confirmation: '',
};

function ChangePassword({ email }: { email: string }) {
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: EMPTY_PASSWORDS,
  });

  const submit = handleSubmit(async ({ currentPassword, newPassword }) => {
    setFailure(null);
    setDone(false);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (result.error) throw toBetterAuthApiError(result.error);
      reset(EMPTY_PASSWORDS);
      setDone(true);
    } catch (error) {
      setFailure(
        applyFormErrors(setError, error, ['currentPassword', 'newPassword']),
      );
    }
  });

  return (
    <Card className="max-w-xl">
      <CardContent className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold">Cambiar la clave</h2>
          <p className="text-sm text-muted-foreground">
            Al cambiarla se cierran tus sesiones en otros equipos. Usa al menos{' '}
            {PASSWORD_MIN_LENGTH} caracteres; una frase funciona bien.
          </p>
        </div>
        <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
          <input
            type="email"
            autoComplete="username"
            value={email}
            readOnly
            hidden
          />
          <FormField
            label="Clave actual"
            type="password"
            autoComplete="current-password"
            error={errors.currentPassword?.message}
            {...register('currentPassword')}
          />
          <FormField
            label="Clave nueva"
            type="password"
            autoComplete="new-password"
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />
          <FormField
            label="Repite la clave nueva"
            type="password"
            autoComplete="new-password"
            error={errors.confirmation?.message}
            {...register('confirmation')}
          />
          {failure && <Notice tone="error">{failure}</Notice>}
          {done && <Notice tone="success">Tu clave quedó cambiada.</Notice>}
          <SubmitButton
            pending={isSubmitting}
            pendingLabel="Guardando…"
            className="justify-self-start"
          >
            Cambiar la clave
          </SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

function StorePin({ business }: { business: CurrentBusiness }) {
  const stores = business.stores.filter((store) => store.active);
  const [storeId, setStoreId] = useState(business.store?.id ?? '');
  const selected = stores.find((store) => store.id === storeId) ?? stores[0];

  return (
    <Card className="max-w-xl">
      <CardContent className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="text-lg font-semibold">Mi PIN de caja</h2>
          <p className="text-sm text-muted-foreground">
            En {business.membership.businessName}. Sirve para turnarse en el
            equipo de la caja; es distinto en cada local y no reemplaza tu
            clave.
          </p>
        </div>
        {!selected ? (
          <p className="text-sm text-muted-foreground">
            No tienes locales activos.
          </p>
        ) : (
          <>
            <SelectField
              label="Local del PIN"
              value={selected.id}
              onChange={(event) => setStoreId(event.target.value)}
            >
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </SelectField>
            <PinForm
              key={selected.id}
              path={businessPath(
                business.membership.businessId,
                `/stores/${selected.id}`,
              )}
              membershipId={business.membership.membershipId}
              storeName={selected.name}
              readOnly={business.readOnly}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

const EMPTY_PIN = { pin: '', confirmation: '', currentPassword: '' };

function PinForm({
  path,
  membershipId,
  storeName,
  readOnly,
}: {
  path: string;
  membershipId: string;
  storeName: string;
  readOnly: boolean;
}) {
  // La lista de cajeros del local dice si ya tengo PIN y si está bloqueado.
  const cashiers = useResource(path, () =>
    api.request<CashierCandidate[]>(`${path}/cashiers`),
  );
  const own = cashiers.data?.find((item) => item.membershipId === membershipId);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(pinFormSchema),
    defaultValues: EMPTY_PIN,
  });

  const submit = handleSubmit(async ({ pin, currentPassword }) => {
    setFailure(null);
    setDone(false);
    try {
      await api.request(`${path}/pin`, {
        method: 'PUT',
        body: { pin, currentPassword },
      });
      reset(EMPTY_PIN);
      setDone(true);
      await cashiers.reload();
    } catch (error) {
      setFailure(applyFormErrors(setError, error, ['pin', 'currentPassword']));
    }
  });

  const pinProps = {
    type: 'password',
    inputMode: 'numeric',
    autoComplete: 'off',
    maxLength: 6,
    readOnly,
  } as const;

  return (
    <>
      <p role="status" className="text-sm font-medium">
        {cashiers.error !== null
          ? `No pudimos revisar tu PIN. ${errorMessage(cashiers.error)}`
          : !own
            ? 'Revisando tu PIN…'
            : own.locked
              ? 'Tu PIN de este local está bloqueado. Crea uno nuevo aquí.'
              : own.hasPin
                ? 'Ya tienes un PIN en este local. Puedes reemplazarlo.'
                : 'Todavía no tienes PIN en este local.'}
      </p>
      {readOnly && (
        <p className="text-sm text-muted-foreground">
          El negocio está suspendido: no se puede cambiar el PIN.
        </p>
      )}
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="PIN nuevo (4 a 6 dígitos)"
          error={errors.pin?.message}
          {...pinProps}
          {...register('pin')}
        />
        <FormField
          label="Repite el PIN"
          error={errors.confirmation?.message}
          {...pinProps}
          {...register('confirmation')}
        />
        <FormField
          label="Tu clave de la cuenta"
          type="password"
          autoComplete="current-password"
          readOnly={readOnly}
          error={errors.currentPassword?.message}
          {...register('currentPassword')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        {done && (
          <Notice tone="success">Guardamos tu PIN de {storeName}.</Notice>
        )}
        <SubmitButton
          pending={isSubmitting}
          pendingLabel="Guardando…"
          disabled={readOnly}
          className="justify-self-start"
        >
          Guardar PIN
        </SubmitButton>
      </form>
    </>
  );
}
