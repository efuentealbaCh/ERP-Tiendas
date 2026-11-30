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
  description: string;
  action?: ReactNode;
}) {
  return (
    <section className="grid justify-items-center gap-3 rounded-lg border border-dashed bg-card p-10 text-center">
      <Icon aria-hidden className="size-8 text-muted-foreground" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      {action}
    </section>
  );
}
