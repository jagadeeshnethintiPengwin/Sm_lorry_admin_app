/**
 * Server-side paging for the Trips and Bookings lists.
 *
 * Both lists used to read the newest hundred rows once and split them into
 * tabs on the phone. Anything older than those hundred was unreachable — most
 * of a busy month's Delivered tab — the search box only searched what had
 * happened to load, and Bookings counted its tab badges from the same capped
 * set. Now the status, the date window and the search go to the server, the
 * badges come from its fleet-wide `meta.counts`, and more rows arrive a page
 * at a time.
 */

/** The API's own ceiling on `limit` (PaginationDto: `@Max(100)`). */
export const MAX_PAGE_SIZE = 100;

/** One page of a list, as the screens hold it. */
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  counts: Record<string, number>;
};

/**
 * The query for one page — only the filters that are set.
 *
 * Empty strings are left out rather than sent: the API validates `?search=`
 * and `?from=` as present-but-blank values, and a blank `status` is not "all".
 */
export function listQuery(o: {
  page: number;
  limit: number;
  status?: string | null;
  search?: string | null;
  from?: string | null;
  to?: string | null;
}): Record<string, string | number> {
  const query: Record<string, string | number> = {
    page: Math.max(1, Math.floor(o.page)),
    limit: Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(o.limit))),
  };
  const status = o.status?.trim();
  if (status) {
    query.status = status;
  }
  const search = o.search?.trim();
  if (search) {
    query.search = search;
  }
  if (o.from) {
    query.from = o.from;
  }
  if (o.to) {
    query.to = o.to;
  }
  return query;
}

/**
 * A new page added to what is on screen.
 *
 * Keyed by id: a row created while the office scrolls pushes every later page
 * down by one, so the first row of page 2 is the last row of page 1 again —
 * drawn twice, with a duplicate React key, without this.
 */
export function mergePage<T extends { id: unknown }>(
  shown: readonly T[],
  next: readonly T[],
): T[] {
  const seen = new Set(shown.map(row => String(row.id)));
  return [...shown, ...next.filter(row => !seen.has(String(row.id)))];
}

/** Whether another page is worth asking for. */
export function hasMore(loaded: number, total: number): boolean {
  return loaded < total;
}

/** A number from `meta`, or 0 — the badges never read "undefined". */
const n = (value: unknown): number => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
};

// ------------------------------------------------------------------ trips

export type TripTab = 'all' | 'transit' | 'scheduled' | 'delivered' | 'cancelled';

/**
 * The trip tabs, each with the status it sends and the key its badge reads
 * from `meta.counts` — which the trips endpoint names itself (`all`,
 * `inTransit`, …), unlike bookings.
 */
export const TRIP_TABS: ReadonlyArray<{
  key: TripTab;
  label: string;
  status: string | null;
  countKey: string;
}> = [
  { key: 'all', label: 'All', status: null, countKey: 'all' },
  { key: 'transit', label: 'Transit', status: 'IN_TRANSIT', countKey: 'inTransit' },
  { key: 'scheduled', label: 'Scheduled', status: 'SCHEDULED', countKey: 'scheduled' },
  { key: 'delivered', label: 'Delivered', status: 'DELIVERED', countKey: 'delivered' },
  { key: 'cancelled', label: 'Cancelled', status: 'CANCELLED', countKey: 'cancelled' },
];

export function tripTabCounts(
  counts: Record<string, unknown> | null | undefined,
): Record<TripTab, number> {
  const c = counts ?? {};
  const byTab = {} as Record<TripTab, number>;
  for (const tab of TRIP_TABS) {
    byTab[tab.key] = n(c[tab.countKey]);
  }
  // An older server sent no `all`; the four statuses are every trip.
  if (!byTab.all) {
    byTab.all =
      byTab.transit + byTab.scheduled + byTab.delivered + byTab.cancelled;
  }
  return byTab;
}

// --------------------------------------------------------------- bookings

export type BookingTab =
  | 'all'
  | 'pending'
  | 'approved'
  | 'completed'
  | 'cancelled'
  | 'rejected';

/** The booking tabs. Their badges read `meta.counts`, keyed by raw status. */
export const BOOKING_TABS: ReadonlyArray<{
  key: BookingTab;
  label: string;
  status: string | null;
}> = [
  { key: 'all', label: 'All', status: null },
  { key: 'pending', label: 'Pending', status: 'PENDING' },
  { key: 'approved', label: 'Approved', status: 'APPROVED' },
  { key: 'completed', label: 'Completed', status: 'COMPLETED' },
  { key: 'cancelled', label: 'Cancelled', status: 'CANCELLED' },
  { key: 'rejected', label: 'Rejected', status: 'REJECTED' },
];

/**
 * Tab badges from the bookings endpoint's counts, which are keyed by status
 * and carry no total — "All" is their sum, as the web panel adds it.
 */
export function bookingTabCounts(
  counts: Record<string, unknown> | null | undefined,
): Record<BookingTab, number> {
  const c = counts ?? {};
  const byTab = {} as Record<BookingTab, number>;
  let all = 0;
  for (const tab of BOOKING_TABS) {
    if (tab.status) {
      byTab[tab.key] = n(c[tab.status]);
      all += byTab[tab.key];
    }
  }
  byTab.all = all;
  return byTab;
}

/** The tab a booking sits in, for a row drawn under "All". */
export function bookingTabOf(status: unknown): BookingTab | null {
  const hit = BOOKING_TABS.find(
    tab => tab.status !== null && tab.status === String(status ?? '').toUpperCase(),
  );
  return hit ? hit.key : null;
}
