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
  /** What the search box matches against. */
  search: (row: Row) => string;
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
    if (term && !accessors.search(row).toLowerCase().includes(term)) {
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
