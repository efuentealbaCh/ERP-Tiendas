import { Link, type LinkComponentProps } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';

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
      className="inline-flex min-h-9 items-center gap-1.5 justify-self-start rounded-md text-sm text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}
