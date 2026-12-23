import { Link, type LinkComponentProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** Fila de cifras de un resumen. Las columnas salen de cuántas haya. */
export function Stats({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="grid grid-cols-[minmax(calc(50%-0.5rem),max-content)_1fr] gap-x-4 gap-y-5 sm:flex sm:flex-wrap sm:gap-x-12"
    >
      {children}
    </section>
  );
}

/** Una cifra. Con `to`, toda ella lleva a la pantalla que la explica. */
export function Stat({
  label,
  value,
  hint,
  tone,
  to,
  search,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  tone?: 'warning';
  to?: LinkComponentProps['to'];
  /** Los filtros con que se abre esa pantalla. */
  search?: Record<string, string>;
}) {
  const content = (
    <>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span
        className={cn(
          'text-2xl font-semibold tracking-tight tabular-nums',
          tone === 'warning' && 'text-warning',
        )}
      >
        {value}
      </span>
      {hint && (
        <span className="grid max-w-44 gap-0.5 text-xs text-balance sm:max-w-52 text-muted-foreground">
          {hint}
        </span>
      )}
    </>
  );
  const block = 'grid min-w-0 content-start gap-0.5';
  if (!to) return <div className={block}>{content}</div>;
  return (
    <Link
      to={to}
      search={search as LinkComponentProps['search']}
      className={cn(
        block,
        'focus-ring -mx-3 -my-2 rounded-xl px-3 py-2 hover:bg-muted',
      )}
    >
      {content}
    </Link>
  );
}

export function StatsSkeleton({
  label,
  count,
  hint = false,
  change = false,
}: {
  label: string;
  count: number;
  /** Con la línea que va bajo la cifra. */
  hint?: boolean;
  /** Con una comparación (`Change`) bajo la primera cifra. */
  change?: boolean;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="grid grid-cols-[minmax(calc(50%-0.5rem),max-content)_1fr] gap-x-4 gap-y-5 sm:flex sm:gap-x-12"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="grid content-start">
          <Skeleton className="my-0.75 h-3.5 w-24" />
          <Skeleton className="my-0.5 h-7 w-28" />
          {hint && <Skeleton className="my-0.5 h-3 w-20" />}
          {change && index === 0 && (
            <Skeleton className="mt-1 mb-0.5 h-11 w-36 sm:h-7 sm:w-48" />
          )}
        </div>
      ))}
    </div>
  );
}
