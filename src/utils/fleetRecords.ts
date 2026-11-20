import {
  canonicalKind,
  carriesExpiry,
  documentLabel,
  liveHealth,
  storedHealthWithoutDate,
  type DateLike,
} from './documentDates';
import { PHASE_SHORT, tripPhase, type PhaseSource } from './tripPhase';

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

/**
 * `trip`, when given, words a running one by its phase — the server sets
 * IN_TRANSIT at Start, so a trip still heading to its pickup is not yet
 * "in transit" (see `tripPhase`).
 */
export const tripStatusMeta = (
  status: string | null | undefined,
  trip?: PhaseSource | null,
): { label: string; tone: TripTone } => {
  const meta = TRIP_STATUS_META[String(status ?? '').toUpperCase()] ?? {
    label: String(status ?? '—').replace(/_/g, ' '),
    tone: 'navy' as TripTone,
  };
  const phase = trip ? tripPhase({ ...trip, status }) : null;
  return phase === 'started' || phase === 'at-pickup'
    ? { ...meta, label: PHASE_SHORT[phase].toUpperCase() }
    : meta;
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
 * stamped — except the EXPIRING the server gives every placeholder a new lorry
 * starts with (see `storedHealthWithoutDate`); a card's back and the truck's
 * photos carry no date of their own and are left out.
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
    // No date: the stamp, less the EXPIRING every unfiled placeholder carries.
    const state = liveHealth(row.expiresAt, now) ?? storedHealthWithoutDate(row.health);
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

/**
 * The trip a driver is on now, as the profile's Current Trip card draws it.
 *
 * The web profile takes it from the driver's *own* trips — the one IN_TRANSIT
 * (`DriverProfile.tsx`). The app matched the live board on the plate of the
 * lorry assigned to the driver, so a driver running a trip in another lorry
 * (a swap after a breakdown, a reassignment) read "Not on a trip right now".
 *
 * Now the trip comes from the driver's trips, and the live board row with the
 * same trip id supplies the distance and route it carries; when the board has
 * no row for it (yet), the history row is enough to name it and open it.
 */
export function driverCurrentTrip<
  Live extends { tripId: string; reference?: string; route?: string },
>(
  ownTrips: readonly HistoryTrip[] | null | undefined,
  board: readonly Live[] | null | undefined,
): Live | { tripId: string; reference: string; route: string; status: string } | null {
  const current = (ownTrips ?? []).find(
    trip => String(trip.status ?? '').toUpperCase() === 'IN_TRANSIT',
  );
  if (!current) {
    return null;
  }
  const row = (board ?? []).find(item => item.tripId === current.id);
  if (row) {
    return row;
  }
  const pickup = current.booking?.pickupPlace?.trim();
  const drop = current.booking?.dropPlace?.trim();
  return {
    tripId: current.id,
    reference: current.reference,
    route: pickup || drop ? `${pickup || '—'} → ${drop || '—'}` : '',
    status: String(current.status),
  };
}
