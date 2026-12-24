import * as React from 'react';
import { cn } from 'cn';
import { Check, ChevronRight } from 'lucide-react';
import { DropdownMenu as Menu } from 'radix-ui';

/**
 * Menú de Radix sin bloqueo de la página: el modo `modal` inserta un `<style>`
 * que la CSP rechaza. No sirve dentro de un `Modal`: su portal quedaría detrás
 * del `<dialog>`.
 */
function DropdownMenu(props: React.ComponentProps<typeof Menu.Root>) {
  return <Menu.Root modal={false} {...props} />;
}

const DropdownMenuTrigger = Menu.Trigger;
const DropdownMenuRadioGroup = Menu.RadioGroup;
const DropdownMenuSub = Menu.Sub;

/** El aspecto de todo menú: también el del clic derecho (`context-menu.tsx`). */
export const MENU_PANEL =
  'z-50 min-w-52 overflow-y-auto rounded-xl bg-popover p-1.5 text-popover-foreground shadow-popover transition duration-150 ease-out starting:scale-[0.97] starting:opacity-0';

const PANEL = `${MENU_PANEL} max-h-(--radix-dropdown-menu-content-available-height) origin-(--radix-dropdown-menu-content-transform-origin)`;

export const MENU_ITEM =
  "relative flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-secondary [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground";

export const MENU_ITEM_DESTRUCTIVE =
  'text-destructive data-highlighted:bg-danger-surface [&_svg]:text-destructive';

function DropdownMenuContent({
  className,
  sideOffset = 6,
  align = 'start',
  ...props
}: React.ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        align={align}
        collisionPadding={8}
        className={cn(PANEL, className)}
        {...props}
      />
    </Menu.Portal>
  );
}

function DropdownMenuItem({
  className,
  destructive,
  ...props
}: React.ComponentProps<typeof Menu.Item> & { destructive?: boolean }) {
  return (
    <Menu.Item
      data-slot="dropdown-menu-item"
      className={cn(MENU_ITEM, destructive && MENU_ITEM_DESTRUCTIVE, className)}
      {...props}
    />
  );
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem
      data-slot="dropdown-menu-radio-item"
      className={cn(MENU_ITEM, 'pr-9', className)}
      {...props}
    >
      {children}
      <Menu.ItemIndicator className="absolute right-2.5">
        <Check aria-hidden className="size-4 text-primary" />
      </Menu.ItemIndicator>
    </Menu.RadioItem>
  );
}

function DropdownMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Label>) {
  return (
    <Menu.Label
      data-slot="dropdown-menu-label"
      className={cn(
        'px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Menu.SubTrigger>) {
  return (
    <Menu.SubTrigger
      data-slot="dropdown-menu-sub-trigger"
      className={cn(MENU_ITEM, 'data-[state=open]:bg-secondary', className)}
      {...props}
    >
      {children}
      <ChevronRight aria-hidden className="ml-auto" />
    </Menu.SubTrigger>
  );
}

function DropdownMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof Menu.SubContent>) {
  return (
    <Menu.Portal>
      <Menu.SubContent
        data-slot="dropdown-menu-sub-content"
        collisionPadding={8}
        className={cn(PANEL, className)}
        {...props}
      />
    </Menu.Portal>
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
};
