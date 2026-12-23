import { Ellipsis } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/**
 * Las acciones de una fila tras «…». Dentro van `DropdownMenuItem`. Queda sobre
 * el área de la fila, así que sirve junto a `ROW_ACTION`.
 */
export function RowMenu({
  label,
  disabled,
  children,
}: {
  /** De qué son las acciones: `Acciones de Lácteos`. */
  label: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="relative z-10 text-muted-foreground"
          disabled={disabled}
          aria-label={label}
        >
          <Ellipsis aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
