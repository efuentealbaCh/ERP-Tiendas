import { Link } from '@tanstack/react-router';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { actionsOf, type ItemActions } from '@/lib/item-actions';

interface MenuItemProps {
  asChild?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  onSelect?: () => void;
  children: ReactNode;
}

/** Las mismas acciones en cualquiera de los dos menús. */
export function MenuActions({
  actions,
  Item,
}: {
  actions: ItemActions;
  Item: ComponentType<MenuItemProps>;
}) {
  return actionsOf(actions).map(
    ({ label, icon: Icon, onSelect, link, href, disabled, destructive }) => {
      const content = (
        <>
          <Icon aria-hidden />
          {label}
        </>
      );
      return (
        <Item
          key={label}
          asChild={!!(link || href)}
          disabled={disabled}
          destructive={destructive}
          onSelect={onSelect}
        >
          {link ? (
            <Link {...link}>{content}</Link>
          ) : href ? (
            <a href={href}>{content}</a>
          ) : (
            content
          )}
        </Item>
      );
    },
  );
}

/**
 * Clic derecho (o mantener apretado) sobre un elemento. Envuelve un solo nodo,
 * que recibe `data-state="open"` mientras su menú está a la vista. Sin acciones
 * queda el menú del navegador.
 */
export function ItemMenu({
  actions,
  children,
}: {
  actions: ItemActions;
  children: ReactElement;
}) {
  if (actionsOf(actions).length === 0) return children;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <MenuActions actions={actions} Item={ContextMenuItem} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
