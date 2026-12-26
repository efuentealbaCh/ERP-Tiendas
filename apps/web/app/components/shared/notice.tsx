import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONES = {
  info: 'bg-accent text-accent-foreground',
  success: 'bg-success-surface text-success',
  warning: 'bg-warning-surface text-warning',
  error: 'bg-danger-surface text-destructive',
};

/**
 * Aviso dentro de la pantalla. Un error interrumpe al lector de pantalla
 * (`alert`); lo demás se anuncia sin interrumpir (`status`). `static` es para
 * lo que ya está al abrir y no es una novedad.
 */
export function Notice({
  tone = 'info',
  static: isStatic = false,
  className,
  children,
}: {
  tone?: keyof typeof TONES;
  static?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const role = tone === 'error' ? 'alert' : 'status';
  return (
    <div
      role={isStatic ? undefined : role}
      className={cn(
        'rounded-xl px-4 py-3 text-sm text-pretty',
        TONES[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}
