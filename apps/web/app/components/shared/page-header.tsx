import type { ReactNode } from 'react';

/** Encabezado de toda pantalla: título, bajada y acciones. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:flex-nowrap">
      <div className="grid min-w-0">
        <h1 className="text-2xl leading-10 font-semibold tracking-tight wrap-anywhere">
          {title}
        </h1>
        {description && (
          <p className="max-w-prose text-sm text-pretty wrap-anywhere text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
      )}
    </header>
  );
}
