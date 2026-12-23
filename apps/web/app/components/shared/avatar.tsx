import { useState } from 'react';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-12 text-base',
};

const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase('es-CL');

/** Iniciales de una persona o un negocio, o su logo. Acompaña a un nombre visible. */
export function Avatar({
  name,
  image,
  size = 'md',
  square = false,
  className,
}: {
  name: string;
  image?: string | null;
  size?: keyof typeof SIZES;
  /** Un negocio; las personas van en un círculo. */
  square?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const frame = cn(
    'grid shrink-0 place-items-center overflow-hidden bg-accent font-semibold text-accent-foreground',
    square ? 'rounded-lg' : 'rounded-full',
    SIZES[size],
    className,
  );
  if (image && image !== failed) {
    return (
      <img
        src={image}
        alt=""
        onError={() => setFailed(image)}
        className={cn(frame, 'bg-card object-contain')}
      />
    );
  }
  return (
    <span aria-hidden className={frame}>
      {initialsOf(name)}
    </span>
  );
}
