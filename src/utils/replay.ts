/**
 * Full-trip replay — the pure part.
 *
 * `GET /trips/:id/replay` answers the path a trip drove from the start to the
 * hand-over, cleaned on the server (jumps dropped, standstill jitter collapsed
 * onto the spot), every stoppage, the halts, both ends and the planned road.
 * Everything the replay screen decides from it lives here, so it can be tested
 * without a map or a clock:
 *
 *   - reading the answer defensively (`readReplay`),
 *   - where the lorry is at any moment — interpolated between readings, and
 *     parked across a `hold` (`positionAt`),
 *   - which way it faces (`buildTrack` → `headings`),
 *   - the driven line cut at the replay position, cheaply (`playedBody`,
 *     `headLine`, `remainingFrom`, `nextBodyIndex`) — the screen now draws the
 *     whole road in one colour, but the clock still keeps the cut,
 *   - distance so far (`distanceSoFar`),
 *   - "skip stops": the replay clock stepping over stopped time (`advance`),
 *   - the speed presets, the IST clock and the summary chips.
 *
 * Pure: no React, no `Date.now()`. Times are epoch milliseconds.
 */
import { decodePolyline, type LatLng } from './polyline';

export type { LatLng };

/* ================================================================ types */

export type ReplaySource = 'gps' | 'phone';

/** One reading of the cleaned track. */
export type ReplayPoint = {
  lat: number;
  lng: number;
  /** Epoch ms. */
  t: number;
  /** The speed that got the lorry here, km/h; null when unknown. */
  v: number | null;
  /** Which device saw it — the lorry's GPS box or the driver's phone. */
  src: ReplaySource;
  /**
   * The end of a standstill: the lorry is still where the point before this
   * one was, until `t`. The marker stays put across it.
   */
  hold?: true;
  /**
   * On the road the server guessed across a GPS silence — not a reading. The
   * line is dashed there and the lorry fades and says "no GPS".
   */
  est?: true;
};

/** A stoppage, as the movement log found it. */
export type ReplayStop = {
  lat: number;
  lng: number;
  from: number;
  to: number;
  minutes: number;
  place: string | null;
};

/** A halt (a stop long enough to alert on), from the tracking read. */
export type ReplayHalt = {
  lat: number;
  lng: number;
  startedAt: number;
  endedAt: number | null;
  minutes: number;
  place: string | null;
  reason: string | null;
  ongoing: boolean;
};

export type ReplaySummary = {
  distanceKm: number;
  durationMinutes: number;
  drivingMinutes: number;
  stoppedMinutes: number;
  stoppages: number;
  avgMovingKph: number;
  maxKph: number;
};

export type ReplayTrip = {
  id: string;
  reference: string;
  status: string;
  vehicle: string | null;
  driver: string | null;
  startedAt: number | null;
  deliveredAt: number | null;
};

export type TripReplay = {
  trip: ReplayTrip;
  pickup: LatLng | null;
  drop: LatLng | null;
  /** The planned road, decoded; empty when the trip has none. */
  planned: LatLng[];
  halts: ReplayHalt[];
  /** Where the track came from (`live`, `archive`, …), as the server says. */
  source: string | null;
  window: { from: number; to: number };
  /**
   * The track to draw and play. Road-snapped when `snapped`: each reading put
   * on the road it was on, the road's own shape between them, and GPS
   * silences routed (`est`) — so there are more points than readings.
   */
  points: ReplayPoint[];
  /** Whether `points` are on the road (the server snapped them). */
  snapped: boolean;
  /** How many real GPS readings are behind the line; null when not said. */
  readings: number | null;
  stops: ReplayStop[];
  summary: ReplaySummary | null;
};

