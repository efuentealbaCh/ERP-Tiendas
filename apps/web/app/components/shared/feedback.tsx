import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { Resource } from '@/hooks/use-resource';
import { errorMessage } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { Notice } from './notice';

export function Loading({
  label = 'Cargando…',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <p
      role="status"
      className={cn(
        'flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground',
        className,
      )}
    >
      <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
      {label}
    </p>
  );
}

/** Un fallo con salida: siempre se puede reintentar. */
export function ErrorState({
  error,
  onRetry,
  children,
}: {
  error: unknown;
  onRetry: () => void;
  /** Otras salidas, por ejemplo cerrar sesión. */
  children?: ReactNode;
}) {
  return (
    <div className="grid justify-items-start gap-3">
      <Notice tone="error" className="w-full">
        {errorMessage(error)}
      </Notice>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onRetry}>
          Reintentar
        </Button>
        {children}
      </div>
    </div>
  );
}

/** Carga, error y contenido de un `useResource`. */
export function ResourceView<T>({
  resource,
  children,
}: {
  resource: Resource<T>;
  children: (data: T) => ReactNode;
}) {
  const { data, error, reload } = resource;
  const retry = () => void reload();
  if (data === null) {
    return error === null ? (
      <Loading />
    ) : (
      <ErrorState error={error} onRetry={retry} />
    );
  }
  return (
    <>
      {/* Falló una actualización: se conserva lo último que llegó. */}
      {error !== null && <ErrorState error={error} onRetry={retry} />}
      {children(data)}
    </>
  );
}
