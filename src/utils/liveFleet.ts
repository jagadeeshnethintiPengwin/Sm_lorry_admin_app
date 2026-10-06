import { palette } from '@theme/colors';
import type { LiveTrip } from '@services/fleet.service';

/**
 * How a row of the live board is read — one set of rules for every surface.
 *
 * The fleet map, its legend, the vehicle cards and the single-trip screen all
 * need the same answers: is this lorry moving, what colour is it, what does its
 * pill say. They used to work it out separately, and the fleet screen called a
 * lorry "moving" because its *trip* was `IN_TRANSIT` — so a truck parked at a
 * dhaba for an hour was drawn as on the move. Decided here once, the map and
 * the list cannot disagree about a vehicle.
 */

/** What a lorry's GPS unit says it is doing — the server's vocabulary. */
export type Motion = 'moving' | 'idling' | 'parked' | 'not_reporting';

/**
 * What a lorry is doing, as drawn: the truck's fill, the card's rail, the pill.
 *
 * The GPS unit's motions, with `not_reporting` read as `no_signal` (which the
 * phone feed can also reach, by going quiet), plus `delivered`: the load is
 * handed over and the trip waits on the customer and the office — standing at
 * the drop is expected, not a stop to chase.
 */
export type FleetTone =
  | 'moving'
  | 'idling'
  | 'parked'
  | 'yard'
  | 'no_signal'
  | 'delivered';

/**
 * Which filter a row falls under — exactly one each, so the counts add up.
 *
 * `off_trip` wins over motion: a tracked lorry that is not on an open trip is
 * counted as "not on a trip" whether it is parked in the yard or being driven.
 */
export type FleetBucket = 'moving' | 'stopped' | 'no_signal' | 'off_trip' | 'delivered';

/** The pill's wording decides its colour, so it carries its own kind. */
export type PillKind = FleetTone | 'at_pickup' | 'off_trip';

/**
 * Green for green text.
 *
 * `palette.green` on `greenTint` is too faint to read at pill size; this is
 * the darker green the web panel uses for the same "delivered" line.
 */
export const GREEN_TEXT = '#15803d';

/**
 * The GPS unit's motions in colour — the web panel's `MOTION_META`, hex for
 * hex: green on the move, amber idling with the engine on, red parked and grey
 * when the unit has gone quiet. The colours the office already reads on the
 * WheelsEye map, so the trucks, the tabs and the badges all agree.
 */
export const MOTION_COLOURS: Record<Motion, { colour: string; tint: string }> = {
  moving: { colour: '#16a34a', tint: '#dcfce7' },
  idling: { colour: '#d97706', tint: '#fef3c7' },
  parked: { colour: '#dc2626', tint: '#fee2e2' },
  not_reporting: { colour: '#6b7280', tint: '#f3f4f6' },
};

/**
 * How each tone is drawn on the map and named in the legend.
 *
 * The truck's fill on every map, the rail on each card and the legend's key
 * all read this table, so the key cannot drift from the trucks. The motions
 * take `MOTION_COLOURS`; a lorry standing in the yard is parked, so red too.
 */
export const FLEET_TONE: Record<
  FleetTone,
  { label: string; legend: string; color: string; tint: string }
> = {
  moving: {
    label: 'Moving',
    legend: 'Moving',
    color: MOTION_COLOURS.moving.colour,
    tint: MOTION_COLOURS.moving.tint,
  },
  idling: {
    label: 'Idling',
    legend: 'Idling',
    color: MOTION_COLOURS.idling.colour,
    tint: MOTION_COLOURS.idling.tint,
  },
  parked: {
    label: 'Parked',
    legend: 'Parked',
    color: MOTION_COLOURS.parked.colour,
    tint: MOTION_COLOURS.parked.tint,
  },
  yard: {
    label: 'Parked',
    legend: 'Parked · no trip',
    color: MOTION_COLOURS.parked.colour,
    tint: MOTION_COLOURS.parked.tint,
  },
  // Grey: a lorry we have stopped hearing from is not a lorry at a stop.
  no_signal: {
    label: 'No signal',
    legend: 'No signal',
    color: MOTION_COLOURS.not_reporting.colour,
    tint: MOTION_COLOURS.not_reporting.tint,
  },
  /*
   * A trip state, not a motion: the card and its pill say "delivered" in
   * green, while the truck on the map takes its motion (see `mapTone`).
   */
  delivered: {
    label: 'Delivered',
    legend: 'Delivered · awaiting completion',
    color: palette.green,
    tint: palette.greenTint,
  },
};

