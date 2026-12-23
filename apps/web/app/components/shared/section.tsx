import type { ReactNode } from 'react';

/**
 * Bloque de una pantalla de gestión: a la izquierda qué es, a la derecha sus
 * campos. Se separa del siguiente con espacio, sin caja ni línea.
 */
export function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Acción del bloque, bajo su descripción. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="@container pt-5 first-of-type:pt-0">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-4 @3xl:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="grid content-start justify-items-start gap-1">
          <h2 className="font-semibold">{title}</h2>
          {description && (
            <p className="max-w-prose text-sm text-pretty text-muted-foreground">
              {description}
            </p>
          )}
          {action && <div className="mt-2">{action}</div>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4 @3xl:max-w-2xl">
          {children}
        </div>
      </div>
    </section>
  );
}
