import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { Paged } from '@/hooks/use-paged';
import type { Resource } from '@/hooks/use-resource';
import { errorMessage } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { Notice } from './notice';

/** Bloque en gris con la forma de un formulario o una ficha. */
export function Loading({
  label = 'Cargando…',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" className={cn('grid content-start gap-4', className)}>
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-10 w-2/3 max-w-xs" />
    </div>
  );
}

/** Filas en gris, quietas, mientras llega un listado. */
export function ListSkeleton({
  label,
  rows = 8,
  media = false,
}: {
  label: string;
  rows?: number;
  /** Con el espacio de la foto o las iniciales. */
  media?: boolean;
}) {
  return (
    <div role="status" className="grid">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex min-h-15 items-center gap-3 px-3 py-2">
          {media && <Skeleton className="size-10 shrink-0 rounded-lg" />}
          <div className="grid flex-1 gap-2">
            <Skeleton
              className={cn('h-3.5', row % 3 === 1 ? 'w-1/4' : 'w-2/5')}
            />
            <Skeleton className="h-3 w-1/6" />
          </div>
          <Skeleton className="h-3.5 w-16" />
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
  loading = <Loading />,
  children,
}: {
  resource: Resource<T>;
  loading?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const { data, error, reload } = resource;
  const retry = () => void reload();
  if (data === null) {
    return error === null ? (
      loading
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

/**
 * Carga, error, contenido y páginas siguientes de un `usePaged`. Lo que viene
 * se pide solo al acercarse al final; el botón queda para el teclado.
 */
export function PagedView<Item>({
  list,
  loading,
  children,
}: {
  list: Pick<
    Paged<{ items: Item[]; nextCursor: string | null }>,
    | 'items'
    | 'nextCursor'
    | 'stale'
    | 'error'
    | 'loading'
    | 'loadMore'
    | 'retry'
  >;
  loading: ReactNode;
  children: (items: Item[]) => ReactNode;
}) {
  const { items, nextCursor, stale, error, loadMore, retry } = list;
  const failed = error !== null && (
    <ErrorState error={error} onRetry={() => void retry()} />
  );
  if (items === null) return failed || loading;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div
        aria-busy={stale}
        className="transition-opacity duration-150 aria-busy:opacity-50"
      >
        {children(items)}
      </div>
      {failed}
      {nextCursor && !failed && (
        <LoadMore pending={list.loading} onReach={() => void loadMore()} />
      )}
    </div>
  );
}

function LoadMore({
  pending,
  onReach,
}: {
  pending: boolean;
  onReach: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const reach = useRef(onReach);
  useEffect(() => {
    reach.current = onReach;
  });
  useEffect(() => {
    if (pending || !ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) reach.current();
      },
      { rootMargin: '600px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [pending]);
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      className="justify-self-center text-muted-foreground"
      disabled={pending}
      onClick={onReach}
    >
      {pending ? 'Cargando más…' : 'Cargar más'}
    </Button>
  );
}
