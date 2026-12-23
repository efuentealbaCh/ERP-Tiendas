import { Link, type LinkComponentProps } from '@tanstack/react-router';
import { ChevronLeft } from 'lucide-react';

/** Vuelta a la pantalla de la que cuelga esta. */
export function BackLink({
  to,
  children,
}: {
  to: LinkComponentProps['to'];
  children: string;
}) {
  return (
    <Link
      to={to}
      className="focus-ring -mb-4 -ml-1 inline-flex min-h-9 items-center gap-1 justify-self-start rounded-lg pr-2 text-sm text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}
