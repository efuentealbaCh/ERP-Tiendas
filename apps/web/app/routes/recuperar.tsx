import type { PasswordResetPreviewResponse } from '@app/types';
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
import { resetPasswordSchema, resetRequestSchema } from '@/lib/validation';

export const Route = createFileRoute('/recuperar')({
  component: RecoverPage,
});

const BACK_LINK =
  'inline-block rounded-sm py-1 text-primary underline underline-offset-4';

function BackToLogin() {
  return (
    <p className="text-center text-sm">
      <Link to="/ingresar" className={BACK_LINK}>
        Volver a ingresar
      </Link>
    </p>
  );
}

/** Sin token: pide el enlace. Con él: fija la clave nueva (o activa la cuenta). */
function RecoverPage() {
  const token = useLinkToken();
  if (token === undefined) {
    return (
      <AuthLayout title="Recuperar la clave" description="">
        <Loading />
      </AuthLayout>
    );
  }
  return token === null ? (
    <RequestLink />
  ) : (
    <NewPassword key={token} token={token} />
  );
}

function RequestLink() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(resetRequestSchema),
    defaultValues: { email: '' },
  });

  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      await api.request('/auth/password-reset/request', {
        method: 'POST',
        body: values,
      });
      setSentTo(values.email);
    } catch (error) {
      setFailure(applyFormErrors(setError, error, ['email']));
    }
  });

  return (
    <AuthLayout
      title="Recuperar la clave"
      description="Te enviamos un enlace para crear una clave nueva."
    >
      {sentTo ? (
        <Notice tone="success">
          Si hay una cuenta con <span className="break-all">{sentTo}</span>, te
          llegará un correo con el enlace. Vence en 24 horas. Revisa también la
          carpeta de correo no deseado.
        </Notice>
      ) : (
        <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
          <FormField
            label="Correo"
            type="email"
            autoComplete="username"
            error={errors.email?.message}
            {...register('email')}
          />
          {failure && <Notice tone="error">{failure}</Notice>}
          <SubmitButton pending={isSubmitting} size="lg">
            Enviar el enlace
          </SubmitButton>
        </form>
      )}
      <BackToLogin />
    </AuthLayout>
  );
}

const isDeadLink = (error: unknown) =>
  error instanceof ApiError && error.code === 'RESET_LINK_INVALID';

function DeadLink() {
  const navigate = useNavigate();
  return (
    <AuthLayout title="El enlace ya no sirve" description="">
      <Notice tone="error">
        El enlace venció, ya se usó o está incompleto. Pide uno nuevo.
      </Notice>
      {/* Quita el token de la URL y muestra el formulario. */}
      <Button
        type="button"
        onClick={() => void navigate({ to: '/recuperar', replace: true })}
      >
        Pedir otro enlace
      </Button>
      <BackToLogin />
    </AuthLayout>
  );
}

function NewPassword({ token }: { token: string }) {
  const { data, error, reload } = useResource(token, () =>
    api.request<PasswordResetPreviewResponse>('/auth/password-reset/preview', {
      method: 'POST',
      body: { token },
    }),
  );
  const [dead, setDead] = useState(false);
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <AuthLayout title="Clave guardada" description="">
        <Notice tone="success">
          Tu clave quedó guardada y cerramos las sesiones abiertas. Ingresa con
          tu clave nueva.
        </Notice>
        <Button asChild>
          <Link to="/ingresar">Ingresar</Link>
        </Button>
      </AuthLayout>
    );
  }
  if (dead || isDeadLink(error)) return <DeadLink />;
  if (!data) {
    return (
      <AuthLayout title="Recuperar la clave" description="">
        {error === null ? (
          <Loading label="Revisando el enlace…" />
        ) : (
          <>
            <ErrorState error={error} onRetry={() => void reload()} />
            <BackToLogin />
          </>
        )}
      </AuthLayout>
    );
  }
  return (
    <PasswordForm
      token={token}
      preview={data}
      onDead={() => setDead(true)}
      onDone={() => setDone(true)}
    />
  );
}

function PasswordForm({
  token,
  preview,
  onDead,
  onDone,
}: {
  token: string;
  preview: PasswordResetPreviewResponse;
  onDead: () => void;
  onDone: () => void;
}) {
  const { forget } = useAuth();
  const [failure, setFailure] = useState<string | null>(null);
  const { nameRequired, email } = preview;
  const activation = preview.purpose === 'account_setup';
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<{ name: string; password: string; confirmation: string }>({
    resolver: zodResolver(resetPasswordSchema({ nameRequired })),
    defaultValues: { name: '', password: '', confirmation: '' },
  });

  const submit = handleSubmit(async ({ name, password }) => {
    setFailure(null);
    try {
      await api.request('/auth/password-reset/confirm', {
        method: 'POST',
        body: { token, password, ...(nameRequired ? { name } : {}) },
      });
      forget();
      onDone();
    } catch (error) {
      if (isDeadLink(error)) onDead();
      else {
        setFailure(applyFormErrors(setError, error, ['name', 'password']));
      }
    }
  });

  return (
    <AuthLayout
      title={activation ? 'Activar tu cuenta' : 'Crear una clave nueva'}
      description={`Cuenta: ${email}`}
    >
      <p className="text-sm text-muted-foreground">
        Usa una frase de al menos 15 caracteres que puedas recordar.
      </p>
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <input
          type="email"
          autoComplete="username"
          value={email}
          readOnly
          hidden
        />
        {nameRequired && (
          <FormField
            label="Tu nombre"
            autoComplete="name"
            error={errors.name?.message}
            {...register('name')}
          />
        )}
        <FormField
          label="Clave nueva"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <FormField
          label="Repite la clave"
          type="password"
          autoComplete="new-password"
          error={errors.confirmation?.message}
          {...register('confirmation')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <SubmitButton
          pending={isSubmitting}
          pendingLabel="Guardando…"
          size="lg"
        >
          Guardar la clave
        </SubmitButton>
      </form>
    </AuthLayout>
  );
}
