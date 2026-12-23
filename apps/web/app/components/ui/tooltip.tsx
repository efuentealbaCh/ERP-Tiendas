import type { ReactElement, ReactNode } from 'react';
import { Tooltip as Tip } from 'radix-ui';

export const TooltipProvider = Tip.Provider;

/** El nombre de un control que solo muestra un ícono. Con `disabled` no agrega nada. */
export function Tooltip({
  label,
  side = 'right',
  disabled = false,
  children,
}: {
  label: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
  children: ReactElement;
}) {
  if (disabled) return children;
  return (
    <Tip.Root>
      <Tip.Trigger asChild>{children}</Tip.Trigger>
      <Tip.Portal>
        <Tip.Content
          side={side}
          sideOffset={8}
          collisionPadding={8}
          className="z-50 rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background transition-opacity duration-100 starting:opacity-0"
        >
          {label}
        </Tip.Content>
      </Tip.Portal>
    </Tip.Root>
  );
}
