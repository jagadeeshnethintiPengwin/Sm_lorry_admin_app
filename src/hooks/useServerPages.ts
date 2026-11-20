import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { hasMore as moreToCome, mergePage, type Page } from '@utils/listPaging';
import { readCache, writeCache } from '../utils/apiCache';

/**
 * A server-paged list: the first page when the filters change, the next one
 * on "Load more", and page one again on pull-to-refresh or on coming back.
 *
 * The same contract as `useApi` — `loading` only for a first read, the rows
 * kept on screen while a refresh is out — plus the one thing paging adds: a
 * reply to an older filter must never land on a newer one. Each read carries
 * a generation number, and anything answering for a generation that has
 * since moved on is dropped, so typing "SMT1" quickly cannot end with the
 * rows for "SMT" under a box that says "SMT1".
 *
 * And the same rules for a re-read as `useApi`: a refresh keeps the rows and
 * any standing error until it has its own answer, and a refresh with nothing
 * read yet for this filter (Retry after a failed first page) is a load — the
 * spinner, not "No trips match".
 */
export type ServerPages<T> = {
  items: T[];
  total: number;
  counts: Record<string, number>;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  /** Page one again, quietly; resolves once that read has settled. */
  refresh: () => Promise<void>;
};

export type UseServerPagesOptions = {
  /**
   * Opt in to the persistent cache under this name. Only page one — the view a
   * list opens on — is cached, so the screen paints its last rows the instant
   * it opens and refreshes quietly behind them, instead of a spinner and a
   * round trip to the live API on every visit and every cold start. "Load more"
   * pages are never cached. The filters (`deps`) fold into the stored key.
   */
  cacheKey?: string;
};

/** What page one caches — the rows and the counts a list opens on. */
type FirstPage<T> = { items: T[]; total: number; counts: Record<string, number> };

export function useServerPages<T extends { id: unknown }>(
  fetchPage: (page: number) => Promise<Page<T>>,
  deps: readonly unknown[],
  options: UseServerPagesOptions = {},
): ServerPages<T> {
  const depsKey = JSON.stringify(deps);
  const cacheKey = options.cacheKey ? `${options.cacheKey}:${depsKey}` : null;
  // MMKV reads in the same tick, so page one can be seeded synchronously and a
  // cached list opens with its rows already drawn.
  const seed = cacheKey ? readCache<FirstPage<T>>(cacheKey) : null;

  const [items, setItems] = useState<T[]>(seed ? seed.value.items : []);
  const [total, setTotal] = useState(seed ? seed.value.total : 0);
  const [counts, setCounts] = useState<Record<string, number>>(
    seed ? seed.value.counts : {},
  );
  const [page, setPage] = useState(1);
  // A seeded list has rows to show while it refreshes — not a first load.
  const [loading, setLoading] = useState(!seed);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The live cache key, so a page-one answer always writes under the key for
  // the filters in force when it lands.
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const generation = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /*
   * Whether page one has answered for the filter on screen. Cleared by a new
   * filter, whose rows are not these.
   */
  const answered = useRef(Boolean(seed));

  /** Page one — a new filter (`quiet` false) or a refresh (`quiet` true). */
  const first = useCallback(async (quiet: boolean) => {
    const mine = ++generation.current;
    if (quiet && answered.current) {
      // Rows and any standing error stay until this read answers.
      setRefreshing(true);
    } else {
      setLoading(true);
      setError(null);
      if (!quiet) {
        answered.current = false;
        setItems([]);
      }
    }
    try {
      const result = await fetchRef.current(1);
      if (!alive.current || mine !== generation.current) {
        return;
      }
      answered.current = true;
      setError(null);
      setItems(result.items);
      setTotal(result.total);
      setCounts(result.counts);
      setPage(1);
      if (cacheKeyRef.current) {
        writeCache(cacheKeyRef.current, {
          items: result.items,
          total: result.total,
          counts: result.counts,
        } satisfies FirstPage<T>);
      }
    } catch (caught) {
      if (alive.current && mine === generation.current) {
        setError(caught instanceof Error ? caught.message : 'Could not load this');
      }
    } finally {
      if (alive.current && mine === generation.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    // A cached first page for these exact filters: paint it at once and
    // revalidate quietly behind it; otherwise a plain load with the spinner.
    const hit = cacheKey ? readCache<FirstPage<T>>(cacheKey) : null;
    if (hit) {
      setItems(hit.value.items);
      setTotal(hit.value.total);
      setCounts(hit.value.counts);
      setError(null);
      answered.current = true;
      setLoading(false);
      first(true);
    } else {
      first(false);
    }
  }, [depsKey, cacheKey, first]);

  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      first(true);
    }, [first]),
  );

  const more = moreToCome(items.length, total);
  const loadMore = useCallback(async () => {
    if (loading || loadingMore || refreshing || !more) {
      return;
    }
    const mine = generation.current;
    const next = page + 1;
    setLoadingMore(true);
    try {
      const result = await fetchRef.current(next);
      if (!alive.current || mine !== generation.current) {
        return;
      }
      setItems(prev => mergePage(prev, result.items));
      setTotal(result.total);
      setCounts(result.counts);
      setPage(next);
    } catch (caught) {
      if (alive.current && mine === generation.current) {
        setError(caught instanceof Error ? caught.message : 'Could not load more');
      }
    } finally {
      if (alive.current) {
        setLoadingMore(false);
      }
    }
  }, [loading, loadingMore, refreshing, more, page]);

  const refresh = useCallback(() => first(true), [first]);

  return {
    items,
    total,
    counts,
    loading,
    refreshing,
    loadingMore,
    error,
    hasMore: more,
    loadMore,
    refresh,
  };
}
