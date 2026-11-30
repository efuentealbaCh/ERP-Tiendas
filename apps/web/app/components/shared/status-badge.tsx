import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const TONES = {
  neutral: 'bg-muted text-foreground',
  success: 'bg-success-surface text-success',
  warning: 'bg-warning-surface text-warning',
  danger: 'bg-danger-surface text-destructive',
};

/** Estado con texto: el color nunca es la única señal. */
export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
}) {
  return <Badge className={cn(TONES[tone])}>{children}</Badge>;
}
