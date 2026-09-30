/**
 * A booking's story, oldest first — the web panel's Activity card on Review
 * Booking.
 *
 * Placed by whom, turned down and why, and then everything its trip recorded.
 * A rejected booking showed only a red REJECTED chip here, with the reason the
 * customer had been sent nowhere on the screen; now the reason is the entry.
 */
import { eventsInOrder } from './tripAlerts';

export type BookingLogEntry = {
  key: string;
  label: string;
  note: string | null;
  at: string;
  tone: 'navy' | 'red' | 'green' | 'gold';
  stage: string;
};

const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** Who raised it: the company, else the contact, else the account's name. */
export function bookedBy(booking: unknown): string {
  const customer = rec(rec(booking).customer);
  return (
    text(customer.company) ||
    text(customer.contactName) ||
    text(rec(customer.user).name) ||
    'Customer'
  );
}

export function bookingLog(booking: unknown): BookingLogEntry[] {
  const b = rec(booking);
  const entries: BookingLogEntry[] = [];
  if (text(b.createdAt)) {
    entries.push({
      key: 'placed',
      label: 'Booking placed',
      note: `by ${bookedBy(b)}`,
      at: text(b.createdAt),
      tone: 'navy',
      stage: 'PLACED',
    });
  }
  const status = text(b.status).toUpperCase();
  if (status === 'REJECTED') {
    entries.push({
      key: 'rejected',
      label: 'Rejected by office',
      note: text(b.rejectReason) || null,
      at: text(b.decidedAt) || text(b.updatedAt) || text(b.createdAt),
      tone: 'red',
      stage: 'REJECTED',
    });
  }
  eventsInOrder(rec(b.trip).events).forEach((e, index) => {
    const stage = String(e.stage ?? '').toUpperCase();
    const label = String(e.label ?? stage);
    entries.push({
      key: e.id ?? `event-${index}`,
      label,
      note: e.note ?? null,
      at: e.occurredAt ?? '',
      tone:
        stage === 'EMERGENCY'
          ? 'red'
          : /deliver|complet/i.test(label)
            ? 'green'
            : 'gold',
      stage,
    });
  });
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (x, y) =>
        (Date.parse(x.entry.at) || 0) - (Date.parse(y.entry.at) || 0) ||
        x.index - y.index,
    )
    .map(({ entry }) => entry);
}

/** The reason a rejected booking was turned down, or null. */
export function rejectReasonOf(booking: unknown): string | null {
  const b = rec(booking);
  return text(b.status).toUpperCase() === 'REJECTED'
    ? text(b.rejectReason) || null
    : null;
}
