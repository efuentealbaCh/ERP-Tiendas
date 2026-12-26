import type { Page } from '@app/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readCache, writeCache } from '@/lib/cache';

interface Loaded<P extends Page<unknown>> {
  items: P['items'];
  nextCursor: string | null;
  /** La primera página, con los totales que traiga además de sus filas. */
  first: P;
}

interface PagedState<P extends Page<unknown>> {
  scope: string;
  filters: string;
  loaded: Loaded<P> | null;
  /** Lo que se muestra todavía es de los filtros anteriores. */
  stale: boolean;
  error: unknown;
  loading: boolean;
}

export interface Paged<P extends Page<unknown>> {
  /** `null` mientras no llega la primera página. */
  items: P['items'] | null;
  first: P | null;
  nextCursor: string | null;
  stale: boolean;
  error: unknown;
  loading: boolean;
  /** Vuelve a pedir todo lo que ya se cargó, sin perder el lugar. */
  reload: () => Promise<void>;
  loadMore: () => Promise<void>;
  /** Repite lo último que falló. */
  retry: () => Promise<void>;
}

/**
 * Un listado paginado por cursor. `scope` dice de quién es (la ruta con el
 * negocio y el local) y `filters`, qué parte se mira: al cambiar los filtros se
 * conserva lo anterior, marcado con `stale`, hasta que llega lo nuevo; al
 * cambiar de `scope` no se conserva nada. Al volver a la pantalla muestra lo
 * último que se vio mientras lo actualiza.
 */
export function usePaged<P extends Page<unknown>>(
  scope: string,
  filters: string,
  loadPage: (cursor: string | undefined) => Promise<P>,
): Paged<P> {
  const cacheKey = `${scope}|${filters}`;
  const [state, setState] = useState<PagedState<P>>(() => ({
    scope,
    filters,
    loaded: readCache<Loaded<P>>(cacheKey) ?? null,
    stale: false,
    error: null,
    loading: true,
  }));
  const sequence = useRef(0);
  const lastAttempt = useRef<'all' | 'more'>('all');
  const latest = useRef({ loadPage, state });
  useEffect(() => {
    latest.current = { loadPage, state };
  });

  const loadAll = useCallback(async () => {
    const mine = ++sequence.current;
    lastAttempt.current = 'all';
    const { state: current } = latest.current;
    const same = current.scope === scope && current.filters === filters;
    const known = same
      ? current.loaded
      : (readCache<Loaded<P>>(cacheKey) ?? null);
    const wanted = known?.items.length ?? 0;
    setState({
      scope,
      filters,
      loaded: known ?? (current.scope === scope ? current.loaded : null),
      stale: known === null && current.scope === scope && !!current.loaded,
      error: null,
      loading: true,
    });
    try {
      let first: P | null = null;
      let cursor: string | undefined;
      const items: unknown[] = [];
      do {
        const page = await latest.current.loadPage(cursor);
        if (mine !== sequence.current) return;
        first ??= page;
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor && items.length < wanted);
      const loaded = { items, nextCursor: cursor ?? null, first };
      writeCache(cacheKey, loaded);
      setState({
        scope,
        filters,
        loaded,
        stale: false,
        error: null,
        loading: false,
      });
    } catch (error) {
      if (mine !== sequence.current) return;
      // Lo de otros filtros no responde a lo que se pidió: se retira.
      setState((s) => ({
        ...s,
        loaded: s.stale ? null : s.loaded,
        stale: false,
        error,
        loading: false,
      }));
    }
  }, [scope, filters, cacheKey]);

  const loadMore = useCallback(async () => {
    const { loaded, stale } = latest.current.state;
    if (!loaded?.nextCursor || stale) return;
    const mine = ++sequence.current;
    lastAttempt.current = 'more';
    setState((s) => ({ ...s, error: null, loading: true }));
    try {
      const page = await latest.current.loadPage(loaded.nextCursor);
      if (mine !== sequence.current) return;
      const next = {
        items: [...loaded.items, ...page.items],
        nextCursor: page.nextCursor,
        first: loaded.first,
      };
      writeCache(cacheKey, next);
      setState((s) => ({ ...s, loaded: next, loading: false }));
    } catch (error) {
      if (mine === sequence.current) {
        setState((s) => ({ ...s, error, loading: false }));
      }
    }
  }, [cacheKey]);

  useEffect(() => {
    void loadAll();
    return () => {
      sequence.current += 1;
    };
  }, [loadAll]);

  const current = state.scope === scope;
  const settled = current && state.filters === filters;
  const loaded = current ? state.loaded : null;
  return {
    items: loaded?.items ?? null,
    first: loaded?.first ?? null,
    nextCursor: settled ? (loaded?.nextCursor ?? null) : null,
    stale: state.stale || (current && !settled && loaded !== null),
    error: settled ? state.error : null,
    loading: state.loading || !settled,
    reload: loadAll,
    loadMore,
    retry: () => (lastAttempt.current === 'more' ? loadMore() : loadAll()),
  };
}
