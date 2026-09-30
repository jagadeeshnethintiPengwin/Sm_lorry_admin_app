/**
 * Rupees, the way the web panel writes them — grouped the Indian way and in
 * whole rupees, because paise are noise on a lorry's running cost.
 */

const grouped = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Anything the API sends as money (`"4500.00"`, `4500`, null) as a number. */
export function amountOf(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** `₹4,500` / `₹1,25,000`. */
export function rupees(value: unknown): string {
  return `₹${grouped.format(Math.round(amountOf(value)))}`;
}

/**
 * `₹4.5K` / `₹1.2L` — a figure that has to fit in a metric cell a third of
 * the phone wide. Lakh rather than million, which is how the office counts.
 */
export function rupeesShort(value: unknown): string {
  const n = amountOf(value);
  if (n >= 1e5) {
    return `₹${(n / 1e5).toFixed(1)}L`;
  }
  if (n >= 1e3) {
    return `₹${(n / 1e3).toFixed(1)}K`;
  }
  return `₹${Math.round(n)}`;
}