/** Pill colours, by what the pill says. */
export const PILL_STYLE: Record<
  PillKind,
  { bg: string; fg: string; border?: string }
> = {
  moving: { bg: MOTION_COLOURS.moving.tint, fg: GREEN_TEXT },
  idling: { bg: MOTION_COLOURS.idling.tint, fg: MOTION_COLOURS.idling.colour },
  parked: { bg: MOTION_COLOURS.parked.tint, fg: MOTION_COLOURS.parked.colour },
  yard: { bg: MOTION_COLOURS.parked.tint, fg: MOTION_COLOURS.parked.colour },
  no_signal: {
    bg: MOTION_COLOURS.not_reporting.tint,
    fg: MOTION_COLOURS.not_reporting.colour,
  },
  delivered: { bg: palette.greenTint, fg: GREEN_TEXT },
  at_pickup: { bg: palette.navyTint, fg: palette.navy },
  // Outlined rather than filled: not a state of the lorry, a state of the day.
  off_trip: { bg: palette.white, fg: palette.slate500, border: palette.slate300 },
};

/**
 * The GPS unit's own words for each motion — the web panel's `MOTION_META`.
 * `short` is for pills and chips; `label` where there is room to say more.
 */
export const MOTION_TEXT: Record<Motion, { label: string; short: string }> = {
  moving: { label: 'Moving', short: 'Moving' },
  idling: { label: 'Idling · engine on', short: 'Idling' },
  parked: { label: 'Parked', short: 'Parked' },
  not_reporting: { label: 'GPS unit not reporting', short: 'No signal' },
};

/** A motion as a tone, for the units and replay views. */
export function motionTone(
  motion: Motion | string | null | undefined,
  stale = false,
): FleetTone {
  if (stale || motion === 'not_reporting') {
    return 'no_signal';
  }
  return motion === 'moving' || motion === 'idling' ? motion : 'parked';
}

/**
 * A GPS unit's tone on the units map. A unit is not a trip, so a parked one
 * is in the yard rather than at a stop on a run (the same red on the map).
 */
export function unitTone(
  motion: Motion | string | null | undefined,
  stale = false,
): FleetTone {
  const tone = motionTone(motion, stale);
  return tone === 'parked' ? 'yard' : tone;
}

/**
 * The tone a lorry's truck is drawn in on the map.
 *
 * The truck is coloured by what the lorry is doing, as the web panel draws
 * it; "delivered" is a state of the trip, kept for the card and its pill. A
 * delivered lorry takes its unit's motion, or — placed by the phone, with no
 * verdict — reads as standing at the drop, which is where it is.
 */
export function mapTone(
  tone: FleetTone,
  motion: Motion | string | null | undefined,
): FleetTone {
  if (tone !== 'delivered') {
    return tone;
  }
  return motion ? motionTone(motion) : 'parked';
}

/**
 * Which feed placed the lorry, in the office's words — the web panel's names
 * and colours, which are also the colours of the badge on each truck.
 */
export const SOURCE_META: Record<
  NonNullable<LiveTrip['source']>,
  {
    label: string;
    via: string;
    color: string;
    icon: 'signal' | 'smartphone' | 'clock';
  }
