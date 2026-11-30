import { useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { useAuth } from '@/lib/auth';

/** Cierra la sesión en la api. Si no se pudo, lo dice: la persona sigue dentro. */
export function SignOutButton({
  className,
  variant = 'outline',
}: Pick<ComponentProps<typeof Button>, 'className' | 'variant'>) {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { pending, error, run } = useAction();

  return (
    <div className="grid gap-1">
      <Button
        type="button"
        variant={variant}
        className={className}
        disabled={pending}
        onClick={() =>
          void run(async () => {
            await signOut();
            await navigate({ to: '/ingresar', replace: true });
          })
        }
      >
        <LogOut aria-hidden />
        {pending ? 'Cerrando…' : 'Cerrar sesión'}
      </Button>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-danger-surface px-3 py-2 text-sm text-destructive"
        >
          No se pudo cerrar la sesión. {error}
        </p>
      )}
    </div>
  );
}
