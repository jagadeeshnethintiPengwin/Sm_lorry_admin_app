/**
 * The notification feed's filters — category tabs with counts, and "unread
 * only" — as the web panel's activity feed offers them.
 *
 * Kept apart from the screen because the counts have to agree with the rows
 * they label, whatever filter is on: a tab that says "Trips (4)" and opens on
 * three rows reads as a list that lost one.
 */

/** The categories the server raises notifications under. */
export type FeedCategory =
  | 'BOOKINGS'
  | 'TRIPS'
  | 'DRIVERS'
  | 'DELIVERY'
  | 'GPS'
  | 'WALLET'
  | 'SYSTEM';

export type FeedTab = 'ALL' | FeedCategory;

/**
 * The tabs, in the web panel's order.
 *
 * `WALLET` and `SYSTEM` have no tab of their own there either — they are rare,
 * and a strip of seven tabs does not fit a phone — so they are only reachable
 * under All.
 */
export const FEED_TABS: ReadonlyArray<{ key: FeedTab; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'BOOKINGS', label: 'Bookings' },
  { key: 'TRIPS', label: 'Trips' },
  { key: 'DRIVERS', label: 'Drivers' },
  { key: 'DELIVERY', label: 'Delivery' },
  { key: 'GPS', label: 'GPS' },
];

/** What a row needs for filtering — the screen's own row type carries more. */
export type FeedRow = { category: string; unread?: boolean };

/** A category as the server spelt it, upper-cased, `SYSTEM` when missing. */
export const categoryOf = (value: unknown): FeedCategory => {
  const upper = String(value ?? '').toUpperCase();
  return (
    [
      'BOOKINGS',
      'TRIPS',
      'DRIVERS',
      'DELIVERY',
      'GPS',
      'WALLET',
      'SYSTEM',
    ] as const
  ).includes(upper as FeedCategory)
    ? (upper as FeedCategory)
    : 'SYSTEM';
};

/**
 * How many rows each tab would show.
 *
 * Counted with the unread filter applied, so the number on a tab is the number
 * of rows it opens on. With the filter off it is simply every row.
 */
export function feedCounts(
  rows: readonly FeedRow[],
  unreadOnly: boolean,
): Record<FeedTab, number> {
  const counts: Record<FeedTab, number> = {
    ALL: 0,
    BOOKINGS: 0,
    TRIPS: 0,
    DRIVERS: 0,
    DELIVERY: 0,
    GPS: 0,
    WALLET: 0,
    SYSTEM: 0,
  };
  for (const row of rows) {
    if (unreadOnly && !row.unread) {
      continue;
    }
    counts.ALL += 1;
    counts[categoryOf(row.category)] += 1;
  }
  return counts;
}

/** The rows one tab shows, with or without the ones already read. */
export function filterFeed<T extends FeedRow>(
  rows: readonly T[],
  tab: FeedTab,
  unreadOnly: boolean,
): T[] {
  return rows.filter(row => {
    if (tab !== 'ALL' && categoryOf(row.category) !== tab) {
      return false;
    }
    return !(unreadOnly && !row.unread);
  });
}
