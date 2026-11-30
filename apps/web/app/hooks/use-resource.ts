import { useCallback, useEffect, useRef, useState } from 'react';

export interface Resource<T> {
  /** `null` mientras no llega la primera respuesta. */
  data: T | null;
  error: unknown;
  /** Vuelve a pedirlo sin ocultar lo que ya se muestra. */
  reload: () => Promise<void>;
}

/**
 * Pide algo a la api y lo vuelve a pedir cuando cambia `key`. Descarta las
 * respuestas que llegan tarde.
 */
export function useResource<T>(
  key: string,
  load: () => Promise<T>,
): Resource<T> {
  const [state, setState] = useState<{
    key: string;
    data: T | null;
    error: unknown;
  }>({ key, data: null, error: null });
  const sequence = useRef(0);
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
  });

  const reload = useCallback(async () => {
    const mine = ++sequence.current;
    setState((current) => ({
      key,
      data: current.key === key ? current.data : null,
      error: null,
    }));
    try {
      const data = await latestLoad.current();
      if (mine === sequence.current) setState({ key, data, error: null });
    } catch (error) {
      if (mine === sequence.current) {
        setState((current) => ({ ...current, error }));
      }
    }
  }, [key]);

  useEffect(() => {
    void reload();
    return () => {
      sequence.current += 1;
    };
  }, [reload]);

  const current = state.key === key;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    reload,
  };
}
