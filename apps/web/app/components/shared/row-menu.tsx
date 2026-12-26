import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { actionsOf, type ItemActions } from '@/lib/item-actions';
import { MenuActions } from './item-menu';

/**
 * Las acciones de un elemento tras «⋯», las mismas de su `ItemMenu`. Queda sobre
 * el área de la fila, así que sirve junto a `ROW_ACTION`.
 */
export function RowMenu({
  label,
  actions,
}: {
  /** De qué son las acciones: `Acciones de Lácteos`. */
  label: string;
  actions: ItemActions;
}) {
  if (actionsOf(actions).length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="relative z-10 text-muted-foreground"
          aria-label={label}
        >
          <Ellipsis aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <MenuActions actions={actions} Item={DropdownMenuItem} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
