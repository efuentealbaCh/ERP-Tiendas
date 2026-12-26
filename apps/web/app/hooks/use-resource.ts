import { useCallback, useEffect, useRef, useState } from 'react';
import { readCache, writeCache } from '@/lib/cache';

export interface Resource<T> {
  /** `null` mientras no llega la primera respuesta. */
  data: T | null;
  error: unknown;
  /** Vuelve a pedirlo sin ocultar lo que ya se muestra. */
  reload: () => Promise<void>;
}

/**
 * Pide algo a la api y lo vuelve a pedir cuando cambia `key`. Descarta las
 * respuestas que llegan tarde. Con `cache` muestra de inmediato lo último que
 * se vio con esa clave: úsalo solo en lecturas, nunca para llenar un formulario.
 */
export function useResource<T>(
  key: string,
  load: () => Promise<T>,
  { cache = false }: { cache?: boolean } = {},
): Resource<T> {
  const seed = (from: string) =>
    (cache ? readCache<T>(from) : undefined) ?? null;
  const [state, setState] = useState<{
    key: string;
    data: T | null;
    error: unknown;
  }>(() => ({ key, data: seed(key), error: null }));
  const sequence = useRef(0);
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
  });

  const reload = useCallback(async () => {
    const mine = ++sequence.current;
    setState((current) => ({
      key,
      data:
        current.key === key
          ? current.data
          : ((cache ? readCache<T>(key) : undefined) ?? null),
      error: null,
    }));
    try {
      const data = await latestLoad.current();
      if (mine !== sequence.current) return;
      if (cache) writeCache(key, data);
      setState({ key, data, error: null });
    } catch (error) {
      if (mine === sequence.current) {
        setState((current) => ({ ...current, error }));
      }
    }
  }, [key, cache]);

  useEffect(() => {
    void reload();
    return () => {
      sequence.current += 1;
    };
  }, [reload]);

  const current = state.key === key;
  return {
    data: current ? state.data : seed(key),
    error: current ? state.error : null,
    reload,
  };
}
