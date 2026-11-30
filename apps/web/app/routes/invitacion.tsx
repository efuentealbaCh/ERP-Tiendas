import { zodResolver } from '@hookform/resolvers/zod';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { AuthLayout } from '@/components/layout/auth-layout';
import { FormField } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { invitationSchema } from '@/lib/validation';

export const Route = createFileRoute('/invitacion')({
  component: InvitationPage,
});

function InvitationPage() {
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof invitationSchema>>({
    resolver: zodResolver(invitationSchema),
  });

  return (
    <AuthLayout
      title="Aceptar invitación"
      description="Te invitaron a Comercial de ejemplo. Crea tu cuenta para entrar."
    >
      <form
        noValidate
        method="post"
        className="grid gap-4"
        onSubmit={handleSubmit(() => navigate({ to: '/inicio' }))}
      >
        <FormField
          label="Nombre"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <FormField
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <FormField
          label="Repite la contraseña"
          type="password"
          autoComplete="new-password"
          error={errors.confirmation?.message}
          {...register('confirmation')}
        />
        <Button type="submit">Crear cuenta</Button>
      </form>
    </AuthLayout>
  );
}
