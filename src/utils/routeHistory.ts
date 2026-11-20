/**
 * Route History — the pure part.
 *
 * A trip's (or a GPS unit's day's) movement log laid out the way a fleet
 * tracker's dashboard does it: the totals on top ("41.55 km · Running 1 hr
 * 45 min", "10 stops · 14 hrs 21 min"), then every stretch of driving and
 * every numbered stop, newest first — green for running, red for stopped —
 * and the road-snapped path for the map. The web panel's `RouteHistoryPanel`.
 *
 * Two endpoints answer with the same shape:
 *   - `GET trips/:id/route-history`
 *   - `GET vehicles/trackers/:registration/route-history?day=YYYY-MM-DD`
 *
 * What lives here, so it can be tested without a screen: reading the payload
 * (`readRouteHistory` — with the path's `est` points and `breaks` kept lined
 * up), the words and times the panel prints (India time, whatever the
 * phone's zone), the order of the stops tab, and where the map centres a
 * picked stop so its card does not cover it.
 *
 * Pure: no React, no network, no clock (callers pass `now`).
 */
import { readMapSignals, type MapSignals } from './gpsSignals';
import type { PathPoint } from './mapGraphics';
import type { LatLng } from './polyline';

/* ================================================================ shapes */

export type RouteHistoryDrive = {
  kind: 'drive';
  startedAt: string;
  endedAt: string;
  minutes: number;
  km: number;
  /** The stretch the lorry is on right now ("Running since …"). */
  ongoing: boolean;
};

export type RouteHistoryStop = {
  kind: 'stop';
  /** 1 for the first stop — the number on its map pin. */
  number: number;
  startedAt: string;
  endedAt: string;
  minutes: number;
  lat: number;
  lng: number;
  place: string | null;
  /** The lorry is standing here now ("Stopped since …"). */
  ongoing: boolean;
};

export type RouteHistorySegment = RouteHistoryDrive | RouteHistoryStop;

export type RouteHistorySummary = {
  km: number;
  runningMinutes: number;
  stops: number;
  stoppedMinutes: number;
};

export type RouteHistory = {
  /** A trip's history carries its trip; a GPS unit's carries its day. */
  tripId: string | null;
  reference: string | null;
  day: string | null;
  registration: string | null;
  /** Still running — re-read once a minute. */
  live: boolean;
  from: string | null;
  to: string | null;
  summary: RouteHistorySummary;
  /** Newest first, as the timeline lists them. */
  segments: RouteHistorySegment[];
  /** Oldest first, numbered 1…N — the pins on the map. */
  stops: RouteHistoryStop[];
  /** On the road; `est` marks road guessed across a GPS silence (dashed). */
  path: PathPoint[];
  /** Where `path` has a hole no road was found for — between `i - 1` and `i` (dotted). */
  breaks: number[];
  /**
   * Every GPS fix behind the line and each silence over five minutes — the
   * map's "GPS points" layer. Null from a server that sends none.
   */
  signals: MapSignals | null;
};

/** How often a live history is re-read — it changes at the pace of a stop. */
export const ROUTE_HISTORY_REFRESH_MS = 60_000;

/* ================================================================ reading */

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toNumber = (value: unknown): number | null => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

const toText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const toInstant = (value: unknown): string | null => {
  const text = toText(value);
  return text && Number.isFinite(Date.parse(text)) ? text : null;
};

const toCoordinate = (lat: unknown, lng: unknown): { lat: number; lng: number } | null => {
  const a = toNumber(lat);
  const b = toNumber(lng);
  if (a === null || b === null || Math.abs(a) > 90 || Math.abs(b) > 180) {
    return null;
  }
  // 0,0 is the Gulf of Guinea — a reading with no fix, not a lorry.
  return a === 0 && b === 0 ? null : { lat: a, lng: b };
};

/** The minutes a segment lasted: as sent, else from its two ends. */
const minutesOf = (raw: Raw, startedAt: string, endedAt: string): number => {
  const sent = toNumber(raw.minutes);
  if (sent !== null) {
    return Math.max(0, sent);
  }
  return Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000));
};