/* ================================================================ reading */

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** A number, or a numeric string (Postgres decimals arrive as strings). */
function toNumber(value: unknown): number | null {
  if (finite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Epoch ms from a number or an ISO string; null when unreadable. */
export function toMs(value: unknown): number | null {
  if (finite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber)) {
      return asNumber;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** A real coordinate — in range, and never Null Island. */
function readCoord(lat: unknown, lng: unknown): LatLng | null {
  const a = toNumber(lat);
  const b = toNumber(lng);
  if (a === null || b === null) {
    return null;
  }
  if (Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) {
    return null;
  }
  return { latitude: a, longitude: b };
}

/**
 * The track, cleaned for playback: readable points only, in time order, one
 * per instant. A `hold` is pinned to the point before it (that is what it
 * means), and a hold with nothing before it is just a point.
 */
export function readPoints(raw: unknown): ReplayPoint[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const parsed: Array<{ point: ReplayPoint; order: number }> = [];
  raw.forEach((item, order) => {
    const p = record(item);
    const at = readCoord(p.lat, p.lng);
    const t = toMs(p.t);
    if (!at || t === null) {
      return;
    }
    const v = toNumber(p.v);
    const point: ReplayPoint = {
      lat: at.latitude,
      lng: at.longitude,
      t,
      v: v !== null && v >= 0 ? v : null,
      src: p.src === 'phone' ? 'phone' : 'gps',
    };
    if (p.hold === true) {
      point.hold = true;
    }
    if (p.est === true) {
      point.est = true;
    }
    parsed.push({ point, order });
  });
  parsed.sort((a, b) => a.point.t - b.point.t || a.order - b.order);

  const out: ReplayPoint[] = [];
  for (const { point } of parsed) {
    const prev = out[out.length - 1];
    if (prev && point.t <= prev.t) {
      continue;
    }
    if (point.hold) {
      if (!prev) {
        delete point.hold;
        out.push(point);
        continue;
      }
      out.push({ ...point, lat: prev.lat, lng: prev.lng });
      continue;
    }
    out.push(point);
  }
  return out;
}

/** A halt as an object, or as `[lat, lng, startedAt, endedAt, minutes, place]`. */
function readHalt(item: unknown): ReplayHalt | null {
  const h = Array.isArray(item)
    ? {
        lat: item[0],
        lng: item[1],
        startedAt: item[2],
        endedAt: item[3],
        minutes: item[4],
        place: item[5],
      }
    : record(item);
  const at = readCoord(h.lat, h.lng);
  const startedAt = toMs(h.startedAt);
  if (!at || startedAt === null) {
    return null;
  }
  const endedAt = toMs(h.endedAt);
  const minutes = toNumber(h.minutes);
  return {
    lat: at.latitude,
    lng: at.longitude,
    startedAt,
    endedAt,
    minutes:
      minutes !== null && minutes >= 0
        ? Math.round(minutes)
        : endedAt !== null
          ? Math.max(0, Math.round((endedAt - startedAt) / 60_000))
          : 0,
    place: textOf(h.place),
    reason: textOf((h as Record<string, unknown>).reason),
    ongoing: (h as Record<string, unknown>).ongoing === true,
  };
}

function readStop(item: unknown): ReplayStop | null {
  const s = record(item);
  const at = readCoord(s.lat, s.lng);
  const from = toMs(s.from);
  const to = toMs(s.to);
  if (!at || from === null || to === null || to < from) {
    return null;
  }
  const minutes = toNumber(s.minutes);
  return {
    lat: at.latitude,
    lng: at.longitude,
    from,
    to,
    minutes:
      minutes !== null && minutes >= 0
        ? Math.round(minutes)
        : Math.round((to - from) / 60_000),
    place: textOf(s.place),
  };
}

function readSummary(raw: unknown): ReplaySummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const s = raw as Record<string, unknown>;
  const n = (value: unknown) => Math.max(0, toNumber(value) ?? 0);
  return {
    distanceKm: n(s.distanceKm),
    durationMinutes: n(s.durationMinutes),
    drivingMinutes: n(s.drivingMinutes),
    stoppedMinutes: n(s.stoppedMinutes),
    stoppages: Math.round(n(s.stoppages)),
    avgMovingKph: n(s.avgMovingKph),
    maxKph: n(s.maxKph),
  };
}

function readPlanned(value: unknown): LatLng[] {
  if (typeof value !== 'string' || !value) {
    return [];
  }
  try {
    const points = decodePolyline(value).filter(
      p =>
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude) &&
        Math.abs(p.latitude) <= 90 &&
        Math.abs(p.longitude) <= 180,
    );
    return points.length >= 2 ? points : [];
  } catch {
    return [];
  }
}

/**
 * The replay endpoint's answer, checked field by field — or null when it is
 * not a replay at all. A missing piece degrades (no stops, no planned road)
 * rather than failing the screen.
 *
 * The window always covers the points: a reading outside the window the
 * server named still gets played.
 */
export function readReplay(raw: unknown): TripReplay | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  const trip = record(r.trip);
  const points = readPoints(r.points);
  const win = record(r.window);

  const fromCandidates = [toMs(win.from), points[0]?.t].filter(finite);
  const toCandidates = [toMs(win.to), points[points.length - 1]?.t].filter(finite);
  let from = fromCandidates.length ? Math.min(...fromCandidates) : null;
  let to = toCandidates.length ? Math.max(...toCandidates) : null;
  if (from === null) {
    from = to ?? 0;
  }
  if (to === null || to < from) {
    to = from;
  }

  const halts = (Array.isArray(r.halts) ? r.halts : [])
    .map(readHalt)
    .filter((h): h is ReplayHalt => h !== null);
  const stops = (Array.isArray(r.stops) ? r.stops : [])
    .map(readStop)
    .filter((s): s is ReplayStop => s !== null)
    .sort((a, b) => a.from - b.from);
  const pickup = record(r.pickup);
  const drop = record(r.drop);

  return {
    trip: {
      id: textOf(trip.id) ?? '',
      reference: textOf(trip.reference) ?? '',
      status: textOf(trip.status) ?? '',
      vehicle: textOf(trip.vehicle),
      driver: textOf(trip.driver),
      startedAt: toMs(trip.startedAt),
      deliveredAt: toMs(trip.deliveredAt),
    },
    pickup: readCoord(pickup.lat, pickup.lng),
    drop: readCoord(drop.lat, drop.lng),
    planned: readPlanned(r.plannedRoute),
    halts,
    source: textOf(r.source),
    window: { from, to },
    points,
    snapped: r.snapped === true,
    readings: readingsOf(r.readings),
    stops,
    summary: readSummary(r.summary),
  };
}

