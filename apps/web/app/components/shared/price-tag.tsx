import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * El fleje: la etiqueta de precio de la góndola. Marca el precio que importa en
 * la pantalla (la ficha de un producto, el total de la caja), una sola vez.
 */
export function PriceTag({
  name,
  price,
  detail,
  size = 'md',
  className,
}: {
  name: ReactNode;
  price: ReactNode;
  /** Bajo el precio: la unidad, el neto o el vuelto. */
  detail?: ReactNode;
  size?: 'md' | 'lg';
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid min-w-0 gap-1 rounded-lg bg-tag px-4 py-3 text-tag-foreground',
        className,
      )}
    >
      <p className="line-clamp-2 text-sm leading-snug font-medium wrap-anywhere">
        {name}
      </p>
      <p
        className={cn(
          'leading-none font-bold tracking-tight wrap-anywhere tabular-nums',
          size === 'lg' ? 'text-5xl' : 'text-3xl sm:text-4xl',
        )}
      >
        {price}
      </p>
      {detail && <p className="text-xs tabular-nums">{detail}</p>}
    </div>
  );
}