> = {
  tracker: {
    label: 'Lorry GPS',
    via: 'via lorry tracker',
    color: palette.green,
    icon: 'signal',
  },
  app: {
    label: 'Driver mobile',
    via: 'via driver phone',
    color: palette.gold,
    icon: 'smartphone',
  },
  // Neither feed is reporting now; the point is only history.
  'last-known': {
    label: 'Last known',
    via: 'last known',
    color: palette.slate400,
    icon: 'clock',
  },
};

/**
 * How long the phone feed may go quiet before the lorry reads "no signal".
 *
 * Ten minutes — the threshold the office already uses on the GPS alert. Only
 * applied where no GPS unit has given its own verdict: a tracker says
 * `not_reporting` itself.
 */
export const PHONE_SILENT_MS = 10 * 60 * 1000;

/**
 * Whether a fix is a real place worth drawing.
 *
 * Range-checked rather than merely non-null: a handset still looking for
 * satellites reports `0, 0`, which is in the Atlantic, and plotting it drags
 * the map's bounds across an ocean. Same rule as the web panel.
 */
export function isPlottable(
  location: { lat: number; lng: number } | null | undefined,
): location is { lat: number; lng: number } {
  if (!location) {
    return false;
  }
  const { lat, lng } = location;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return false;
  }
  if (lat === 0 && lng === 0) {
    return false;
  }
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** Whole seconds since the last fix; `null` when there has never been one. */
export function fixAgeSeconds(
  at: string | null | undefined,
  now: number = Date.now(),
): number | null {
  if (!at) {
    return null;
  }
  const time = new Date(at).getTime();
  if (!Number.isFinite(time)) {
    return null;
  }
  return Math.max(0, Math.round((now - time) / 1000));
}

