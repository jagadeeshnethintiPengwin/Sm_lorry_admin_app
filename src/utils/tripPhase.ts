/**
 * Where a running trip really is — started, at the pickup, or carrying the
 * load — rather than what its `status` alone says.
 *
 * The server moves a trip to `IN_TRANSIT` the moment the driver taps Start,
 * which is before they have reached the pickup, let alone loaded. Every
 * surface that printed "In transit" from the status therefore claimed a load
 * was on the road while the lorry was still driving out to collect it. The
 * timeline knows better: `REACHED_PICKUP` when the driver arrives, and
 * `PICKUP_COMPLETED` once the load is confirmed aboard — the same rule the web
 * panel follows (started → heading to pickup, pickup completed → in transit).
 *
 * The live board sends no timeline; its distance summary still says whether
 * the lorry is on its way to load (`stage: 'to-pickup'`), so that stands in.
 *
 * Pure: no React, no network.
 */
import { distanceOf, type DistanceSource } from './distance';

export type TripPhase =
  | 'scheduled'
  /** Started, driving out to the pickup — nothing loaded yet. */
  | 'started'
  /** At the pickup; the load is not yet confirmed aboard. */
  | 'at-pickup'
  /** Loaded and on the way to the drop. */
  | 'in-transit'
  /** Handed over; waiting on the customer and the office. */
  | 'awaiting-completion'
  | 'delivered'
  | 'cancelled';

export type PhaseSource = DistanceSource & { events?: unknown };

/**
 * Milestones that only follow a pickup — any of them means the load is
 * aboard, even on a trip whose pickup the office never filed.
 */
const PAST_PICKUP = [
  'PICKUP_COMPLETED',
  'IN_TRANSIT',
  'REACHED_DROP',
  'UNLOADED',
  'DELIVERED',
];

const stageOf = (event: unknown): string =>
  event && typeof event === 'object'
    ? String((event as { stage?: unknown }).stage ?? '').toUpperCase()
    : '';

/** The trip's phase, or null for a status this app does not know. */
export function tripPhase(
  trip: PhaseSource | null | undefined,
): TripPhase | null {
  const status = String(trip?.status ?? '').toUpperCase();
  switch (status) {
    case 'CANCELLED':
      return 'cancelled';
    case 'DELIVERED':
    case 'COMPLETED':
      return 'delivered';
    case 'SCHEDULED':
      return 'scheduled';
    case 'IN_TRANSIT':
      break;
    default:
      return null;
  }
  if (trip?.deliveredAt) {
    return 'awaiting-completion';
  }
  if (Array.isArray(trip?.events)) {
    const stages = new Set(trip.events.map(stageOf));
    if (PAST_PICKUP.some(stage => stages.has(stage))) {
      return 'in-transit';
    }
    return stages.has('REACHED_PICKUP') ? 'at-pickup' : 'started';
  }
  return distanceOf(trip).stage === 'to-pickup' ? 'started' : 'in-transit';
}

/** How each phase reads in a header or a sentence. */
export const PHASE_LABEL: Record<TripPhase, string> = {
  scheduled: 'Scheduled',
  started: 'Started · heading to pickup',
  'at-pickup': 'At pickup',
  'in-transit': 'In transit',
  'awaiting-completion': 'Delivered · awaiting completion',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

/** The same, where space is short (a list's pill). */
export const PHASE_SHORT: Record<TripPhase, string> = {
  ...PHASE_LABEL,
  started: 'Started · to pickup',
};

/**
 * A trip's status in words: its phase, or the raw status (`ON HOLD`) when the
 * app does not know it, or an empty string with none at all.
 */
export function tripStatusLabel(
  trip: PhaseSource | null | undefined,
  short = false,
): string {
  const phase = tripPhase(trip);
  if (phase) {
    return (short ? PHASE_SHORT : PHASE_LABEL)[phase];
  }
  return String(trip?.status ?? '').replace(/_/g, ' ');
}
