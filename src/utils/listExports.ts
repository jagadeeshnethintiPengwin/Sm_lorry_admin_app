/**
 * The Trips and Bookings lists as spreadsheets — the web panel's Export.
 *
 * The same columns and the same words as the rows on screen, so a sheet
 * mailed from the phone matches the one a desk would have downloaded. Built
 * from the rows the office has loaded: the export says what the list says.
 */
import { distanceOf, kmProgress, type DistanceSource } from './distance';

export type Table = { headers: string[]; rows: string[][] };

const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string =>
  value == null ? '' : String(value).trim();

/** A trip's status as the list names it — handed over reads as such. */
export function tripStatusText(trip: unknown): string {
  const t = rec(trip);
  const status = text(t.status).toUpperCase();
  if (status === 'IN_TRANSIT' && t.deliveredAt) {
    return 'Delivered · awaiting completion';
  }
  return (
    {
      IN_TRANSIT: 'In transit',
      SCHEDULED: 'Scheduled',
      DELIVERED: 'Delivered',
      CANCELLED: 'Cancelled',
    }[status] ?? status
  );
}

export function tripsTable(trips: readonly unknown[]): Table {
  return {
    headers: ['Trip ID', 'Customer', 'Route', 'Driver', 'Vehicle', 'Progress', 'Status'],
    rows: trips.map(raw => {
      const t = rec(raw);
      const b = rec(t.booking);
      const d = distanceOf(t as DistanceSource);
      return [
        text(t.reference),
        text(rec(b.customer).company),
        `${text(b.pickupPlace)} → ${text(b.dropPlace)}`,
        text(rec(rec(t.driver).user).name),
        text(rec(t.vehicle).registration),
        `${kmProgress(d)} (${d.percent}%)`,
        tripStatusText(t),
      ];
    }),
  };
}

const day = (iso: unknown): string => {
  const at = typeof iso === 'string' ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';
};

export function bookingsTable(bookings: readonly unknown[]): Table {
  return {
    headers: ['Booking', 'Customer', 'Route', 'Material', 'Pickup', 'Status'],
    rows: bookings.map(raw => {
      const b = rec(raw);
      const load = [
        text(b.material),
        Number(b.weightTons) > 0 ? `${Number(b.weightTons)} t` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return [
        text(b.reference),
        text(rec(b.customer).company) || text(rec(b.customer).contactName),
        `${text(b.pickupPlace)} → ${text(b.dropPlace)}`,
        load,
        day(b.pickupAt),
        text(b.status),
      ];
    }),
  };
}

/** A dated file name — `smt-trips-2026-09-30`. */
export function exportFileBase(what: string, now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `smt-${what}-${y}-${m}-${d}`;
}
