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

/** Filas en gris, quietas, mientras llega un listado. */
export function ListSkeleton({
  label,
  rows = 6,
}: {
  label: string;
  rows?: number;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="grid gap-0.5 rounded-lg border bg-card p-1"
    >
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          aria-hidden
          className="flex min-h-16 items-center gap-3 px-2.5 py-2"
        >
          <div className="size-12 shrink-0 rounded-lg bg-muted" />
          <div className="grid flex-1 gap-2">
            <div className="h-3.5 w-2/5 rounded bg-muted" />
            <div className="h-3 w-1/4 rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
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
