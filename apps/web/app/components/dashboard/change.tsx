import { ArrowDown, ArrowUp } from 'lucide-react';
import { describeChange } from '@/lib/trade';

/** Cuánto cambió un total frente a `previous` («las 4 semanas anteriores»). */
export function Change({
  amount,
  previous,
}: {
  amount: { total: number; previousTotal: number };
  previous: string;
}) {
  const { trend, text } = describeChange(amount, previous);
  const Arrow = { up: ArrowUp, down: ArrowDown, same: null }[trend];
  return (
    <span className="flex items-start gap-1">
      {Arrow && (
        <Arrow aria-hidden className="mt-[0.15lh] size-[0.7lh] shrink-0" />
      )}
      {text}
    </span>
  );
}
