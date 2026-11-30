import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/hooks/use-hydrated';

/**
 * Botón de envío. Deshabilitado hasta que la aplicación carga (así el
 * navegador no envía el formulario por su cuenta) y mientras se envía.
 */
export function SubmitButton({
  pending,
  disabled,
  pendingLabel = 'Enviando…',
  children,
  ...props
}: ComponentProps<typeof Button> & {
  pending: boolean;
  pendingLabel?: string;
}) {
  const hydrated = useHydrated();
  return (
    <Button
      type="submit"
      disabled={!hydrated || pending || disabled}
      {...props}
    >
      {pending ? pendingLabel : children}
    </Button>
  );
}
