import type { StockRowDto, StockStatus } from '@app/types';
import { StatusBadge } from '@/components/shared/status-badge';
import { cn } from '@/lib/utils';

const FILLS = {
  ok: 'fill-primary',
  low: 'fill-warning',
  out: 'fill-destructive',
  untracked: 'fill-transparent',
};

/** El mínimo queda a un tercio: el triple del mínimo llena la barra. */
const FULL = 3;

/**
 * Cuánto queda frente al mínimo, que marca la muesca. Acompaña a la cantidad
 * escrita, así que un lector de pantalla no la necesita.
 */
export function StockLevel({
  row: { quantity, minStock, status },
  wide = false,
}: {
  row: Pick<StockRowDto, 'quantity' | 'minStock' | 'status'>;
  wide?: boolean;
}) {
  if (quantity === null || minStock <= 0) return null;
  const share = Math.max(0, Math.min(1, quantity / (minStock * FULL)));
  return (
    <svg
      aria-hidden
      height={12}
      className={cn('block', wide ? 'w-full' : 'w-24 @3xl:w-36')}
    >
      <rect y={3} width="100%" height={6} rx={3} className="fill-secondary" />
      {share > 0 && (
        <rect
          y={3}
          width={`${share * 100}%`}
          height={6}
          rx={3}
          className={FILLS[status]}
        />
      )}
      <rect
        x={`${100 / FULL}%`}
        width={2}
        height={12}
        className="fill-foreground"
      />
    </svg>
  );
}

/** Lo normal no se rotula: solo lo que pide atención. */
export function StockWarning({ status }: { status: StockStatus }) {
  if (status === 'out') return <StatusBadge tone="danger">Agotado</StatusBadge>;
  if (status === 'low') {
    return <StatusBadge tone="warning">Poco stock</StatusBadge>;
  }
  return null;
}
