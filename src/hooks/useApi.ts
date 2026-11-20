import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { readCache, writeCache } from '../utils/apiCache';
import { forceFreshReads } from '../services/apiCacheAdapter';

/**
 * One way for a screen to read from the API.
 *
 * Every list in this app used to draw a literal array declared at the top of
 * its own file, so the panel showed the same forty-two lorries on every device
 * and never changed. Replacing those one screen at a time invites four
 * different opinions about what "still loading" looks like, so the fetching,
 * the failure and the empty case live here instead and each screen only says
 * what to call and how to draw a row.
 *
 * `refetch` is exposed for pull-to-refresh, and the data is re-read whenever
 * the screen comes back into focus — a driver added on another screen should
 * be on the roster when you navigate back to it, not after a restart.
 *
 * A re-read keeps what is on screen — the rows *and* the reason they could
 * not be refreshed — until it has an answer of its own. It used to clear the
 * error the moment it started, so a screen re-reading on a timer (Track Live,
 * every fifteen seconds) flipped from "offline" to "live" and back for the
 * length of every request while nothing had changed. A re-read with nothing
 * on screen yet — Retry after a failed first load — is a load: it shows the
 * spinner, not the empty state, while it asks.
 */
export type ApiState<T> = {
  data: T | null;
  /** True only for the first load; a refresh keeps the previous data on screen. */
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  /**
   * Reads again, quietly. Resolves once that read has settled — answered or
   * failed — so a caller can hold its own spinner exactly as long, or act on
   * what came back. Never rejects: the failure is in `error`.
   */
  refetch: () => Promise<void>;
};

export type UseApiOptions = {
  /**
   * Opt in to the persistent cache under this name. The screen then paints its
   * last answer the instant it opens and refreshes quietly behind it, instead
   * of a spinner and a round trip every visit. The filters (`deps`) are folded
   * into the stored key, so each filter combination caches on its own. Leave it
   * off for reads that must always be live, or that are too sensitive to keep
   * a copy of on disk.
   */
  cacheKey?: string;
};

export function useApi<T>(
  fetcher: () => Promise<T>,
  deps: readonly unknown[] = [],
  options: UseApiOptions = {},
): ApiState<T> {
  /*
   * The caller's dependencies, compared by value rather than by identity, and
   * the cache key they fold into. Computed before state so the initial state
   * can be seeded synchronously from the cache (MMKV reads in the same tick),
   * which is what lets a cached screen open with its rows already drawn.
   */
  const depsKey = JSON.stringify(deps);
  const cacheKey = options.cacheKey ? `${options.cacheKey}:${depsKey}` : null;
  const seed = cacheKey ? readCache<T>(cacheKey) : null;

  const [data, setData] = useState<T | null>(seed ? seed.value : null);
  // A cached screen is not "loading" — it has something to show while it
  // refreshes; only a screen with nothing cached shows the first-load spinner.
  const [loading, setLoading] = useState(!seed);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * The fetcher is almost always an inline arrow, which is a new function on
   * every render. Holding it in a ref keeps it out of the effect's dependency
   * list, so the screen re-reads when its *filters* change and not on every
   * keystroke that happens to re-render it.
   */
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  // A reply that arrives after the screen has gone must not set state on it.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /*
   * Whether any read has answered yet. A ref, not `data`: a fetcher may
   * answer `null` (nothing to read for this record), which is an answer.
   */
  const answered = useRef(Boolean(seed));

  // The live cache key, so `run` (memoised once) always writes under the key
  // for the filters in force when its answer lands.
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;

  /*
   * Which read is the latest. A slow answer to an older one — a re-read on
   * focus overtaken by a filter change — is dropped rather than painted over
   * the newer one, as `useServerPages` already does.
   */
  const generation = useRef(0);

  const run = useCallback(async (isRefresh: boolean) => {
    const mine = ++generation.current;
    const current = () => alive.current && mine === generation.current;
    if (isRefresh && answered.current) {
      // Quiet: rows and any standing error stay until this one answers.
      setRefreshing(true);
    } else {
      /*
       * A first read, a new filter, or a retry with nothing on screen yet:
       * a load. The old error answered a question no longer being asked.
       */
      setLoading(true);
      setError(null);
    }
    try {
      const result = await fetcherRef.current();
      if (current()) {
        answered.current = true;
        setData(result);
        setError(null);
        if (cacheKeyRef.current) {
          writeCache(cacheKeyRef.current, result);
        }
      }
    } catch (caught) {
      if (current()) {
        setError(
          caught instanceof Error ? caught.message : 'Could not load this',
        );
      }
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  /*
   * `depsKey` (serialised filters) and `cacheKey` are computed at the top of
   * the hook. The effect re-runs exactly when a filter's *value* changes.
   *
   * On each such change it paints the cached rows for the new filter at once,
   * if any, and refreshes quietly behind them; with nothing cached it is a
   * plain load with the spinner.
   */
  useEffect(() => {
    const hit = cacheKey ? readCache<T>(cacheKey) : null;
    if (hit) {
      setData(hit.value);
      setError(null);
      answered.current = true;
      setLoading(false);
      run(true);
    } else {
      answered.current = false;
      run(false);
    }
  }, [depsKey, cacheKey, run]);

  // Coming back to a list re-reads it, but quietly — the rows already on
  // screen stay put rather than flashing a spinner over themselves.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      run(true);
    }, [run]),
  );

  // An explicit refresh (pull-to-refresh, a Retry) is a real round trip: it
  // bypasses the read cache's freshness window so the user who asked for fresh
  // data gets it. The quiet re-read on focus does not — that is the repeat call
  // the cache exists to avoid.
  const refetch = useCallback(() => {
    forceFreshReads();
    return run(true);
  }, [run]);

  return { data, loading, refreshing, error, refetch };
}
