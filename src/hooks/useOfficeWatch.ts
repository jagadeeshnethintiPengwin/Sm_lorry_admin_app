import { useSyncExternalStore } from 'react';

import { officeWatch } from '@services/officeWatch';
import type { WatchState } from '@utils/officeWatchCore';

/**
 * The office watch's current state, re-rendering only when it changes.
 *
 * `useSyncExternalStore` rather than a subscribe-in-an-effect: the watch is
 * module state that changes outside React, and this is the hook made for
 * reading exactly that without a stale first render.
 */
export function useOfficeWatch(): WatchState {
  return useSyncExternalStore(officeWatch.subscribe, officeWatch.getState);
}

/** Just the pending-bookings count — `null` until the first read lands. */
export function usePendingBookings(): number | null {
  return useOfficeWatch().pendingBookings;
}
