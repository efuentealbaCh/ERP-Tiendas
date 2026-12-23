import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Hueco quieto con la forma de lo que viene. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn('rounded-md bg-secondary', className)}
      {...props}
    />
  );
}
