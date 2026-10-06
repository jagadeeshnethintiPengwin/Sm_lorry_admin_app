import type { PlaceDetail } from '@services/places.service';
import { BOOKING_TEXT_MAX, type BookingEditBody } from '@utils/bookingEdit';

/**
 * EDIT LOCATIONS — the office moving a running trip's pickup or drop, the web
 * panel's `EditTripLocations` rules.
 *
 * A wrong drop noticed mid-run, a customer redirecting the load, a pickup that
 * moved down the road: the change goes through the booking edit
 * (`PATCH /bookings/:reference`), which re-plans the road and the distance,
 * puts the change on the trip's timeline and tells the customer and the
 * driver — the driver's navigation follows.
 *
 * Once the load is aboard the pickup is history: it is shown, locked, and only
 * the drop can move. Each changed end must be picked from the suggestions, so
 * the new spot is pinned exactly rather than guessed from its words.
 */

export type TripEndKey = 'pickup' | 'drop';

/** One end of the trip as the sheet holds it. */
export type TripEnd = {
  place: string;
  address: string;
  lat: number | null;
  lng: number | null;
};

const rec = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string =>
  typeof value === 'string' ? value : value == null ? '' : String(value);

/** A stored coordinate — the column is decimal, so it may come as text. */
const coord = (value: unknown): number | null => {
  if (value == null || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Whether the trip's ends can still be moved — the same as reassigning: only
 * while it is scheduled or in transit and the load has not been handed over.
 */
export const canEditTripLocations = (
  trip: { status?: unknown; deliveredAt?: unknown } | null | undefined,
): boolean =>
  (trip?.status === 'SCHEDULED' || trip?.status === 'IN_TRANSIT') && !trip?.deliveredAt;

/** The load is aboard once the trip's timeline has `PICKUP_COMPLETED` on it. */
export const loadAboard = (events: unknown): boolean =>
  Array.isArray(events) &&
  events.some(event => text(rec(event).stage).toUpperCase() === 'PICKUP_COMPLETED');

/** One end of the booking, as the sheet opens on it. */
export function tripEndOf(booking: unknown, end: TripEndKey): TripEnd {
  const b = rec(booking);
  const lat = coord(b[`${end}Lat`]);
  const lng = coord(b[`${end}Lng`]);
  return {
    place: text(b[`${end}Place`]),
    address: text(b[`${end}Address`]),
    // A half pin is no pin.
    lat: lat != null && lng != null ? lat : null,
    lng: lat != null && lng != null ? lng : null,
  };
}

export const pinned = (end: TripEnd): end is TripEnd & { lat: number; lng: number } =>
  end.lat != null && end.lng != null;

export const sameEnd = (a: TripEnd, b: TripEnd): boolean =>
  a.place.trim() === b.place.trim() &&
  a.address.trim() === b.address.trim() &&
  a.lat === b.lat &&
  a.lng === b.lng;

/**
 * Typing the place again lets go of the pin it came with; putting the text
 * back exactly brings the original back, so a slip of the keyboard is not a
 * new route.
 */
export function retypeEnd(initial: TripEnd, value: string): TripEnd {
  return value.trim() === initial.place.trim()
    ? initial
    : { place: value, address: '', lat: null, lng: null };
}

/**
 * A suggestion picked: its town ("Kompally" for "Kompally Bus Stop"), its
 * full address and exact spot — the web panel's pick. The name the field
 * showed stands only when the answer names no town. The columns hold 190
 * characters — a long Google address is cut, not refused.
 */
export function pickEnd(current: TripEnd, detail: PlaceDetail): TripEnd {
  return {
    place: text(detail.place).trim().slice(0, BOOKING_TEXT_MAX) || current.place,
    address: text(detail.address).slice(0, BOOKING_TEXT_MAX),
    lat: Number.isFinite(detail.latitude) ? detail.latitude : null,
    lng: Number.isFinite(detail.longitude) ? detail.longitude : null,
  };
}

export const PIN_PROBLEM = 'Choose the place from the suggestions, so the exact spot is pinned.';

/** What is wrong with an end that moved, if anything. */
export function endProblem(end: TripEnd, moved: boolean): string | null {
  if (!moved) {
    return null;
  }
  if (!end.place.trim()) {
    return 'Enter the place.';
  }
  if (!pinned(end)) {
    return PIN_PROBLEM;
  }
  return null;
}

export type TripLocationsPlan = {
  pickupMoved: boolean;
  dropMoved: boolean;
  pickupProblem: string | null;
  dropProblem: string | null;
  /** Something moved and every moved end is pinned. */
  ready: boolean;
  /** Only the moved end's four fields — the address falls back to the place. */
  body: BookingEditBody;
};

export function planTripLocations({
  initial,
  pickup,
  drop,
  pickupLocked,
}: {
  initial: { pickup: TripEnd; drop: TripEnd };
  pickup: TripEnd;
  drop: TripEnd;
  /** The load is aboard — the pickup can no longer move. */
  pickupLocked: boolean;
}): TripLocationsPlan {
  const pickupMoved = !pickupLocked && !sameEnd(pickup, initial.pickup);
  const dropMoved = !sameEnd(drop, initial.drop);
  const pickupProblem = endProblem(pickup, pickupMoved);
  const dropProblem = endProblem(drop, dropMoved);
  const body: BookingEditBody = {};
  if (pickupMoved && pinned(pickup)) {
    body.pickupPlace = pickup.place.trim();
    body.pickupAddress = pickup.address.trim() || pickup.place.trim();
    body.pickupLat = pickup.lat;
    body.pickupLng = pickup.lng;
  }
  if (dropMoved && pinned(drop)) {
    body.dropPlace = drop.place.trim();
    body.dropAddress = drop.address.trim() || drop.place.trim();
    body.dropLat = drop.lat;
    body.dropLng = drop.lng;
  }
  return {
    pickupMoved,
    dropMoved,
    pickupProblem,
    dropProblem,
    ready: (pickupMoved || dropMoved) && !pickupProblem && !dropProblem,
    body,
  };
}

/**
 * `the customer and Ramesh Kumar` — who hears about the change; with no
 * driver named, only `the customer`, as the web panel words it.
 */
const toldOf = (driverName: string | null | undefined): string => {
  const driver = driverName?.trim();
  return driver ? `the customer and ${driver}` : 'the customer';
};

/** The note beside Save — what saving does. */
export const locationsNoteOf = (driverName: string | null | undefined): string =>
  `Saving re-plans the trip’s road and distance, records the change on its timeline, and tells ${toldOf(driverName)} — the driver’s navigation takes the new spot. Off-route alerts start over against the new road.`;

/** The confirmation once the server took it. */
export function locationsSavedMessage({
  tripReference,
  pickupMoved,
  dropMoved,
  driverName,
}: {
  tripReference: string;
  pickupMoved: boolean;
  dropMoved: boolean;
  driverName: string | null | undefined;
}): string {
  const moved = [pickupMoved ? 'pickup' : null, dropMoved ? 'drop' : null]
    .filter(Boolean)
    .join(' and ');
  return `Trip #${tripReference}: ${moved} changed. The road and distance are re-planned, and ${toldOf(driverName)} have been told.`;
}

/* ------------------------------------------------- the customer's places */

/**
 * A place the customer has booked from or to before, pinned —
 * `GET /customers/:id/places`, most-used and most-recent first.
 */
export type RecentPlace = {
  place: string;
  address: string;
  lat: number;
  lng: number;
  uses: number;
  lastUsedAt: string;
  /** Which end of past bookings it was — pickup, drop or both. */
  kinds: TripEndKey[];
};

/** At most this many chips under a field. */
export const RECENT_CHIPS_MAX = 6;

/** The answer's places, the unusable ones (no name, no pin) left out. */
export function readRecentPlaces(raw: unknown): RecentPlace[] {
  const list = rec(raw).places;
  if (!Array.isArray(list)) {
    return [];
  }
  const out: RecentPlace[] = [];
  list.forEach(item => {
    const r = rec(item);
    const place = text(r.place).trim();
    const lat = coord(r.lat);
    const lng = coord(r.lng);
    if (!place || lat == null || lng == null) {
      return;
    }
    const uses = Number(r.uses);
    out.push({
      place,
      address: text(r.address).trim(),
      lat,
      lng,
      uses: Number.isFinite(uses) && uses > 0 ? Math.round(uses) : 1,
      lastUsedAt: text(r.lastUsedAt),
      kinds: (Array.isArray(r.kinds) ? r.kinds : [])
        .map(kind => text(kind).toLowerCase())
        .filter((kind): kind is TripEndKey => kind === 'pickup' || kind === 'drop'),
    });
  });
  return out;
}

/**
 * A spot to four decimals — about eleven metres, the server's own test for
 * "the same place". Null without a pin.
 */
export const spotKeyOf = (lat: number | null, lng: number | null): string | null =>
  lat == null || lng == null ? null : `${lat.toFixed(4)},${lng.toFixed(4)}`;

/**
 * The chips under one end's field: the places used as that end first (the
 * server's order kept within each group), six at most — leaving out the spot
 * this end is at and the spot the other end is at (a trip cannot start where
 * it finishes).
 */
export function recentChipsFor(
  places: readonly RecentPlace[],
  end: TripEndKey,
  current: TripEnd,
  other: TripEnd,
): RecentPlace[] {
  const skip = new Set([spotKeyOf(current.lat, current.lng), spotKeyOf(other.lat, other.lng)]);
  const offered = places.filter(place => !skip.has(spotKeyOf(place.lat, place.lng)));
  return [
    ...offered.filter(place => place.kinds.includes(end)),
    ...offered.filter(place => !place.kinds.includes(end)),
  ].slice(0, RECENT_CHIPS_MAX);
}

/**
 * A chip tapped: the place, its address and its exact spot — as good as
 * picked. The end's own original spot again is the original, not a move.
 */
export function endOfRecent(place: RecentPlace, original: TripEnd): TripEnd {
  if (spotKeyOf(place.lat, place.lng) === spotKeyOf(original.lat, original.lng)) {
    return original;
  }
  return {
    place: place.place.slice(0, BOOKING_TEXT_MAX),
    address: place.address.slice(0, BOOKING_TEXT_MAX),
    lat: place.lat,
    lng: place.lng,
  };
}

/** `used 4×` */
export const usesLabel = (uses: number): string => `used ${uses}×`;

/** The booking's customer — the column, else the joined row. */
export function customerIdOf(booking: unknown): string | null {
  const b = rec(booking);
  const id = text(b.customerId).trim() || text(rec(b.customer).id).trim();
  return id || null;
}