function readStop(raw: unknown, fallbackNumber: number): RouteHistoryStop | null {
  if (!isObject(raw)) {
    return null;
  }
  const at = toCoordinate(raw.lat, raw.lng);
  const startedAt = toInstant(raw.startedAt);
  if (!at || !startedAt) {
    return null;
  }
  const endedAt = toInstant(raw.endedAt) ?? startedAt;
  const number = toNumber(raw.number);
  return {
    kind: 'stop',
    number: number !== null && Number.isInteger(number) && number > 0 ? number : fallbackNumber,
    startedAt,
    endedAt,
    minutes: minutesOf(raw, startedAt, endedAt),
    lat: at.lat,
    lng: at.lng,
    place: toText(raw.place),
    ongoing: raw.ongoing === true,
  };
}

function readDrive(raw: unknown): RouteHistoryDrive | null {
  if (!isObject(raw)) {
    return null;
  }
  const startedAt = toInstant(raw.startedAt);
  if (!startedAt) {
    return null;
  }
  const endedAt = toInstant(raw.endedAt) ?? startedAt;
  return {
    kind: 'drive',
    startedAt,
    endedAt,
    minutes: minutesOf(raw, startedAt, endedAt),
    km: Math.max(0, toNumber(raw.km) ?? 0),
    ongoing: raw.ongoing === true,
  };
}

const byStart = (a: { startedAt: string }, b: { startedAt: string }) =>
  Date.parse(a.startedAt) - Date.parse(b.startedAt);

/**
 * The map's path and its holes, read together.
 *
 * A point without a usable coordinate is dropped — and every `breaks` index
 * moved with it, so a hole still begins at the point after the silence it
 * marks (a dropped point's break lands on the next point kept). Indexes that
 * fall off either end, or are not whole numbers, are discarded.
 */
export function readPath(
  rawPath: unknown,
  rawBreaks?: unknown,
): { path: PathPoint[]; breaks: number[] } {
  const points = Array.isArray(rawPath) ? rawPath : [];
  const path: PathPoint[] = [];
  /** For each raw index, the index its point has (or the next kept point has) in `path`. */
  const moved: number[] = [];
  points.forEach((raw, index) => {
    moved[index] = path.length;
    if (!isObject(raw)) {
      return;
    }
    const at = toCoordinate(raw.lat, raw.lng);
    if (!at) {
      return;
    }
    path.push(
      raw.est === true
        ? { latitude: at.lat, longitude: at.lng, est: true }
        : { latitude: at.lat, longitude: at.lng },
    );
  });
  const breaks = new Set<number>();
  for (const raw of Array.isArray(rawBreaks) ? rawBreaks : []) {
    const index = toNumber(raw);
    if (index === null || !Number.isInteger(index) || index <= 0 || index >= points.length) {
      continue;
    }
    const at = moved[index];
    if (at > 0 && at < path.length) {
      breaks.add(at);
    }
  }
  return { path, breaks: [...breaks].sort((a, b) => a - b) };
}

/**
 * `GET …/route-history`, read defensively — or null when the answer is not a
 * route history at all (the screen says it could not read it rather than
 * drawing nothing).
 *
 * Segments come back newest first and stops oldest first whatever order the
 * server sent; a stop without a number is numbered by its place in time. An
 * answer with no `stops` list takes them from the segments, and one with no
 * `summary` adds it up from them, so the cards and the pins always agree.
 */
