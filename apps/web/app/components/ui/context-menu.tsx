import * as React from 'react';
import { cn } from 'cn';
import { ContextMenu as Menu } from 'radix-ui';
import { MENU_ITEM, MENU_ITEM_DESTRUCTIVE, MENU_PANEL } from './dropdown-menu';

/**
 * El menú del clic derecho, sin el modo `modal` por la misma razón que
 * `DropdownMenu`: inserta un `<style>` que la CSP rechaza.
 */
function ContextMenu(props: React.ComponentProps<typeof Menu.Root>) {
  return <Menu.Root modal={false} {...props} />;
}

const ContextMenuTrigger = Menu.Trigger;

function ContextMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        data-slot="context-menu-content"
        collisionPadding={8}
        className={cn(
          MENU_PANEL,
          'max-h-(--radix-context-menu-content-available-height) origin-(--radix-context-menu-content-transform-origin)',
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  );
}

function ContextMenuItem({
  className,
  destructive,
  ...props
}: React.ComponentProps<typeof Menu.Item> & { destructive?: boolean }) {
  return (
    <Menu.Item
      data-slot="context-menu-item"
      className={cn(MENU_ITEM, destructive && MENU_ITEM_DESTRUCTIVE, className)}
      {...props}
    />
  );
}

export { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem };
