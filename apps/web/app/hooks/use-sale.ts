import { useEffect, useState } from 'react';
import { readCache, writeCache } from '@/lib/cache';
import { EMPTY_SALE, type CartLine, type Sale } from '@/lib/cart';

/**
 * La venta a medias de una caja. Sobrevive a mirar otra pantalla, no a cerrar
 * sesión.
 */
export function useSale(key: string) {
  const [sale, setSale] = useState<Sale>(
    () => readCache<Sale>(key) ?? EMPTY_SALE,
  );
  useEffect(() => writeCache(key, sale), [key, sale]);

  return {
    sale,
    change: (next: Partial<Sale>) =>
      setSale((current) => ({ ...current, ...next })),
    // Si cambia la cuenta, lo recibido ya no corresponde.
    setLines: (update: (lines: CartLine[]) => CartLine[]) =>
      setSale((current) => ({
        ...current,
        lines: update(current.lines),
        received: null,
      })),
    clear: () => setSale(EMPTY_SALE),
  };
}