export function readRouteHistory(raw: unknown): RouteHistory | null {
  if (!isObject(raw) || (!Array.isArray(raw.segments) && !isObject(raw.summary))) {
    return null;
  }
  const rawSegments = Array.isArray(raw.segments) ? raw.segments : [];
  const segments: RouteHistorySegment[] = [];
  rawSegments.forEach(item => {
    if (!isObject(item)) {
      return;
    }
    const segment = item.kind === 'stop' ? readStop(item, 0) : item.kind === 'drive' ? readDrive(item) : null;
    if (segment) {
      segments.push(segment);
    }
  });
  segments.sort((a, b) => byStart(b, a));

  const listed = Array.isArray(raw.stops)
    ? raw.stops
    : segments.filter((s): s is RouteHistoryStop => s.kind === 'stop').reverse();
  const stops = listed
    .map((item, index) => readStop(item, index + 1))
    .filter((stop): stop is RouteHistoryStop => stop !== null)
    .sort(byStart);
  // A timeline stop sent without a number takes its pin's.
  for (const segment of segments) {
    if (segment.kind === 'stop' && segment.number === 0) {
      segment.number =
        stops.find(s => s.startedAt === segment.startedAt)?.number ?? 0;
    }
  }

  const { path, breaks } = readPath(raw.path, raw.breaks);

  const sent = isObject(raw.summary) ? raw.summary : null;
  const drives = segments.filter((s): s is RouteHistoryDrive => s.kind === 'drive');
  const summary: RouteHistorySummary = {
    km: Math.max(0, toNumber(sent?.km) ?? drives.reduce((sum, d) => sum + d.km, 0)),
    runningMinutes: Math.max(
      0,
      toNumber(sent?.runningMinutes) ?? drives.reduce((sum, d) => sum + d.minutes, 0),
    ),
    stops: Math.max(0, toNumber(sent?.stops) ?? stops.length),
    stoppedMinutes: Math.max(
      0,
      toNumber(sent?.stoppedMinutes) ?? stops.reduce((sum, s) => sum + s.minutes, 0),
    ),
  };

  return {
    tripId: toText(raw.tripId),
    reference: toText(raw.reference),
    day: toText(raw.day),
    registration: toText(raw.registration),
    live: raw.live === true,
    from: toInstant(raw.from),
    to: toInstant(raw.to),
    summary,
    segments,
    stops,
    path,
    breaks,
    signals: readMapSignals(raw.signals),
  };
}

/**
 * Whether a failed read means "this server has no route history yet" — an
 * older server, which answers a path it has no handler for with Nest's own
 * `404 Cannot GET …` — rather than a real failure. A 404 that names what is
 * missing ("Trip not found") is a real answer and stays an error.
 */
export function isRouteHistoryMissing(error: unknown): boolean {
  if (!isObject(error) && !(error instanceof Error)) {
    return false;
  }
  if ((error as { status?: unknown }).status !== 404) {
    return false;
  }
  const message = error instanceof Error ? error.message.trim() : '';
  return !message || /^cannot (get|head)\b/i.test(message) || /^not found$/i.test(message);
}

/* ================================================================ words */

const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/*
 * India's clock worked out by hand rather than through `Intl` time zones,
 * which Hermes does not reliably carry — the office reads IST whatever the
 * phone is set to.
 */
const ist = (iso: string) => new Date(Date.parse(iso) + IST_OFFSET_MS);

/** `9 min` · `1 hr 06 min` · `13 hrs 57 min` — the web panel's spans. */
export function spanLabel(minutes: number): string {
  const m = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (m < 60) {
    return `${m} min`;
  }
  const h = Math.floor(m / 60);
  return `${h} ${h === 1 ? 'hr' : 'hrs'} ${String(m % 60).padStart(2, '0')} min`;
}

/** `41.55` · `1,234.50` · `1,23,456.78` — kilometres, Indian grouping, two places. */
export function kmText(km: number): string {
  const value = Math.max(0, Number.isFinite(km) ? km : 0);
  const [whole, fraction] = value.toFixed(2).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${grouped}.${fraction}`;
}

/** `8:06 pm`, India time. */
export function istClock(iso: string): string {
  const d = ist(iso);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  const h = d.getUTCHours();
  return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** `4 Oct 8:06 pm`, India time. */
export function istStamp(iso: string): string {
  const d = ist(iso);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${istClock(iso)}`;
}

