import {
  canonicalKind,
  carriesExpiry,
  documentLabel,
  liveHealth,
  type DateLike,
} from './documentDates';

/**
 * The record behind a lorry or a driver — its trip history, what it has
 * earned, and which of its papers need attention — as the detail screens and
 * the history screens read it.
 */

// ------------------------------------------------------------ trip history

export type TripStatus = 'SCHEDULED' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED';

/** One row of `GET vehicles|drivers/:id/trips`, the fields the app draws. */
export type HistoryTrip = {
  id: string;
  reference: string;
  status: TripStatus | string;
  createdAt: string;
  deliveredAt?: string | null;
  booking?: { pickupPlace?: string | null; dropPlace?: string | null } | null;
  vehicle?: { registration?: string | null; type?: string | null } | null;
  driver?: { user?: { name?: string | null } | null } | null;
};

/**
 * The lifetime tally the history endpoint sends with every page. Scoped to the
 * whole record, not the date window — so a narrowed list still sits under the
 * lorry's real totals.
 */
export type TripCounts = {
  all: number;
  scheduled: number;
  inTransit: number;
  delivered: number;
  cancelled: number;
};

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function tripCountsOf(meta: unknown): TripCounts {
  const counts = ((meta as { counts?: Record<string, unknown> } | null)?.counts ??
    {}) as Record<string, unknown>;
  return {
    all: num(counts.all),
    scheduled: num(counts.scheduled),
    inTransit: num(counts.inTransit),
    delivered: num(counts.delivered),
    cancelled: num(counts.cancelled),
  };
}

/** The fare on delivered trips — sent with a vehicle's or driver's history. */
export const revenueOf = (meta: unknown): number =>
  num((meta as { revenue?: unknown } | null)?.revenue);

export type TripTone = 'navy' | 'gold' | 'green' | 'red';

/** How each trip state reads on a history row. */
export const TRIP_STATUS_META: Record<string, { label: string; tone: TripTone }> = {
  SCHEDULED: { label: 'SCHEDULED', tone: 'navy' },
  IN_TRANSIT: { label: 'IN TRANSIT', tone: 'gold' },
  DELIVERED: { label: 'DELIVERED', tone: 'green' },
  CANCELLED: { label: 'CANCELLED', tone: 'red' },
};

export const tripStatusMeta = (status: string | null | undefined) =>
  TRIP_STATUS_META[String(status ?? '').toUpperCase()] ?? {
    label: String(status ?? '—').replace(/_/g, ' '),
    tone: 'navy' as TripTone,
  };

/** `Vizag → Hyderabad`, or a dash for a trip with no booking behind it. */
export function tripRoute(trip: Pick<HistoryTrip, 'booking'>): string {
  const from = trip.booking?.pickupPlace?.trim();
  const to = trip.booking?.dropPlace?.trim();
  return from || to ? `${from || '—'} → ${to || '—'}` : '—';
}

/**
 * The trip a record's timeline should describe: the one running now, else the
 * most recent. The history arrives newest first, so "most recent" is the head.
 */
export function timelineTrip<T extends { status?: string | null }>(
  trips: readonly T[],
): T | null {
  return (
    trips.find(t => String(t.status ?? '').toUpperCase() === 'IN_TRANSIT') ??
    trips[0] ??
    null
  );
}

/** `12 Sep 2026` — the day a trip is filed under (delivered, else raised). */
export function tripDay(trip: Pick<HistoryTrip, 'createdAt' | 'deliveredAt'>): string {
  const d = new Date(trip.deliveredAt ?? trip.createdAt);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ---------------------------------------------------------------- revenue

export type RevenueEntry = {
  tripId: string;
  reference: string;
  from: string | null;
  to: string | null;
  at: string;
  amount: number;
};

export type VehicleRevenue = {
  total: number;
  count: number;
  entries: RevenueEntry[];
  byMonth: Array<{ month: string; label: string; amount: number }>;
};

// ------------------------------------------------------------ lapsed papers

export type LapsedPaper = { kind: string; label: string; state: 'EXPIRED' | 'EXPIRING' };

type PaperRow = {
  kind?: string | null;
  expiresAt?: DateLike;
  health?: string | null;
};

/**
 * The papers that have run out or are about to, read from their expiry dates.
 *
 * Not from the stored `health`: that is stamped when a paper is saved and
 * nothing re-reads it, so a policy saved in good time last year still said
 * VALID after it lapsed. A paper with no date on file falls back to what was
 * stamped; a card's back and the truck's photos carry no date of their own and
 * are left out.
 */
export function lapsedPapers(
  documents: unknown,
  now: Date = new Date(),
): LapsedPaper[] {
  const rows = Array.isArray(documents) ? (documents as PaperRow[]) : [];
  const out: LapsedPaper[] = [];
  for (const row of rows) {
    const kind = canonicalKind(row?.kind);
    if (!kind || kind.endsWith('_BACK') || !carriesExpiry(kind)) {
      continue;
    }
    const live = liveHealth(row.expiresAt, now);
    const stored = String(row.health ?? '').toUpperCase();
    const state = live ?? (stored === 'EXPIRED' || stored === 'EXPIRING' ? stored : null);
    if (state === 'EXPIRED' || state === 'EXPIRING') {
      out.push({ kind, label: documentLabel(kind), state });
    }
  }
  // Expired first — it is the one stopping the lorry at a checkpoint.
  return out.sort((a, b) => (a.state === b.state ? 0 : a.state === 'EXPIRED' ? -1 : 1));
}

/** `Insurance has expired · PUC is expiring`. */
export function lapsedLine(papers: readonly LapsedPaper[]): string {
  return papers
    .map(p => {
      const name = p.label.charAt(0).toUpperCase() + p.label.slice(1);
      return `${name} ${p.state === 'EXPIRED' ? 'has expired' : 'is expiring'}`;
    })
    .join(' · ');
}
