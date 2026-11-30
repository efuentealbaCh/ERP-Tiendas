import type {
  AcceptInvitationResponse,
  InvitationPreviewResponse,
  InvitationUnavailableDetails,
} from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { AuthLayout } from '@/components/layout/auth-layout';
import { ErrorState, Loading } from '@/components/shared/feedback';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { SubmitButton } from '@/components/shared/submit-button';
import { Button } from '@/components/ui/button';
import { useLinkToken } from '@/hooks/use-link-token';
import { useResource } from '@/hooks/use-resource';
import { api, ApiError } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { describeRoles } from '@/lib/labels';
import { browserStorage, BUSINESS_KEY, writeSelection } from '@/lib/selection';
import { acceptInvitationSchema } from '@/lib/validation';

export const Route = createFileRoute('/invitacion')({
  component: InvitationPage,
});

const UNAVAILABLE: Record<InvitationUnavailableDetails['reason'], string> = {
  expired: 'Esta invitación venció. Pide que te la reenvíen.',
  accepted: 'Esta invitación ya se usó. Ingresa con tu correo y tu clave.',
  revoked: 'Esta invitación se anuló. Habla con quien te invitó.',
};

/** Por qué un enlace no sirve, o `null` si el error se puede reintentar. */
function deadEnd(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === 'INVITATION_UNAVAILABLE') {
    const details = error.details as InvitationUnavailableDetails | undefined;
    return (details && UNAVAILABLE[details.reason]) ?? error.message;
  }
  return error.code === 'INVITATION_NOT_FOUND' ||
    error.code === 'VALIDATION_FAILED'
    ? 'El enlace no es válido. Copia el enlace completo del correo o pide que te lo reenvíen.'
    : null;
}

function ToLogin() {
  return (
    <Button asChild variant="outline">
      <Link to="/ingresar">Ir a ingresar</Link>
    </Button>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <AuthLayout title="Invitación no disponible" description="">
      <Notice tone="error">{message}</Notice>
      <ToLogin />
    </AuthLayout>
  );
}

function InvitationPage() {
  const token = useLinkToken();

  if (token === undefined) {
    return (
      <AuthLayout title="Aceptar invitación" description="">
        <Loading label="Revisando el enlace…" />
      </AuthLayout>
    );
  }
  if (token === null) {
    return (
      <Problem message="El enlace no trae la invitación. Ábrelo desde el correo que recibiste." />
    );
  }
  return <Preview key={token} token={token} />;
}

function Preview({ token }: { token: string }) {
  const { data, error, reload } = useResource(token, () =>
    api.request<InvitationPreviewResponse>('/auth/invitations/preview', {
      method: 'POST',
      body: { token },
    }),
  );
  const [unavailable, setUnavailable] = useState<string | null>(null);

  const problem = unavailable ?? deadEnd(error);
  if (problem) return <Problem message={problem} />;
  if (!data) {
    return (
      <AuthLayout title="Aceptar invitación" description="">
        {error === null ? (
          <Loading label="Revisando la invitación…" />
        ) : (
          <ErrorState error={error} onRetry={() => void reload()} />
        )}
      </AuthLayout>
    );
  }
  return (
    <AcceptForm
      token={token}
      invitation={data}
      onUnavailable={setUnavailable}
    />
  );
}

interface FormValues {
  name: string;
  password: string;
  confirmation: string;
}

function AcceptForm({
  token,
  invitation,
  onUnavailable,
}: {
  token: string;
  invitation: InvitationPreviewResponse;
  onUnavailable: (message: string) => void;
}) {
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const [failure, setFailure] = useState<string | null>(null);
  const { accountExists, businessName, storeNames } = invitation;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(acceptInvitationSchema({ accountExists })),
    defaultValues: { name: '', password: '', confirmation: '' },
  });

  const submit = handleSubmit(async ({ name, password }) => {
    setFailure(null);
    try {
      const me = await api.request<AcceptInvitationResponse>(
        '/auth/invitations/accept',
        {
          method: 'POST',
          body: { token, password, ...(accountExists ? {} : { name }) },
        },
      );
      // Se abre en el negocio recién aceptado: el enlace lleva su id antes del
      // punto (D1-B). Si no fuera un id, no se guarda.
      writeSelection(browserStorage(), BUSINESS_KEY, token.split('.')[0] ?? '');
      signIn(me);
      // `replace`: el enlace, ya usado, no queda en el historial.
      await navigate({ to: '/inicio', replace: true });
    } catch (error) {
      const problem = deadEnd(error);
      if (problem && (error as ApiError).code !== 'VALIDATION_FAILED') {
        onUnavailable(problem);
        return;
      }
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
        setError(
          'password',
          { message: 'La clave no es la de esa cuenta.' },
          { shouldFocus: true },
        );
        return;
      }
      setFailure(applyFormErrors(setError, error, ['name', 'password']));
    }
  });

  return (
    <AuthLayout
      title="Aceptar invitación"
      description={`Te invitaron a ${businessName}.`}
    >
      <dl className="grid gap-1 rounded-md bg-muted px-4 py-3 text-sm">
        <div>
          <dt className="inline font-medium">Correo: </dt>
          <dd className="inline break-all">{invitation.email}</dd>
        </div>
        <div>
          <dt className="inline font-medium">Roles: </dt>
          <dd className="inline">{describeRoles(invitation.roles)}</dd>
        </div>
        <div>
          <dt className="inline font-medium">Locales: </dt>
          <dd className="inline">
            {storeNames.length ? storeNames.join(', ') : 'Todos'}
          </dd>
        </div>
        <div>
          <dt className="inline font-medium">Vence: </dt>
          <dd className="inline">{formatDateTime(invitation.expiresAt)}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">
        {accountExists
          ? 'Ya tienes una cuenta con este correo: confirma con su clave.'
          : 'Crea tu cuenta. Para la clave, usa una frase de al menos 15 caracteres que puedas recordar.'}
      </p>
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <input
          type="email"
          autoComplete="username"
          value={invitation.email}
          readOnly
          hidden
        />
        {!accountExists && (
          <FormField
            label="Tu nombre"
            autoComplete="name"
            error={errors.name?.message}
            {...register('name')}
          />
        )}
        <FormField
          label={accountExists ? 'Clave de tu cuenta' : 'Clave nueva'}
          type="password"
          autoComplete={accountExists ? 'current-password' : 'new-password'}
          error={errors.password?.message}
          {...register('password')}
        />
        {!accountExists && (
          <FormField
            label="Repite la clave"
            type="password"
            autoComplete="new-password"
            error={errors.confirmation?.message}
            {...register('confirmation')}
          />
        )}
        {failure && <Notice tone="error">{failure}</Notice>}
        <SubmitButton pending={isSubmitting} size="lg">
          {accountExists ? 'Unirme al negocio' : 'Crear mi cuenta'}
        </SubmitButton>
        {failure && <ToLogin />}
      </form>
    </AuthLayout>
  );
}
