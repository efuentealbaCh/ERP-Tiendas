import * as React from 'react';
import { cn } from 'cn';

/** El mismo marco para campos, listas y áreas de texto. */
export const CONTROL =
  'w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base text-foreground outline-none transition-shadow duration-100 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:text-sm';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(CONTROL, 'h-10', className)}
      {...props}
    />
  );
}

export { Input };