/** `12s ago`, `4 min ago`, `3 h ago`, `2 d ago` — an age read at a glance. */
export function describeAge(seconds: number | null): string {
  if (seconds === null) {
    return 'No fix yet';
  }
  if (seconds < 60) {
    return `${seconds}s ago`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h ago`;
  }
  return `${Math.floor(hours / 24)} d ago`;
}

/** `47s`, `12 min`, `3 h 5 min`, `2 d 4 h` — the web panel's durations. */
export function describeDuration(seconds: number): string {
  if (seconds < 60) {
    return `${Math.max(0, Math.round(seconds))}s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h ${minutes % 60} min`;
  }
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** `85 m`, `1.2 km`. */
export function formatMetres(metres: number): string {
  return metres < 1000
    ? `${Math.round(metres)} m`
    : `${(metres / 1000).toFixed(1)} km`;
}

/** `2:05 pm` — a time of day, or `—` without one. */
export function clockTime(at: string | number | null | undefined): string {
  if (at === null || at === undefined || at === '') {
    return '—';
  }
  const date = new Date(at);
  return Number.isFinite(date.getTime())
    ? date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : '—';
}

/**
 * What the lorry is doing, from the best evidence the board carries.
 *
 * The GPS unit's `motion` wins wherever it is present — it is judged on the
 * server from ground actually covered, so it knows a lorry on an `IN_TRANSIT`
 * trip has been parked for an hour. Only a position relayed by the driver's
 * phone (or a last-known point) has no such verdict; for those the trip's
 * status and the age of the last ping are all there is to go on.
 */
export function toneOf(row: LiveTrip, now: number = Date.now()): FleetTone {
  if (row.status !== 'IDLE' && row.deliveredAt) {
    return 'delivered';
  }
  if (!isPlottable(row.location)) {
    return 'no_signal';
  }
  // Off a trip and not being driven: in the yard, whatever the unit says.
  if (row.status === 'IDLE' && row.motion !== 'moving') {
    return 'yard';
  }
  if (row.motion) {
    return motionTone(row.motion);
  }
  /*
   * A parked lorry off a trip with no unit reporting motion: standing still is
   * its normal state, and the board already drops a fix too old to trust.
   */
  if (row.status === 'IDLE') {
    return 'parked';
  }
  const age = fixAgeSeconds(row.lastPingAt, now);
  if (age === null || age * 1000 > PHONE_SILENT_MS) {
    return 'no_signal';
  }
  return row.status === 'IN_TRANSIT' ? 'moving' : 'parked';
}

/**
 * What a board row says about its lorry's truck on a map outside Live
 * Tracking (a trip's or a vehicle's detail map): the tone it is drawn in,
 * which way it faces and which feed placed it. All null without a row — the
 * map then draws a fix nobody has said anything about, in grey.
 */
export function truckOf(
  row: LiveTrip | null | undefined,
  now: number = Date.now(),
): {
  tone: FleetTone | null;
  heading: number | null;
  source: NonNullable<LiveTrip['source']> | null;
} {
  if (!row) {
    return { tone: null, heading: null, source: null };
  }
  return {
    tone: mapTone(toneOf(row, now), row.motion),
    heading: typeof row.heading === 'number' ? row.heading : null,
    source: row.source ?? null,
  };
}

/** The one filter a row belongs to. */
export function bucketOf(row: LiveTrip, tone: FleetTone): FleetBucket {
  if (row.status === 'IDLE') {
    return 'off_trip';
  }
  if (tone === 'delivered' || tone === 'moving' || tone === 'no_signal') {
    return tone;
  }
  return 'stopped';
}

/**
 * The status pill: what an operator should read first about this vehicle.
 *
 * Trip facts outrank motion where they explain it — a delivered lorry standing
 * at the drop is done, not stopped — and a scheduled trip that has not rolled
 * is waiting at the pickup rather than "parked". Speed is only quoted when the
 * lorry's own unit reported one; the phone feed carries none.
 */
export function pillOf(
  row: LiveTrip,
  tone: FleetTone,
): { label: string; kind: PillKind } {
  if (row.status === 'IDLE') {
    return { label: 'NOT ON A TRIP', kind: 'off_trip' };
  }
  if (tone === 'delivered') {
    return { label: 'DELIVERED · AWAITING COMPLETION', kind: 'delivered' };
  }
  if (tone === 'no_signal') {
    return { label: 'NO SIGNAL', kind: 'no_signal' };
  }
  if (tone === 'moving') {
    return { label: `MOVING${speedSuffix(row.speedKmph)}`, kind: 'moving' };
  }
  if (row.status === 'SCHEDULED') {
    return { label: 'AT PICKUP', kind: 'at_pickup' };
  }
  return tone === 'idling'
    ? { label: 'IDLING', kind: 'idling' }
    : { label: 'PARKED', kind: 'parked' };
}

/** ` · 42 km/h`, only for a real, non-zero reading. */
export function speedSuffix(speed: number | null | undefined): string {
  return typeof speed === 'number' && speed > 0
    ? ` · ${Math.round(speed)} km/h`
    : '';
}

/**
 * Search by plate, driver or trip number, ignoring spaces and a leading `#`.
 *
 * Plates are stored both spaced and unspaced (`AP 31 XX 1234`, `AP31XX1234`),
 * and an operator types whichever they see — so both sides are squashed.
 */
export function matchesQuery(row: LiveTrip, query: string): boolean {
  const wanted = query.replace(/[\s#]+/g, '').toLowerCase();
  if (!wanted) {
    return true;
  }
  const reference = row.status === 'IDLE' ? '' : (row.reference ?? '');
  return `${row.registration ?? ''}|${row.driver ?? ''}|${reference}`
    .replace(/\s+/g, '')
    .toLowerCase()
    .includes(wanted);
}

/** Counts per filter, one bucket per row — so they add up to the board. */
export function countBuckets(
  buckets: readonly FleetBucket[],
): Record<FleetBucket, number> {
  const tally: Record<FleetBucket, number> = {
    moving: 0,
    stopped: 0,
    no_signal: 0,
    off_trip: 0,
    delivered: 0,
  };
  for (const bucket of buckets) {
    tally[bucket] += 1;
  }
  return tally;
}
