import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** Pantalla o bloque sin contenido: explica por qué y qué hacer. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <section className="grid justify-items-center gap-2 px-4 py-14 text-center">
      <span className="mb-2 grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
        <Icon aria-hidden className="size-5" />
      </span>
      <h2 className="font-semibold">{title}</h2>
      {description && (
        <p className="max-w-sm text-sm text-pretty text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </section>
  );
}
