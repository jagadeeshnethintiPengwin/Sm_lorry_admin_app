import { useCallback, useState } from 'react';

import { useDebounced } from './useDebounced';

/** How long typing rests before a list's search goes to the server. */
export const LIST_SEARCH_SETTLE_MS = 300;

/**
 * A list's search box: what is typed, the term the server is asked for once
 * typing rests, and whether the two still differ — so the screen can say
 * "Searching…" from the first keystroke rather than only once the request is
 * out, and never show "No trip matches" for a term it has not asked about.
 *
 * `clear()` empties the box and the term at once — for a list that replaces
 * the search with something else in the same tap (the Trips list's picked
 * customer), so no request goes out for the old term under the new filter.
 * `flush()` asks for what is typed now, without waiting for typing to rest —
 * the keyboard's Search key.
 */
export function useListSearch(delay: number = LIST_SEARCH_SETTLE_MS) {
  const [query, setQuery] = useState('');
  const settled = useDebounced(query.trim(), delay);
  /**
   * A term set at once by `clear()` or `flush()`, standing in for the settled
   * one it overrode (`over`) until the debounce moves on.
   */
  const [now, setNow] = useState<{ term: string; over: string } | null>(null);
  if (now !== null && settled !== now.over) {
    setNow(null);
  }
  const term = now !== null && settled === now.over ? now.term : settled;
  const clear = useCallback(() => {
    setNow({ term: '', over: settled });
    setQuery('');
  }, [settled]);
  const flush = useCallback(() => {
    setNow({ term: query.trim(), over: settled });
  }, [query, settled]);
  return { query, setQuery, term, settling: query.trim() !== term, clear, flush };
}