function readingsOf(value: unknown): number | null {
  const n = toNumber(value);
  return n !== null && n >= 0 ? Math.round(n) : null;
}

/**
 * How many positions the replay was built from — the GPS readings, never the
 * road points drawn between them. An older server sends no count, and then
 * its (unsnapped) points are the readings; a snapped track without one has
 * no honest figure.
 */
export function positionsCount(
  replay: Pick<TripReplay, 'readings' | 'snapped' | 'points'> | null,
): number | null {
  if (!replay) {
    return null;
  }
  if (replay.readings !== null) {
    return replay.readings;
  }
  return replay.snapped ? null : replay.points.length;
}

/* ================================================================ geometry */

const EARTH_KM = 6371.0088;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two readings, in km. */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass bearing from `a` to `b`, degrees clockwise from north, 0–360. */
export function bearing(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** A step shorter than this has no trustworthy direction (GPS wander). */
const MIN_HEADING_M = 8;
/** A step shorter than this is standing still, not driving. */
const MIN_MOVE_M = 5;

/** The track, prepared once for playback. */
export type ReplayTrack = {
  points: ReplayPoint[];
  /** The same points as map coordinates — the driven line. */
  coords: LatLng[];
  times: number[];
  /** Km along the track at each point. */
  cumKm: number[];
  /**
   * The way the lorry faces on the leg that starts at each point. A leg too
   * short to have a direction (a hold, a wander) keeps the last real one, so
   * a parked lorry does not spin.
   */
  headings: number[];
  totalKm: number;
  /** The replay window — never narrower than the points. */
  start: number;
  end: number;
};

export function buildTrack(
  points: ReplayPoint[],
  window: { from: number; to: number },
): ReplayTrack {
  const n = points.length;
  const coords = points.map(p => ({ latitude: p.lat, longitude: p.lng }));
  const times = points.map(p => p.t);
  const cumKm: number[] = new Array(n).fill(0);
  const raw: Array<number | null> = [];

  for (let i = 1; i < n; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const km = b.hold ? 0 : haversineKm(a, b);
    cumKm[i] = cumKm[i - 1] + km;
    raw.push(km * 1000 >= MIN_HEADING_M ? bearing(a, b) : null);
  }

  const firstReal = raw.find((h): h is number => h !== null) ?? 0;
  const headings: number[] = [];
  let last = firstReal;
  raw.forEach(h => {
    if (h !== null) {
      last = h;
    }
    headings.push(last);
  });
  // The final point faces the way the last leg did.
  if (n > 0) {
    headings.push(last);
  }

  return {
    points,
    coords,
    times,
    cumKm,
    headings,
    totalKm: n ? cumKm[n - 1] : 0,
    start: n ? Math.min(window.from, times[0]) : window.from,
    end: n ? Math.max(window.to, times[n - 1]) : Math.max(window.to, window.from),
  };
}

/**
 * The leg the replay clock is on: the largest `i` with `times[i] <= t`, held
 * to `0 … n - 2` so `i + 1` always exists. −1 for an empty track.
 */
export function segmentAt(times: readonly number[], t: number): number {
  const n = times.length;
  if (n === 0) {
    return -1;
  }
  if (n === 1 || t <= times[0]) {
    return 0;
  }
  if (t >= times[n - 1]) {
    return n - 2;
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1; // eslint-disable-line no-bitwise
    if (times[mid] <= t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** What the lorry is doing at the replay moment. */
export type ReplayPhase = 'before' | 'moving' | 'still' | 'after';

export type ReplayPosition = {
  /** The leg it is on: `points[index] → points[index + 1]` (the last point once over). */
  index: number;
  latitude: number;
  longitude: number;
  heading: number;
  phase: ReplayPhase;
  /** km/h now; 0 while still, before the start and after the end. */
  speedKph: number;
  /** The device that saw this leg. */
  src: ReplaySource;
  /** Km along the track (the raw sum of legs — see `distanceSoFar`). */
  km: number;
};

/**
 * Where the lorry is at `t`.
 *
 * Between two readings it moves in a straight line at the pace that joins
 * them. Across a `hold` it stays exactly on the point before — parked for as
 * long as it really stood. Before the first reading it waits at the first;
 * after the last it rests at the last. Null for an empty track.
 */
export function positionAt(track: ReplayTrack, t: number): ReplayPosition | null {
  const { points, times, cumKm, headings } = track;
  const n = points.length;
  if (!n) {
    return null;
  }
  const at = (k: number, phase: ReplayPhase): ReplayPosition => ({
    index: k,
    latitude: points[k].lat,
    longitude: points[k].lng,
    heading: headings[k] ?? 0,
    phase,
    speedKph: 0,
    src: points[k].src,
    km: cumKm[k],
  });
  if (t < times[0] || n === 1) {
    return at(0, t < times[0] ? 'before' : 'still');
  }
  if (t >= times[n - 1]) {
    return at(n - 1, 'after');
  }

  const i = segmentAt(times, t);
  const a = points[i];
  const b = points[i + 1];
  if (b.hold) {
    return { ...at(i, 'still'), heading: headings[i] ?? 0 };
  }
  const span = b.t - a.t;
  const f = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0;
  const legKm = cumKm[i + 1] - cumKm[i];
  const moving = legKm * 1000 >= MIN_MOVE_M;
  const measured = span > 0 ? legKm / (span / 3_600_000) : 0;
  return {
    index: i,
    latitude: a.lat + (b.lat - a.lat) * f,
    longitude: a.lng + (b.lng - a.lng) * f,
    heading: headings[i] ?? 0,
    phase: moving ? 'moving' : 'still',
    speedKph: moving ? Math.round(b.v ?? measured) : 0,
    src: b.src,
    km: cumKm[i] + legKm * f,
  };
}

/* ================================================================ the split */

/*
 * The driven line cut at the replay position — played in dark blue, still to
 * come in yellow.
 *
 * Rebuilding two arrays of up to 6 000 points a dozen times a second, and
 * sending both to the native map each time, is what makes a replay stutter.
 * So the line is drawn in three pieces:
 *
 *   played    = coords[0 … body]            — changes only when `body` moves
 *   remaining = coords[body …]              — likewise
 *   head      = coords[body … index] + pos  — a few points, every tick
 *
 * `body` trails the replay position (`nextBodyIndex`) and catches up a couple
 * of times a second. The head is drawn over the remaining line in the played
 * colour, so the yellow between `body` and the lorry is never seen.
 */

/** How far (in points) the body may trail the lorry before it catches up. */
export const BODY_MAX_LAG = 120;
/** And how long it may go without catching up, in ms. */
export const BODY_REFRESH_MS = 400;

export function nextBodyIndex(body: number, index: number, sinceMs: number): number {
  if (index <= body) {
    // Scrubbed back (or standing still): never draw played line ahead of the lorry.
    return index;
  }
  if (index - body > BODY_MAX_LAG || sinceMs >= BODY_REFRESH_MS) {
    return index;
  }
  return body;
}

const clampIndex = (value: number, n: number) =>
  Math.min(Math.max(Math.floor(value), 0), Math.max(0, n - 1));

/** The played line up to `body`; empty until it has two points. */
export function playedBody(coords: readonly LatLng[], body: number): LatLng[] {
  const b = clampIndex(body, coords.length);
  return b >= 1 ? coords.slice(0, b + 1) : [];
}

/** The yellow line from `body` on; empty once fewer than two points are left. */
export function remainingFrom(coords: readonly LatLng[], body: number): LatLng[] {
  if (coords.length < 2) {
    return [];
  }
  const rest = coords.slice(clampIndex(body, coords.length));
  return rest.length >= 2 ? rest : [];
}

/**
 * The short played piece from `body` to the lorry. Always two points or more
 * while there is a track (a zero-length piece hides under the marker), so the
 * native line is never torn down and rebuilt as the lorry crosses a vertex.
 */
export function headLine(
  coords: readonly LatLng[],
  body: number,
  index: number,
  head: LatLng,
): LatLng[] {
  if (!coords.length) {
    return [];
  }
  const i = clampIndex(index, coords.length);
  const b = Math.min(clampIndex(body, coords.length), i);
  return [...coords.slice(b, i + 1), head];
}

export type TrackSplit = { played: LatLng[]; head: LatLng[]; remaining: LatLng[] };

/** All three pieces at once. */
export function trackSplit(
  coords: readonly LatLng[],
  index: number,
  head: LatLng,
  body: number = index,
): TrackSplit {
  const b = Math.min(body, index);
  return {
    played: playedBody(coords, b),
    head: headLine(coords, b, index, head),
    remaining: remainingFrom(coords, b),
  };
}

/**
 * The replay clock as the screen holds it: the moment, and where the driven
 * line's body is cut (with when it last caught up). Moved only through
 * `moveClock`, so the body never runs ahead of the lorry.
 */
export type ReplayClock = { t: number; body: number; bodyAt: number };

/**
 * The clock moved to `t` (held inside the window) at wall-clock `stamp`.
 * `settle` pulls the body up to the lorry at once — after a scrub, a jump or
 * a pause, when nothing is moving and the short head should go.
 */
export function moveClock(
  prev: ReplayClock | null,
  track: ReplayTrack,
  t: number,
  stamp: number,
  settle = false,
): ReplayClock {
  const clamped = Math.min(Math.max(t, track.start), track.end);
  const index = track.points.length ? segmentAtTrack(track, clamped) : 0;
  const prevBody = prev?.body ?? 0;
  const prevAt = prev?.bodyAt ?? stamp;
  const body = settle ? index : nextBodyIndex(prevBody, index, stamp - prevAt);
  return { t: clamped, body, bodyAt: body !== prevBody || !prev ? stamp : prevAt };
}

/** `positionAt(...).index` without building the whole position. */
function segmentAtTrack(track: ReplayTrack, t: number): number {
  const { times } = track;
  const n = times.length;
  if (n <= 1 || t < times[0]) {
    return 0;
  }
  return t >= times[n - 1] ? n - 1 : segmentAt(times, t);
}

/* ================================================================ distance */

/**
 * Km so far, and the total, for the readout.
 *
 * The server's total comes from the full movement log; the sum of the cleaned
 * legs here differs from it by a little. The progress along the track is
 * scaled onto the server's figure, so the readout ends exactly on the total
 * the summary chips show.
 */
export function distanceSoFar(
  track: ReplayTrack,
  position: ReplayPosition | null,
  summaryKm?: number | null,
): { soFarKm: number; totalKm: number } {
  const raw = position?.km ?? 0;
  if (summaryKm && summaryKm > 0 && track.totalKm > 0) {
    return {
      soFarKm: Math.min(summaryKm, (raw / track.totalKm) * summaryKm),
      totalKm: summaryKm,
    };
  }
  return { soFarKm: raw, totalKm: track.totalKm };
}

/* ================================================================ skip stops */

export type Interval = { from: number; to: number };

/** Sorted, with overlapping or touching intervals joined. */
export function mergeIntervals(list: readonly Interval[]): Interval[] {
  const sorted = list
    .filter(iv => finite(iv.from) && finite(iv.to) && iv.to > iv.from)
    .map(iv => ({ from: iv.from, to: iv.to }))
    .sort((a, b) => a.from - b.from);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv.from <= last.to) {
      last.to = Math.max(last.to, iv.to);
    } else {
      out.push(iv);
    }
  }
  return out;
}

/**
 * The time "skip stops" steps over: every stoppage, every hold, and the dead
 * air before the first reading and after the last.
 */
export function stillIntervals(
  track: ReplayTrack,
  stops: readonly ReplayStop[],
): Interval[] {
  const list: Interval[] = [];
  const { points, times, start, end } = track;
  const n = points.length;
  if (n) {
    list.push({ from: start, to: times[0] });
    list.push({ from: times[n - 1], to: end });
    for (let i = 1; i < n; i += 1) {
      if (points[i].hold) {
        list.push({ from: times[i - 1], to: times[i] });
      }
    }
  }
  stops.forEach(stop => list.push({ from: stop.from, to: stop.to }));
  return mergeIntervals(list);
}

/** The first interval whose end is after `t` (binary search), or `length`. */
function firstEndingAfter(intervals: readonly Interval[], t: number): number {
  let lo = 0;
  let hi = intervals.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1; // eslint-disable-line no-bitwise
    if (intervals[mid].to <= t) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** `t`, or the end of the stopped interval it falls in. */
export function skipAhead(t: number, intervals: readonly Interval[]): number {
  const k = firstEndingAfter(intervals, t);
  const iv = intervals[k];
  return iv && iv.from <= t ? iv.to : t;
}

/**
 * The replay clock moved on by `dt` ms of trip time. With intervals given
 * ("skip stops"), stopped time costs nothing: the clock jumps each stop and
 * only moving time is spent.
 */
export function advance(
  t: number,
  dt: number,
  intervals?: readonly Interval[] | null,
): number {
  if (!intervals || !intervals.length) {
    return t + dt;
  }
  let cur = skipAhead(t, intervals);
  let left = Math.max(0, dt);
  let k = firstEndingAfter(intervals, cur);
  while (k < intervals.length) {
    const iv = intervals[k];
    if (cur + left < iv.from) {
      return cur + left;
    }
    left -= Math.max(0, iv.from - cur);
    cur = Math.max(cur, iv.to);
    k += 1;
  }
  return cur + left;
}

/** The stoppage the replay is sitting in at `t`, if any. */
export function stopAt(stops: readonly ReplayStop[], t: number): ReplayStop | null {
  return stops.find(stop => stop.from <= t && t < stop.to) ?? null;
}

/** Stops as fractions of the window — the amber marks on the scrubber. */
export function marksOf(
  stops: readonly ReplayStop[],
  start: number,
  end: number,
): Interval[] {
  const span = end - start;
  if (!(span > 0)) {
    return [];
  }
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
  return stops
    .map(stop => ({
      from: clamp01((stop.from - start) / span),
      to: clamp01((stop.to - start) / span),
    }))
    .filter(mark => mark.to > mark.from);
}

/* ================================================================ the clock */

/** How much trip time one real second plays. */
export const REPLAY_SPEEDS = [
  { key: '1m', label: '1 min/s', tripMsPerSecond: 60_000 },
  { key: '5m', label: '5 min/s', tripMsPerSecond: 5 * 60_000 },
  { key: '15m', label: '15 min/s', tripMsPerSecond: 15 * 60_000 },
  { key: '30m', label: '30 min/s', tripMsPerSecond: 30 * 60_000 },
  { key: '1h', label: '1 h/s', tripMsPerSecond: 60 * 60_000 },
] as const;

export type ReplaySpeedKey = (typeof REPLAY_SPEEDS)[number]['key'];

export function speedOf(key: ReplaySpeedKey): number {
  return (REPLAY_SPEEDS.find(s => s.key === key) ?? REPLAY_SPEEDS[0]).tripMsPerSecond;
}

/**
 * The preset a trip opens on: the slowest that plays the whole of it in
 * about a minute and a half — a two-hour run at 1 min/s, a long haul faster.
 */
export function defaultSpeed(durationMs: number, targetSeconds = 90): ReplaySpeedKey {
  const found = REPLAY_SPEEDS.find(
    s => durationMs / s.tripMsPerSecond <= targetSeconds,
  );
  return (found ?? REPLAY_SPEEDS[REPLAY_SPEEDS.length - 1]).key;
}

/** Where `t` sits across the window, 0–1. */
export function fractionOf(t: number, start: number, end: number): number {
  return end > start ? Math.min(1, Math.max(0, (t - start) / (end - start))) : 0;
}

/** The moment at a fraction of the window. */
export function timeAt(fraction: number, start: number, end: number): number {
  return start + Math.min(1, Math.max(0, fraction)) * Math.max(0, end - start);
}

/* ================================================================ words */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/*
 * India's clock worked out by hand rather than through `Intl` time zones,
 * which Hermes does not reliably carry — the office reads IST whatever the
 * phone is set to.
 */
const ist = (t: number) => new Date(t + IST_OFFSET_MS);

/** `4:52 PM` in IST. */
export function istClock(t: number): string {
  if (!finite(t)) {
    return '—';
  }
  const d = ist(t);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** `Fri 26 Sep` in IST. */
export function istDay(t: number): string {
  if (!finite(t)) {
    return '—';
  }
  const d = ist(t);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** `Fri 26 Sep · 4:52 PM` in IST. */
export function istDateTime(t: number): string {
  return finite(t) ? `${istDay(t)} · ${istClock(t)}` : '—';
}

/** Two moments on the same IST day. */
export function sameIstDay(a: number, b: number): boolean {
  return ist(a).toISOString().slice(0, 10) === ist(b).toISOString().slice(0, 10);
}

/** `45 min`, `2 h 5 min`, `3 h`, `1 d 4 h`. */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(finite(total) ? total : 0));
  if (m < 60) {
    return `${m} min`;
  }
  const days = Math.floor(m / 1440);
  const hours = Math.floor((m % 1440) / 60);
  const minutes = m % 60;
  if (days) {
    return hours ? `${days} d ${hours} h` : `${days} d`;
  }
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

/** `128 km`, `12.5 km`, `1,204 km`. */
export function formatReplayKm(km: number): string {
  const v = Math.max(0, finite(km) ? km : 0);
  if (v < 100) {
    const tenth = Math.round(v * 10) / 10;
    return `${Number.isInteger(tenth) ? tenth : tenth.toFixed(1)} km`;
  }
  return `${Math.round(v).toLocaleString('en-IN')} km`;
}

export type SummaryChip = { key: string; label: string; value: string };

/** The trip in a row of chips — the web replay's: distance, time, driving, stopped, stoppages, speeds. */
export function summaryChips(summary: ReplaySummary | null): SummaryChip[] {
  if (!summary) {
    return [];
  }
  const chips: SummaryChip[] = [
    { key: 'distance', label: 'Distance', value: formatReplayKm(summary.distanceKm) },
    { key: 'duration', label: 'Duration', value: formatMinutes(summary.durationMinutes) },
    { key: 'driving', label: 'Driving', value: formatMinutes(summary.drivingMinutes) },
    { key: 'stopped', label: 'Stopped', value: formatMinutes(summary.stoppedMinutes) },
    { key: 'stoppages', label: 'Stoppages', value: String(summary.stoppages) },
    // The web replay's words; a speed it does not know reads as a dash.
    {
      key: 'avg',
      label: 'Avg moving',
      value: summary.avgMovingKph > 0 ? `${Math.round(summary.avgMovingKph)} km/h` : '—',
    },
    {
      key: 'max',
      label: 'Top speed',
      value: summary.maxKph > 0 ? `${Math.round(summary.maxKph)} km/h` : '—',
    },
  ];
  return chips;
}

/** `Positions 1,204` — the readings behind the replay, when known and any. */
export function positionsChip(count: number | null): SummaryChip | null {
  return count !== null && count > 0
    ? { key: 'positions', label: 'Positions', value: count.toLocaleString('en-IN') }
    : null;
}

/** The corners of everything worth framing — two points for `fitToCoordinates`. */
export function boundsOf(points: ReadonlyArray<LatLng | null | undefined>): LatLng[] {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  points.forEach(p => {
    if (!p) {
      return;
    }
    minLat = Math.min(minLat, p.latitude);
    maxLat = Math.max(maxLat, p.latitude);
    minLng = Math.min(minLng, p.longitude);
    maxLng = Math.max(maxLng, p.longitude);
  });
  if (!Number.isFinite(minLat)) {
    return [];
  }
  if (minLat === maxLat && minLng === maxLng) {
    return [{ latitude: minLat, longitude: minLng }];
  }
  return [
    { latitude: minLat, longitude: minLng },
    { latitude: maxLat, longitude: maxLng },
  ];
}
