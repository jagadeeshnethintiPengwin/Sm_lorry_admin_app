/**
 * Narrowing a report table on the phone the way the web panel's report screen
 * does: free-text search, a status dropdown on the reports that have a status
 * (vehicles, drivers), and a date range on each report's own date — Delivered,
 * Joined, Added, Since.
 *
 * All of it is client-side over `GET /reports/table/:kind`, exactly as on the
 * web, so both surfaces filter the same rows the same way and an export made
 * after filtering is the filtered table.
 */

/** `{ from, to }` as ISO `YYYY-MM-DD`, either end optional — `DateFilter`'s value. */
export type DayRange = { from?: string; to?: string };

export type ReportFilterAccessors<Row> = {
  /**
   * What the search box matches against — one string, or the row's cells, each
   * matched on its own as the web table does (`r.some(cell => …)`), so a term
   * never matches across the join of two neighbouring columns.
   */
  search: (row: Row) => string | readonly string[];
  /** The row's status, for the reports that filter on one. */
  status?: (row: Row) => string;
  /** The ISO date the date filter narrows on, or null when the row has none. */
  date?: (row: Row) => string | null;
};

export type ReportFilterState = {
  query: string;
  /** `''` or `'all'` means every status. */
  status: string;
  range: DayRange;
};

/** Start of `from`, end of `to`, in local time; null for an open end. */
export function rangeBounds(range: DayRange): {
  from: number | null;
  to: number | null;
} {
  const at = (day: string | undefined, time: string) => {
    if (!day) {
      return null;
    }
    const ms = new Date(`${day}T${time}`).getTime();
    return Number.isNaN(ms) ? null : ms;
  };
  return { from: at(range.from, '00:00:00'), to: at(range.to, '23:59:59.999') };
}

/**
 * The rows that pass every filter.
 *
 * A row with no date, or one that will not parse, is left out once a date range
 * is set — it cannot be shown to fall inside it — and kept when none is, which
 * is the web panel's rule too.
 */
export function filterReportRows<Row>(
  rows: readonly Row[],
  accessors: ReportFilterAccessors<Row>,
  state: ReportFilterState,
): Row[] {
  const term = state.query.trim().toLowerCase();
  const wantStatus =
    accessors.status && state.status && state.status !== 'all'
      ? state.status
      : null;
  const { from, to } = rangeBounds(state.range);
  const byDate = Boolean(accessors.date) && (from !== null || to !== null);

  return rows.filter(row => {
    if (wantStatus && accessors.status?.(row) !== wantStatus) {
      return false;
    }
    if (term && !matchesTerm(accessors.search(row), term)) {
      return false;
    }
    if (byDate) {
      const iso = accessors.date?.(row);
      const ms = iso ? Date.parse(iso) : NaN;
      if (Number.isNaN(ms)) {
        return false;
      }
      if (from !== null && ms < from) {
        return false;
      }
      if (to !== null && ms > to) {
        return false;
      }
    }
    return true;
  });
}

/** Whether a lower-cased term is in the text, or in any one of the cells. */
function matchesTerm(haystack: string | readonly string[], term: string): boolean {
  return typeof haystack === 'string'
    ? haystack.toLowerCase().includes(term)
    : haystack.some(cell => String(cell).toLowerCase().includes(term));
}

/** The distinct statuses present, sorted — the dropdown's options. */
export function statusOptions<Row>(
  rows: readonly Row[],
  status: ((row: Row) => string) | undefined,
): string[] {
  if (!status) {
    return [];
  }
  const seen = new Set<string>();
  for (const row of rows) {
    const value = String(status(row) ?? '').trim();
    if (value && value !== '—') {
      seen.add(value);
    }
  }
  return [...seen].sort();
}

/** Rows on one page of a report — the web report screen's `PAGE_SIZE`. */
export const REPORT_PAGE_SIZE = 15;

export type ReportPage = {
  /** The page shown, held inside `1…pageCount`. */
  page: number;
  pageCount: number;
  /** Slice bounds into the filtered rows. */
  start: number;
  end: number;
  /** "Showing 16–30 of 42 (3 filtered out)" — the web table's caption. */
  caption: string;
};

/**
 * One page of the filtered rows, and the caption under it.
 *
 * The phone drew every row of a report at once in one scroll view — fine for
 * twenty, heavy for a year of trips. The web table pages fifteen at a time and
 * says where it is; so does this. A page past the end (the filter narrowed
 * under it) is held to the last one, as the web's `shownPage` is.
 */
export function reportPage(
  total: number,
  filteredOut: number,
  page: number,
  size: number = REPORT_PAGE_SIZE,
): ReportPage {
  const pageCount = Math.max(1, Math.ceil(total / size));
  const shown = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const start = (shown - 1) * size;
  const end = Math.min(start + size, total);
  const from = total ? start + 1 : 0;
  return {
    page: shown,
    pageCount,
    start,
    end,
    caption: `Showing ${from}–${end} of ${total}${
      filteredOut > 0 ? ` (${filteredOut} filtered out)` : ''
    }`,
  };
}