/** The India-time calendar day of an instant, `YYYY-MM-DD`. */
export function istDayOf(iso: string): string {
  const d = ist(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/** `4 Oct 10:23 am – 11:40 am`, or both dates when it ran past midnight. */
export function rangeText(startedAt: string, endedAt: string): string {
  return istDayOf(startedAt) === istDayOf(endedAt)
    ? `${istStamp(startedAt)} – ${istClock(endedAt)}`
    : `${istStamp(startedAt)} – ${istStamp(endedAt)}`;
}

/** Where a stop was: its place, else its coordinates. */
export function placeOf(stop: Pick<RouteHistoryStop, 'place' | 'lat' | 'lng'>): string {
  return stop.place ?? `${stop.lat.toFixed(5)}, ${stop.lng.toFixed(5)}`;
}

/** One timeline row, in words. */
export type TimelineText = {
  /** `Running since` · `Ran for` · `Stopped since · Stop 4` · `Stop 4`. */
  title: string;
  duration: string;
  /** `Covered 12.40 KMS`, or the stop's place. */
  detail: string;
  /** `Since 4 Oct 8:06 pm`, or the range. */
  when: string;
};

export function timelineText(segment: RouteHistorySegment): TimelineText {
  const when = segment.ongoing
    ? `Since ${istStamp(segment.startedAt)}`
    : rangeText(segment.startedAt, segment.endedAt);
  if (segment.kind === 'stop') {
    return {
      title: segment.ongoing ? `Stopped since · Stop ${segment.number}` : `Stop ${segment.number}`,
      duration: spanLabel(segment.minutes),
      detail: placeOf(segment),
      when,
    };
  }
  return {
    title: segment.ongoing ? 'Running since' : 'Ran for',
    duration: spanLabel(segment.minutes),
    detail: `Covered ${kmText(segment.km)} KMS`,
    when,
  };
}

/** A stop's times on the Stops tab: the range, or `Since … · still here`. */
export function stopWhen(stop: RouteHistoryStop): string {
  return stop.ongoing
    ? `Since ${istStamp(stop.startedAt)} · still here`
    : rangeText(stop.startedAt, stop.endedAt);
}

/**
 * How a stop's length reads at a glance: long from an hour (or while it is
 * still going on), medium from a quarter of one, short below — the long ones
 * are the ones a customer asks about.
 */
export type LengthTone = 'long' | 'medium' | 'short';

export function lengthTone(minutes: number, ongoing = false): LengthTone {
  if (ongoing || minutes >= 60) {
    return 'long';
  }
  return minutes >= 15 ? 'medium' : 'short';
}

/** The stops tab: newest first, or longest first (ties: the later stop first). */
export function orderStops(
  stops: readonly RouteHistoryStop[],
  longestFirst: boolean,
): RouteHistoryStop[] {
  const newest = [...stops].reverse();
  return longestFirst ? newest.sort((a, b) => b.minutes - a.minutes) : newest;
}

/** The longest stop — the first of equals — or null with none. */
export function longestStop(stops: readonly RouteHistoryStop[]): RouteHistoryStop | null {
  return stops.reduce<RouteHistoryStop | null>(
    (best, stop) => (best === null || stop.minutes > best.minutes ? stop : best),
    null,
  );
}

/** The picked stop's place in the run, with the ones either side for ‹ Prev / Next ›. */
export function stopNeighbours(
  stops: readonly RouteHistoryStop[],
  number: number | null,
): { index: number; stop: RouteHistoryStop | null; prev: RouteHistoryStop | null; next: RouteHistoryStop | null } {
  const index = number === null ? -1 : stops.findIndex(s => s.number === number);
  return {
    index,
    stop: index >= 0 ? stops[index] : null,
    prev: index > 0 ? stops[index - 1] : null,
    next: index >= 0 && index < stops.length - 1 ? stops[index + 1] : null,
  };
}

/** What to say when there is nothing to list. */
export function emptyHistoryText(kind: 'trip' | 'unit' | 'driver'): string {
  return kind === 'trip'
    ? 'No movement recorded for this trip yet — the history fills in once the lorry starts reporting after the trip begins.'
    : kind === 'driver'
      ? 'No movement recorded for this driver on this day.'
      : 'No readings stored for this unit on this day.';
}

/** A stop in Google Maps — the same link the web card opens. */
export function mapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

/* ================================================================ the map */

/** How far a picked stop's region spans, in degrees — about street level. */
export const STOP_ZOOM_DELTA = 0.02;

/**
 * Where to centre the map so `position` sits in the middle of the part of
 * the map *below* a card `room` points tall laid over its top edge.
 *
 * The camera is asked for a `delta`-degree square, which the map widens to
 * its own shape: the latitude a point of screen covers is then the larger of
 * the two fits (a portrait map is fitted across its width, where a degree of
 * longitude is `cos(lat)` of a degree of latitude). The centre moves north by
 * half the card, so the stop lands half a card below the middle.
 */
export function centreBelowCard(
  position: LatLng,
  size: { width: number; height: number },
  delta: number,
  room: number,
): LatLng {
  if (!size.width || !size.height || room <= 0 || delta <= 0) {
    return position;
  }
  const cos = Math.cos((position.latitude * Math.PI) / 180);
  const latPerPoint = Math.max((delta * cos) / size.width, delta / size.height);
  return {
    latitude: position.latitude + (room / 2) * latPerPoint,
    longitude: position.longitude,
  };
}

/* ================================================================ halts */

/** A halt as the trip's tracking read sends it (`fleet.service`'s `Halt`). */
export type TripHaltLike = {
  lat: number;
  lng: number;
  startedAt: string;
  endedAt: string | null;
  ongoing: boolean;
  minutes: number;
  source?: 'auto' | 'manual';
  reason?: string | null;
  place?: string | null;
  note?: string | null;
};

/**
 * The driver's own reason for a stop — "Lunch", "Tyre puncture" — when they
 * logged a halt that overlaps it, so the history keeps what the driver said.
 * The web panel's `noteForStop`. An open halt runs to `now`.
 */
export function haltNoteFor(
  stop: Pick<RouteHistoryStop, 'startedAt' | 'endedAt'>,
  halts: readonly TripHaltLike[],
  now: number,
): string | null {
  const from = Date.parse(stop.startedAt);
  const to = Date.parse(stop.endedAt);
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    return null;
  }
  const halt = halts.find(h => {
    const reason = h.reason?.trim();
    if (!reason) {
      return false;
    }
    const start = Date.parse(h.startedAt);
    const end = h.endedAt ? Date.parse(h.endedAt) : now;
    return start <= to && end >= from;
  });
  return halt?.reason?.trim() ?? null;
}

/**
 * One numbered stop on a live map — a route-history stop or a logged halt —
 * with what its card needs: a stable `key` to pick it by, and the driver's
 * note when there is one.
 */
export type MapStop = RouteHistoryStop & {
  key: string;
  note: string | null;
  source?: 'auto' | 'manual';
};

const byStartTime = (a: { startedAt: string }, b: { startedAt: string }) =>
  Date.parse(a.startedAt) - Date.parse(b.startedAt);

/**
 * A trip's halts as numbered stops, oldest first — "halt 2" is one thing on
 * the map, in the strip and on its card. An open halt's end is its start (its
 * card says "Still here").
 */
export function haltStops(halts: readonly TripHaltLike[]): MapStop[] {
  return [...halts].sort(byStartTime).map((halt, index) => ({
    kind: 'stop',
    key: `halt:${halt.startedAt}:${halt.lat},${halt.lng}`,
    number: index + 1,
    startedAt: halt.startedAt,
    endedAt: halt.endedAt ?? halt.startedAt,
    minutes: Math.max(0, halt.minutes),
    lat: halt.lat,
    lng: halt.lng,
    place: halt.place?.trim() || null,
    ongoing: halt.ongoing,
    note: halt.reason?.trim() || halt.note?.trim() || null,
    source: halt.source,
  }));
}

/** A route history's stops, as the map pins them, each with the driver's note. */
export function historyStops(
  stops: readonly RouteHistoryStop[],
  halts: readonly TripHaltLike[],
  now: number,
): MapStop[] {
  return stops.map(stop => ({
    ...stop,
    key: `stop:${stop.number}:${stop.startedAt}`,
    note: haltNoteFor(stop, halts, now),
  }));
}

/** `46 min` · `1 h 52 min` · `2 h` — a halt's length, the web strip's way. */
export function haltSpan(minutes: number): string {
  const m = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (m < 60) {
    return `${m} min`;
  }
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/**
 * When a halt was, for the strip: `10:12 am – 11:40 am`, `10:12 am · still
 * here`, with the date in front when it was not today (India time).
 */
export function haltWhen(
  halt: Pick<MapStop, 'startedAt' | 'endedAt' | 'ongoing'>,
  now: number,
): string {
  const today = istDayOf(new Date(now).toISOString());
  const start =
    istDayOf(halt.startedAt) === today ? istClock(halt.startedAt) : istStamp(halt.startedAt);
  if (halt.ongoing) {
    return `${start} · still here`;
  }
  const end =
    istDayOf(halt.endedAt) === istDayOf(halt.startedAt)
      ? istClock(halt.endedAt)
      : istStamp(halt.endedAt);
  return `${start} – ${end}`;
}
