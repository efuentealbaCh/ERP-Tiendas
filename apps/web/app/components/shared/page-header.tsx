import { Link, type LinkOptions } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

/** Una pantalla de la que cuelga otra. */
export interface Crumb {
  label: string;
  link: LinkOptions;
}

/**
 * Encabezado de toda pantalla: título, bajada y acciones. Una pantalla que
 * cuelga de otra pasa sus `parents`, y el título queda como el último paso de la
 * ruta: `Catálogo › Almacén › Aceite`.
 */
export function PageHeader({
  title,
  parents = [],
  description,
  actions,
}: {
  title: string;
  parents?: readonly Crumb[];
  description?: ReactNode;
  actions?: ReactNode;
}) {
  const heading = (
    <h1 className="text-2xl leading-10 font-semibold tracking-tight wrap-anywhere">
      {title}
    </h1>
  );
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:flex-nowrap">
      <div className="grid min-w-0">
        {parents.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-1.5">
            <nav aria-label="Ruta de navegación">
              <ol className="flex flex-wrap items-center gap-x-1.5">
                {parents.map(({ label, link }) => (
                  <li key={label} className="flex items-center gap-1.5">
                    <Link
                      {...link}
                      className="focus-ring -mx-1 rounded-md px-1 text-2xl leading-10 tracking-tight text-muted-foreground hover:text-foreground max-sm:text-base max-sm:leading-8"
                    >
                      {label}
                    </Link>
                    <ChevronRight
                      aria-hidden
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  </li>
                ))}
              </ol>
            </nav>
            {heading}
          </div>
        ) : (
          heading
        )}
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
