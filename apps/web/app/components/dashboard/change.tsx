import { ArrowDown, ArrowUp } from 'lucide-react';
import { StatusBadge } from '@/components/shared/status-badge';
import { describeChange } from '@/lib/trade';
import { cn } from '@/lib/utils';

/**
 * Cuánto cambió un monto: `↓ 45 %`. Con qué se compara lo dice una sola vez la
 * pantalla. Sin nada antes no muestra nada.
 */
export function Change({
  total,
  previous,
  good,
  plain = false,
}: {
  total: number;
  previous: number;
  /** Subir es bueno y bajar es malo: lleva color. */
  good?: 'up';
  /** Sin fondo, para una columna: uno por fila sería un semáforo. */
  plain?: boolean;
}) {
  const change = describeChange(total, previous);
  if (!change) return null;
  const { trend, percent } = change;
  const Arrow = { up: ArrowUp, down: ArrowDown, same: null }[trend];
  const tone =
    good && trend !== 'same'
      ? trend === 'up'
        ? 'success'
        : 'danger'
      : 'neutral';
  const text = Arrow ? (
    <>
      <Arrow aria-hidden className="size-3" />
      {percent}
      <span className="sr-only">{trend === 'up' ? ' más' : ' menos'}</span>
    </>
  ) : (
    'Igual'
  );
  if (plain) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums',
          tone === 'success' && 'text-success',
          tone === 'danger' && 'text-destructive',
          tone === 'neutral' && 'text-muted-foreground',
        )}
      >
        {text}
      </span>
    );
  }
  return (
    <StatusBadge
      tone={tone}
      className={cn('gap-0.5 tabular-nums', Arrow && 'pl-1.5')}
    >
      {text}
    </StatusBadge>
  );
}
