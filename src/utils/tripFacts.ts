/**
 * The facts of a trip an office user reaches for on the phone — what is on
 * the lorry, how heavy, when it was to be collected, which booking it came
 * from, and the lorry itself — read off `GET /trips/:id`, which already
 * carries all of it.
 *
 * The trip screen showed the route, the people and the money but not the
 * load: a customer ringing to ask "is that the 12-ton steel?" had to be put on
 * hold while someone found a desk. The web panel's "Load & route" and
 * "Appointed vehicle" cards, as rows.
 */
import { eventsInOrder } from './tripAlerts';
import { tripDocIsPhoto } from './tripDocuments';

export type FactRow = { label: string; value: string };

const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : value == null ? '' : String(value);

const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/** `12.5` → `12.5 t`; nothing, zero or rubbish → empty. */
export function tonsLabel(value: unknown): string {
  const tons = Number(value);
  return Number.isFinite(tons) && tons > 0
    ? `${Math.round(tons * 1000) / 1000} t`
    : '';
}

/** `2026-09-30T…` → `30 Sep 2026`; anything unparseable → empty. */
export function dayLabelOf(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) {
    return '';
  }
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? ''
    : at.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
}

/**
 * The weight actually loaded, as the pickup recorded it — "Loaded 12.5 Ton ·
 * Confirmed by the office". It lives only in that event's note (the trip has
 * no column for it), written by the same service whichever app confirmed the
 * pickup, so the phrase is stable. Null before the pickup, or when nobody
 * weighed it.
 */
export function loadedTonsOf(events: unknown): number | null {
  for (const e of eventsInOrder(events).reverse()) {
    if (String(e.stage ?? '').toUpperCase() !== 'PICKUP_COMPLETED') {
      continue;
    }
    const match = /Loaded\s+([\d.]+)\s*Ton/i.exec(e.note ?? '');
    const tons = match ? Number(match[1]) : NaN;
    return Number.isFinite(tons) && tons > 0 ? tons : null;
  }
  return null;
}

/**
 * The load and schedule, in the order the office reads them. A field the
 * booking never carried is left out rather than shown as a dash, except the
 * three every booking has — material, weight and pickup date.
 */
export function loadFacts(trip: unknown): FactRow[] {
  const t = rec(trip);
  const b = rec(t.booking);
  const declared = tonsLabel(b.weightTons);
  const loaded = loadedTonsOf(t.events);
  const rows: FactRow[] = [
    { label: 'Booking', value: text(b.reference) ? `#${text(b.reference)}` : '' },
    { label: 'Material', value: text(b.material) || '—' },
    { label: 'Declared weight', value: declared || '—' },
    {
      label: 'Loaded weight',
      value: loaded !== null ? tonsLabel(loaded) : '',
    },
    { label: 'Units', value: text(b.units) },
    { label: 'Package', value: text(b.packageType) },
    {
      label: 'Pickup date',
      value:
        [dayLabelOf(b.pickupAt), text(b.timeSlot)].filter(Boolean).join(', ') ||
        '—',
    },
    { label: 'Expected delivery', value: dayLabelOf(b.expectedAt) },
  ];
  return rows.filter(row => row.value !== '');
}

/** The appointed lorry beyond its plate — type, capacity, make, model · year. */
export function vehicleFacts(trip: unknown): FactRow[] {
  const v = rec(rec(trip).vehicle);
  const modelYear = [text(v.model), text(v.year)].filter(Boolean).join(' · ');
  return [
    { label: 'Type', value: text(v.type) },
    { label: 'Capacity', value: text(v.capacity) },
    { label: 'Make', value: text(v.make) },
    { label: 'Model / Year', value: modelYear },
  ].filter(row => row.value !== '');
}

/**
 * Why a cancelled trip was called off, from the trip's own column or — on a
 * record that predates it — the cancellation event's note. Null for any trip
 * that is not cancelled.
 */
export function cancelReasonOf(trip: unknown): string | null {
  const t = rec(trip);
  if (t.status !== 'CANCELLED') {
    return null;
  }
  const own = text(t.cancelReason);
  if (own) {
    return own;
  }
  const event = eventsInOrder(t.events)
    .reverse()
    .find(e => String(e.stage ?? '').toUpperCase() === 'CANCELLED');
  return text(event?.note) || null;
}

/**
 * A trip's filed documents, split the way the office checks them before
 * completing a run: the photos from the drop, the photos from the loading,
 * and the papers (scans and PDFs). The web panel's completion review shows
 * the same three.
 */
export function reviewDocuments<
  T extends { kind?: unknown; name?: unknown; fileUrl?: unknown },
>(docs: readonly T[]): { delivery: T[]; loading: T[]; papers: T[] } {
  const isPhoto = (doc: T) => tripDocIsPhoto(doc);
  const delivery: T[] = [];
  const loading: T[] = [];
  const papers: T[] = [];
  for (const doc of docs) {
    if (!isPhoto(doc)) {
      papers.push(doc);
    } else if (String(doc.kind ?? '').toUpperCase() === 'POD') {
      delivery.push(doc);
    } else {
      loading.push(doc);
    }
  }
  return { delivery, loading, papers };
}
