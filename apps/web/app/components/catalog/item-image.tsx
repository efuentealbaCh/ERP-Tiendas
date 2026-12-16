import type { ItemKind, MediaImageDto } from '@app/types';
import { Package, Scissors } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

const SIZES = {
  sm: 'size-12',
  lg: 'size-32 sm:size-40',
} as const;

/**
 * La imagen de un producto o servicio. Sin foto, o si no carga, muestra una
 * imagen neutra del mismo tamaño y proporción: el espacio nunca queda vacío
 * (D17). El listado usa la miniatura; la ficha, la foto grande.
 */
export function ItemImage({
  photo,
  kind,
  name,
  size = 'sm',
  className,
}: {
  photo: MediaImageDto | null;
  kind: ItemKind;
  name: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = photo
    ? size === 'sm'
      ? photo.thumbnailUrl
      : photo.fullUrl
    : null;
  const frame = cn(
    'aspect-square shrink-0 overflow-hidden rounded-lg bg-muted',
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
        className={cn(frame, 'object-cover')}
      />
    );
  }
  const Icon = kind === 'service' ? Scissors : Package;
  return (
    <div
      role="img"
      aria-label="Sin foto"
      className={cn(frame, 'grid place-items-center text-muted-foreground')}
    >
      <Icon
        aria-hidden
        strokeWidth={1.5}
        className={size === 'sm' ? 'size-5' : 'size-10'}
      />
    </div>
  );
}
