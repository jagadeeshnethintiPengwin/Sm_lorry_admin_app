import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import {
  hasMorePages,
  mergeById,
  type ListPage,
  type PageMetaLike,
} from '@utils/paging';

/**
 * A server-paged fleet list: page 1 on open, the next page on demand, and a
 * fresh page 1 whenever a filter changes.
 *
 * `useApi` reads one response, which suited lists fetched as `limit: 100` and
 * filtered on the phone — and hid the 101st record. This keeps `useApi`'s
 * manners (a quiet refresh on focus, no state set after the screen has gone,
 * dependencies compared by value) and adds the paging: `loadMore` appends the
 * next page, and every read is tagged with a generation so a slow reply for
 * an old filter can never overwrite the rows for the new one.
 *
 * `loadMore` is guarded by a ref rather than by state: a scroll fires it many
 * times a second, and two calls inside one frame would both see
 * `loadingMore === false` and fetch the same page twice.
 *
 * (The Trips and Bookings boards page through `useServerPages`, which speaks
 * their own list shape; this one speaks the fleet endpoints' `{ items, meta }`.)
 */
export type PagedState<T> = {
  items: T[];
  /** The latest page's meta — the counts and total describe the whole list. */
  meta: (PageMetaLike & Record<string, unknown>) | null;
  /** First load only; a refresh or a next page keeps the rows on screen. */
  loading: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  refetch: () => void;
};

export function usePagedList<T extends { id?: unknown }>(
  fetchPage: (page: number, limit: number) => Promise<ListPage<T>>,
  deps: readonly unknown[],
  limit = 30,
): PagedState<T> {
  const [items, setItems] = useState<T[]>([]);
  const [meta, setMeta] = useState<PagedState<T>['meta']>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  // The rows as last set, so a next page can be merged and measured in one go.
  const itemsRef = useRef<T[]>([]);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /*
   * Which read is current. Bumped on every page-1 load, so a page 2 still in
   * flight from before a filter change is dropped when it lands instead of
   * appending the old filter's rows to the new list.
   */
  const generation = useRef(0);
  const busy = useRef(false);

  const loadFirst = useCallback(
    async (quiet: boolean) => {
      generation.current += 1;
      const mine = generation.current;
      busy.current = true;
      // A next page still in flight for the old read will be dropped.
      setLoadingMore(false);
      if (quiet) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const result = await fetchRef.current(1, limit);
        if (!alive.current || mine !== generation.current) {
          return;
        }
        itemsRef.current = result.items;
        setItems(result.items);
        setMeta(result.meta ?? null);
        setPage(1);
        setHasMore(
          hasMorePages(
            result.meta ? { ...result.meta, page: result.meta.page ?? 1 } : undefined,
            result.items.length,
            result.items.length,
            limit,
          ),
        );
      } catch (caught) {
        if (alive.current && mine === generation.current) {
          setError(caught instanceof Error ? caught.message : 'Could not load this');
        }
      } finally {
        if (alive.current && mine === generation.current) {
          busy.current = false;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [limit],
  );

  const depsKey = JSON.stringify(deps);
  useEffect(() => {
    loadFirst(false);
  }, [depsKey, loadFirst]);

  // Coming back to the list re-reads page 1 quietly, as `useApi` does.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      loadFirst(true);
    }, [loadFirst]),
  );

  const loadMore = useCallback(() => {
    if (busy.current || !hasMore) {
      return;
    }
    const mine = generation.current;
    const next = page + 1;
    busy.current = true;
    setLoadingMore(true);
    fetchRef
      .current(next, limit)
      .then(result => {
        if (!alive.current || mine !== generation.current) {
          return;
        }
        const merged = mergeById(itemsRef.current, result.items);
        itemsRef.current = merged;
        setItems(merged);
        if (result.meta) {
          setMeta(result.meta);
        }
        setHasMore(
          hasMorePages(
            result.meta ? { ...result.meta, page: result.meta.page ?? next } : undefined,
            merged.length,
            result.items.length,
            limit,
          ),
        );
        setPage(next);
      })
      .catch(caught => {
        if (alive.current && mine === generation.current) {
          setError(caught instanceof Error ? caught.message : 'Could not load more');
        }
      })
      .finally(() => {
        if (alive.current && mine === generation.current) {
          busy.current = false;
          setLoadingMore(false);
        }
      });
  }, [hasMore, limit, page]);

  const refetch = useCallback(() => {
    loadFirst(true);
  }, [loadFirst]);

  return { items, meta, loading, loadingMore, refreshing, error, hasMore, loadMore, refetch };
}
