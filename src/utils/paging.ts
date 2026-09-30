/**
 * Paging for the fleet lists — vehicles, drivers, customers, documents.
 *
 * Every one of those screens used to read `limit: 100` once and filter on the
 * phone. The API refuses a larger page (`@Max(100)`), so the 101st lorry was
 * never drawn and nothing said so. These helpers are the other half of
 * server-side paging: whether another page exists, how a new page joins the
 * rows already on screen, and when a scroll has come close enough to the end
 * to ask for it.
 */

/** What the list endpoints send beside a page (`pageMeta` on the server). */
export type PageMetaLike = {
  total?: number;
  page?: number;
  limit?: number;
  pageCount?: number;
};

/** One page as the list endpoints answer it. */
export type ListPage<T> = {
  items: T[];
  meta?: PageMetaLike & Record<string, unknown>;
};

/**
 * Whether there is another page to read after the rows loaded so far.
 *
 * The server's own `page`/`pageCount` are the truth when they are there; a
 * total is the next best thing. With neither, a short page is the only sign
 * that the end was reached — a full one might have more behind it.
 */
export function hasMorePages(
  meta: PageMetaLike | undefined,
  loaded: number,
  lastBatch: number,
  limit: number,
): boolean {
  if (meta?.pageCount !== undefined && meta.page !== undefined) {
    return meta.page < meta.pageCount;
  }
  if (typeof meta?.total === 'number') {
    return loaded < meta.total;
  }
  return lastBatch >= limit;
}

/**
 * The rows on screen plus the next page, without doubles.
 *
 * A record added between two reads shifts every later row down by one, so the
 * first row of page 2 can be the last row of page 1 already drawn. Matching on
 * `id` keeps the list honest instead of drawing that lorry twice.
 */
export function mergeById<T extends { id?: unknown }>(
  current: readonly T[],
  incoming: readonly T[],
): T[] {
  const seen = new Set(current.map(row => String(row.id)));
  const fresh = incoming.filter(row => !seen.has(String(row.id)));
  return [...current, ...fresh];
}

/** The part of a ScrollView scroll event this needs. */
export type ScrollGeometry = {
  layoutMeasurement: { height: number };
  contentOffset: { y: number };
  contentSize: { height: number };
};

/**
 * Whether the reader has scrolled to within `threshold` points of the end —
 * the moment to fetch the next page, so it is usually there before they reach
 * the bottom.
 */
export function nearBottom(event: ScrollGeometry, threshold = 240): boolean {
  const { layoutMeasurement, contentOffset, contentSize } = event;
  if (contentSize.height <= 0) {
    return false;
  }
  return layoutMeasurement.height + contentOffset.y >= contentSize.height - threshold;
}

/**
 * Every page of a list, for an export.
 *
 * The export promises "what the filters show", which is every page of it, not
 * the pages scrolled through so far. Bounded by `maxPages` so a runaway total
 * cannot keep a phone reading forever — 20 pages of 100 is 2,000 rows, well
 * past any fleet this office runs.
 */
export async function fetchAllPages<T>(
  fetchPage: (page: number, limit: number) => Promise<ListPage<T>>,
  limit = 100,
  maxPages = 20,
): Promise<T[]> {
  let rows: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const { items, meta } = await fetchPage(page, limit);
    rows = [...rows, ...items];
    if (!hasMorePages(meta ? { ...meta, page: meta.page ?? page } : undefined, rows.length, items.length, limit)) {
      break;
    }
  }
  return rows;
}

/** `Showing 20 of 134` — the caption under a paged list, or '' when empty. */
export function showingLine(loaded: number, total: number | undefined, noun: string): string {
  if (loaded === 0) {
    return '';
  }
  const whole = typeof total === 'number' ? total : loaded;
  return loaded >= whole
    ? `${whole} ${noun}`
    : `Showing ${loaded} of ${whole} ${noun}`;
}
