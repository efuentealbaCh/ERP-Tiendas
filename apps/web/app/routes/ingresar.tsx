import type { MeResponse } from '@app/types';
import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { AuthLayout } from '@/components/layout/auth-layout';
import { FormField } from '@/components/shared/form-field';
import { Notice } from '@/components/shared/notice';
import { SubmitButton } from '@/components/shared/submit-button';
import { api } from '@/lib/api';
import { applyFormErrors } from '@/lib/apply-form-errors';
import { useAuth } from '@/lib/auth';
import { authClient, toBetterAuthApiError } from '@/lib/auth-client';
import { ensureDevSession } from '@/lib/dev-session';
import { DEFAULT_NEXT, safeNext } from '@/lib/safe-next';
import { loginSchema } from '@/lib/validation';

export const Route = createFileRoute('/ingresar')({
  validateSearch: (search: Record<string, unknown>): { next?: string } =>
    typeof search.next === 'string' ? { next: search.next } : {},
  component: LoginPage,
});

function LoginPage() {
  const router = useRouter();
  const { signIn } = useAuth();
  const { next } = Route.useSearch();
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<
    z.input<typeof loginSchema>,
    unknown,
    z.output<typeof loginSchema>
  >({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const enter = useEffectEvent((me: MeResponse) => {
    signIn(me);
    router.history.replace(safeNext(next, DEFAULT_NEXT));
  });
  // En desarrollo, quien llega redirigido entra solo. Al cerrar sesión no hay
  // `next`, y ahí sí se ve el formulario.
  useEffect(() => {
    if (!import.meta.env.DEV || next === undefined) return;
    let left = false;
    void ensureDevSession()
      .then(() => api.request<MeResponse>('/auth/me'))
      .then((me) => {
        if (!left) enter(me);
      })
      // Sin el seed no hay cuenta con la que entrar: queda el formulario.
      .catch(() => undefined);
    return () => {
      left = true;
    };
  }, [next]);

  const submit = handleSubmit(async (values) => {
    setFailure(null);
    try {
      const result = await authClient.signIn.email({
        email: values.email,
        password: values.password,
      });
      if (result.error) throw toBetterAuthApiError(result.error);
      const me = await api.request<MeResponse>('/auth/me');
      signIn(me);
      // El operador sin negocios va a su área.
      const home =
        me.user.isPlatformAdmin && me.memberships.length === 0
          ? '/plataforma'
          : DEFAULT_NEXT;
      router.history.push(safeNext(next, home));
    } catch (error) {
      setFailure(applyFormErrors(setError, error, ['email', 'password']));
    }
  });

  return (
    <AuthLayout
      title="Ingresar"
      description="Las cuentas se crean solo por invitación."
    >
      <form noValidate method="post" className="grid gap-4" onSubmit={submit}>
        <FormField
          label="Correo"
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register('email')}
        />
        <FormField
          label="Clave"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        {failure && <Notice tone="error">{failure}</Notice>}
        <SubmitButton pending={isSubmitting} pendingLabel="Entrando…" size="lg">
          Entrar
        </SubmitButton>
        <p className="text-center text-sm">
          <Link
            to="/recuperar"
            className="inline-block rounded-sm py-1 text-primary underline underline-offset-4"
          >
            ¿Olvidaste tu clave?
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
