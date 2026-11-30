import type { Page } from '@app/types';
import { useCallback, useEffect, useRef, useState } from 'react';

interface PagedState<T> {
  key: string;
  /** `null` mientras no llega la primera página. */
  items: T[] | null;
  nextCursor: string | null;
  error: unknown;
  loading: boolean;
}

/** Un listado paginado por cursor, con «Cargar más». */
export function usePaged<T>(
  key: string,
  loadPage: (cursor: string | undefined) => Promise<Page<T>>,
) {
  const empty: PagedState<T> = {
    key,
    items: null,
    nextCursor: null,
    error: null,
    loading: true,
  };
  const [state, setState] = useState(empty);
  const sequence = useRef(0);
  const lastCursor = useRef<string | undefined>(undefined);
  const latestLoad = useRef(loadPage);
  useEffect(() => {
    latestLoad.current = loadPage;
  });

  const fetchPage = useCallback(
    async (cursor: string | undefined) => {
      const mine = ++sequence.current;
      lastCursor.current = cursor;
      setState((current) =>
        current.key === key
          ? { ...current, error: null, loading: true }
          : {
              key,
              items: null,
              nextCursor: null,
              error: null,
              loading: true,
            },
      );
      try {
        const page = await latestLoad.current(cursor);
        if (mine !== sequence.current) return;
        setState((current) => ({
          key,
          items: cursor
            ? [...(current.items ?? []), ...page.items]
            : page.items,
          nextCursor: page.nextCursor,
          error: null,
          loading: false,
        }));
      } catch (error) {
        if (mine === sequence.current) {
          setState((current) => ({ ...current, error, loading: false }));
        }
      }
    },
    [key],
  );

  useEffect(() => {
    void fetchPage(undefined);
    return () => {
      sequence.current += 1;
    };
  }, [fetchPage]);

  const current = state.key === key ? state : empty;
  return {
    ...current,
    /** Vuelve a la primera página. */
    reload: () => fetchPage(undefined),
    loadMore: () => fetchPage(current.nextCursor ?? undefined),
    /** Repite la página que falló. */
    retry: () => fetchPage(lastCursor.current),
  };
}
