/**
 * The Reports screen's figures, drawn from `GET /reports/financial-year` and
 * `GET /reports/trips-per-month` — the same payloads the web panel's Financial
 * Year and Trip Volume panels read.
 *
 * The arithmetic lives here so the charts can be tested without a screen: bars
 * are a share of the busiest bar (a fixed ceiling would flatten a quiet year to
 * a strip along the bottom), and a year of zeroes draws flat rather than
 * dividing by zero.
 */

/** `₹1.20L` / `₹45.0K` / `₹2.10Cr` — a compact figure for a headline tile. */
export function rupeesShort(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  const sign = n < 0 ? '-' : '';
  const v = Math.abs(n);
  if (v >= 1e7) {
    return `${sign}₹${(v / 1e7).toFixed(2)}Cr`;
  }
  if (v >= 1e5) {
    return `${sign}₹${(v / 1e5).toFixed(2)}L`;
  }
  if (v >= 1e3) {
    return `${sign}₹${(v / 1e3).toFixed(1)}K`;
  }
  return `${sign}₹${Math.round(v)}`;
}

/** `₹1,23,456` — whole rupees, grouped the Indian way. */
export function rupeesFull(value: number): string {
  const n = Number.isFinite(value) ? Math.round(value) : 0;
  return `₹${new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(n)}`;
}

/** `12,480 km`. */
export function kmLabel(km: number): string {
  const n = Number.isFinite(km) ? Math.round(km) : 0;
  return `${new Intl.NumberFormat('en-IN').format(n)} km`;
}

/** Percent of `peak`, 0–100, never NaN. */
export function shareOf(value: number, peak: number): number {
  if (
    !Number.isFinite(value) ||
    value <= 0 ||
    !Number.isFinite(peak) ||
    peak <= 0
  ) {
    return 0;
  }
  return Math.min(100, Math.round((value / peak) * 100));
}

/** One month of the P&L, as the server sends it. */
export type FyMonth = {
  key: string;
  label: string;
  revenue: number;
  expenses: number;
  profit: number;
  completed: number;
  cancelled: number;
};

/**
 * The paired revenue/expense bars, each as a share of the year's biggest
 * figure on either side — so a month's two bars can be compared with each
 * other and with every other month on the one scale.
 */
export function monthBars(
  months: readonly FyMonth[],
): Array<{ key: string; label: string; revenue: number; expenses: number }> {
  const peak = Math.max(1, ...months.map(m => Math.max(m.revenue, m.expenses)));
  return months.map(m => ({
    key: m.key,
    label: m.label,
    revenue: shareOf(m.revenue, peak),
    expenses: shareOf(m.expenses, peak),
  }));
}

/** A ranked list's bar widths, each a share of the first (largest) entry. */
export function rankedWidths<T>(
  rows: readonly T[],
  valueOf: (row: T) => number,
): Array<T & { width: number }> {
  const peak = Math.max(1, ...rows.map(row => Number(valueOf(row)) || 0));
  return rows.map(row => ({
    ...row,
    width: shareOf(Number(valueOf(row)) || 0, peak),
  }));
}

/** One month of `GET /reports/trips-per-month`. */
export type TripMonth = {
  month: string;
  label: string;
  completed: number;
  cancelled: number;
  active: number;
};

/** The six-month volume bars, and the span they cover for the heading. */
export function volumeBars(months: readonly TripMonth[]): {
  bars: Array<{ month: string; label: string; total: number; height: number }>;
  period: string;
} {
  const totals = months.map(
    m =>
      (Number(m.completed) || 0) +
      (Number(m.cancelled) || 0) +
      (Number(m.active) || 0),
  );
  const peak = Math.max(1, ...totals);
  return {
    bars: months.map((m, i) => ({
      month: m.month,
      label: m.label,
      total: totals[i],
      height: shareOf(totals[i], peak),
    })),
    period: months.length
      ? `${months[0].label} – ${months[months.length - 1].label}`
      : 'Last 6 months',
  };
}
