import type { TradeDto, TradeQuery } from '@app/types';
import { useState } from 'react';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';

/**
 * Ventas y compras de un local. Al cambiar de período se conserva lo anterior
 * hasta que llega lo nuevo: `shown.query` es lo que se está viendo.
 *
 * @param path `…/stores/:storeId/dashboard`
 */
export function useTrade(path: string, query: TradeQuery) {
  const { data, error, reload } = useResource(
    `${path}|${query.days}|${query.by}`,
    async () => ({
      query,
      trade: await api.request<TradeDto>(`${path}/trade`, {
        query: { ...query },
      }),
    }),
    { cache: true },
  );
  const [shown, setShown] = useState(data);
  if (data !== null && data !== shown) setShown(data);
  return { shown, busy: data === null && error === null, error, reload };
}
