/**
 * Search, as the server matches it — for highlighting the part of a row that
 * answered, and for deciding which rows get a one-tap "Track".
 *
 * The API compares a vehicle number or a reference ignoring spaces, hyphens
 * and case, so "6165" finds `AP 31 TE 6165` and "smt 181" finds `#SMT181`.
 * A highlighter that compared the raw strings would light up nothing on half
 * of those rows — the match is there, it is just spelled with gaps. So both
 * sides are packed the same way, the hit is found in the packed text, and its
 * span is mapped back onto the text as printed.
 *
 * The web panel's `lib/search-match.ts` is the same code; keep them in step.
 */

/** What the comparison skips: whitespace, hyphens, and the "#" a reference is written with. */
const SKIPPED = /[\s\-#]/;

/** One character as it is compared — lower case, unless that would change its length. */
const fold = (ch: string): string => {
  const lower = ch.toLowerCase();
  return lower.length === ch.length ? lower : ch;
};

/** The text as the server compares it: "AP 31 TE-6165" → "ap31te6165". */
export function squashSearch(text: unknown): string {
  const source = text == null ? '' : String(text);
  let packed = '';
  for (let i = 0; i < source.length; i++) {
    if (!SKIPPED.test(source[i])) {
      packed += fold(source[i]);
    }
  }
  return packed;
}

/**
 * Where `query` lands in `text`, as a `[start, end)` span of the text as
 * printed — the gaps inside the hit included, so "6165" against
 * `AP 31 TE 6165` marks the last four characters and "31te" marks `31 TE`.
 * Null when it is not there, or when the query is nothing but gaps.
 */
export function matchSpan(text: unknown, query: unknown): [number, number] | null {
  const needle = squashSearch(query);
  if (!needle) {
    return null;
  }
  const source = text == null ? '' : String(text);
  let packed = '';
  /** For each character of `packed`, where it sits in `source`. */
  const at: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (SKIPPED.test(ch)) {
      continue;
    }
    packed += fold(ch);
    at.push(i);
  }
  const found = packed.indexOf(needle);
  if (found < 0) {
    return null;
  }
  return [at[found], at[found + needle.length - 1] + 1];
}

/** Whether `query` is in `text` the way the server would find it. */
export const matchesSearch = (text: unknown, query: unknown): boolean =>
  matchSpan(text, query) !== null;

export type HighlightPart = { text: string; hit: boolean };

/**
 * The text cut into the stretches to draw plain and the one to draw marked.
 * A text the query is not in comes back as one plain part, so a caller can
 * always render the parts in order.
 */
export function highlightParts(text: unknown, query: unknown): HighlightPart[] {
  const source = text == null ? '' : String(text);
  if (!source) {
    return [];
  }
  const span = matchSpan(source, query);
  if (!span) {
    return [{ text: source, hit: false }];
  }
  const [start, end] = span;
  return [
    { text: source.slice(0, start), hit: false },
    { text: source.slice(start, end), hit: true },
    { text: source.slice(end), hit: false },
  ].filter(part => part.text.length > 0);
}

// ------------------------------------------------------------------- track

/**
 * The trip states the live map draws: a lorry heading out to its pickup
 * (SCHEDULED, once started it reads IN_TRANSIT) and one on the road — the
 * same two the server's live board reads. A trip handed over but not yet
 * approved is still IN_TRANSIT, and its lorry is still held, so it stays
 * trackable until the office closes it.
 */
export const LIVE_TRIP_STATUSES: readonly string[] = ['SCHEDULED', 'IN_TRANSIT'];

export const isLiveTripStatus = (status: unknown): boolean =>
  LIVE_TRIP_STATUSES.includes(String(status ?? '').toUpperCase());

const idOf = (value: unknown): string | null => {
  const id = value == null ? '' : String(value).trim();
  return id ? id : null;
};

type TripLike = { id?: unknown; status?: unknown } | null | undefined;

/** The trip a trip row's Track opens — only while it is on the live map. */
export function tripTrackId(trip: TripLike): string | null {
  return trip && isLiveTripStatus(trip.status) ? idOf(trip.id) : null;
}

/** A booking's Track — its trip's, while that trip is live. */
export function bookingTrackId(
  booking: { trip?: TripLike } | null | undefined,
): string | null {
  return tripTrackId(booking?.trip);
}

/**
 * A vehicle's Track — the `liveTrip` the server attaches to a lorry that is
 * on one. The server only sends a live trip there, so a missing status is
 * taken at its word; a status that says otherwise is not.
 */
export function vehicleTrackId(
  vehicle: { liveTrip?: TripLike } | null | undefined,
): string | null {
  const trip = vehicle?.liveTrip;
  if (!trip) {
    return null;
  }
  if (trip.status != null && !isLiveTripStatus(trip.status)) {
    return null;
  }
  return idOf(trip.id);
}

/** A global-search result's Track — its `live` trip, on the same terms. */
export function hitTrackId(
  hit: { live?: { tripId?: unknown; status?: unknown } | null } | null | undefined,
): string | null {
  const live = hit?.live;
  if (!live) {
    return null;
  }
  if (live.status != null && !isLiveTripStatus(live.status)) {
    return null;
  }
  return idOf(live.tripId);
}

// ------------------------------------------------------------------- empty

/** What an empty search says — "No trip matches “6165”". */
export const noMatchTitle = (what: string, term: string): string =>
  `No ${what} matches “${term.trim()}”`;

/** The hint under it: what the box can actually be searched by. */
export const SEARCH_HINT =
  'Try the last 4 digits of the vehicle number, a reference like SMT181, a driver or customer name, or a mobile number.';
