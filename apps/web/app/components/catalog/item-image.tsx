import type { ItemKind, MediaImageDto } from '@app/types';
import { CalendarClock, Package } from 'lucide-react';
import { useState } from 'react';
import { swatchOf } from '@/lib/catalog';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'size-10',
  md: 'size-14',
  lg: 'size-32 sm:size-40',
  /** El ancho lo pone quien la usa. */
  fill: 'w-full',
} as const;

const SWATCHES = [
  'bg-swatch-1 text-swatch-1-foreground',
  'bg-swatch-2 text-swatch-2-foreground',
  'bg-swatch-3 text-swatch-3-foreground',
  'bg-swatch-4 text-swatch-4-foreground',
  'bg-swatch-5 text-swatch-5-foreground',
  'bg-swatch-6 text-swatch-6-foreground',
  'bg-swatch-7 text-swatch-7-foreground',
];

/**
 * La imagen de un producto o servicio. Sin foto, o si no carga, muestra un
 * ícono sobre el color de su categoría, del mismo tamaño: el espacio nunca
 * queda vacío (D17). El listado usa la miniatura; la ficha, la foto grande.
 */
export function ItemImage({
  photo,
  kind,
  name,
  categoryId,
  size = 'sm',
  className,
}: {
  photo: MediaImageDto | null;
  kind: ItemKind;
  /** Vacío cuando el nombre ya está al lado: la imagen es decorativa. */
  name: string;
  categoryId: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = photo
    ? size === 'lg'
      ? photo.fullUrl
      : photo.thumbnailUrl
    : null;
  const frame = cn(
    'aspect-square shrink-0 overflow-hidden rounded-lg',
    SIZES[size],
    className,
  );

  if (url && url !== failedUrl) {
    return (
      <img
        src={url}
        alt={name}
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(url)}
        className={cn(frame, 'bg-secondary object-cover')}
      />
    );
  }
  const Icon = kind === 'service' ? CalendarClock : Package;
  return (
    <div
      {...(name
        ? { role: 'img', 'aria-label': 'Sin foto' }
        : { 'aria-hidden': true })}
      className={cn(
        frame,
        'grid place-items-center',
        SWATCHES[swatchOf(categoryId, SWATCHES.length)],
      )}
    >
      <Icon
        aria-hidden
        strokeWidth={1.75}
        className={cn(
          size === 'sm' ? 'size-4.5' : size === 'lg' ? 'size-10' : 'size-6',
        )}
      />
    </div>
  );
}
