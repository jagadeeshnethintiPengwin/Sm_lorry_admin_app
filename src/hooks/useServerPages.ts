import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { hasMore as moreToCome, mergePage, type Page } from '@utils/listPaging';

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
  refresh: () => void;
};

export function useServerPages<T extends { id: unknown }>(
  fetchPage: (page: number) => Promise<Page<T>>,
  deps: readonly unknown[],
): ServerPages<T> {
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  /** Page one — a new filter (`quiet` false) or a refresh (`quiet` true). */
  const first = useCallback(async (quiet: boolean) => {
    const mine = ++generation.current;
    if (quiet) {
      setRefreshing(true);
    } else {
      setLoading(true);
      setItems([]);
    }
    setError(null);
    try {
      const result = await fetchRef.current(1);
      if (!alive.current || mine !== generation.current) {
        return;
      }
      setItems(result.items);
      setTotal(result.total);
      setCounts(result.counts);
      setPage(1);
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

  const depsKey = JSON.stringify(deps);
  useEffect(() => {
    first(false);
  }, [depsKey, first]);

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

  const refresh = useCallback(() => {
    first(true);
  }, [first]);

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
