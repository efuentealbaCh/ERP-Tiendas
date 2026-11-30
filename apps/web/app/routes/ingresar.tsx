import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { AuthLayout } from '@/components/layout/auth-layout';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { loginSchema } from '@/lib/validation';

export const Route = createFileRoute('/ingresar')({ component: LoginPage });

function LoginPage() {
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });

  return (
    <AuthLayout
      title="Ingresar"
      description="Las cuentas se crean solo por invitación."
    >
      {/* Plantilla: no se autentica ni se envía nada. Se conecta en T1.9. */}
      <form
        noValidate
        method="post"
        className="grid gap-4"
        onSubmit={handleSubmit(() => navigate({ to: '/inicio' }))}
      >
        <FormField
          label="Correo"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <FormField
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit">Entrar</Button>
        <p className="text-center text-xs text-muted-foreground">
          Plantilla: cualquier dato con formato válido entra a la vista de
          ejemplo.
        </p>
      </form>
    </AuthLayout>
  );
}
