/**
 * The SMT map spec — the pure part.
 *
 * Every map in the app draws the same few things the way the web panel's maps
 * do: a truck seen from above, turned to its heading and coloured by what it
 * is doing; the trip or the day as ONE clean two-colour line — solid blue
 * where the lorry has driven, soft slate for the road it still has to drive —
 * each on a white casing over a soft shadow, with nothing else on it (no
 * dots, dashes or arrows); and numbered round pins at the stops. What decides
 * each of those lives here, so it can be tested without a map:
 *
 *   - the truck's colour (`truckColour`, `truckColourOfTone`),
 *   - which way it faces (`movementBearing`, `lastBearing`, `resolveHeading`),
 *   - the line's two colours and widths (`LINE_COLOURS`, `LINE_WIDTHS`),
 *   - which stretches of a recorded path had no readings (`stretchesOf`,
 *     `quietAt`) — the replay fades its lorry there; the line itself runs on,
 *   - the stops' numbers and labels (`stopNumbers`, `stopLabel`).
 *
 * Pure: no React, no clock.
 */
import {
  FLEET_TONE,
  MOTION_COLOURS,
  type FleetTone,
  type Motion,
} from './liveFleet';
import type { LatLng } from './polyline';
import { bearing, formatMinutes, haversineKm } from './replay';

/* ================================================================ colours */

/**
 * The only two colours a trip or unit line is drawn in — the web panel's
 * `LINE_COMPLETED` / `LINE_TO_COMPLETE`:
 *
 *   - `completed` — where the lorry has driven (trip start or day start up to
 *     where it is now), estimated stretches and GPS gaps included: the
 *     "Driven" blue, solid;
 *   - `toComplete` — the planned road from the lorry to the drop, for a trip
 *     still running: a soft slate, solid.
 *
 * Both ride a white casing over a soft shadow (`edge`, `shadow`).
 */
export const LINE_COLOURS = {
  completed: '#2563eb',
  toComplete: '#64748b',
  edge: '#ffffff',
  shadow: 'rgba(15,23,42,0.18)',
} as const;

/**
 * The line's widths, in points — the shared spec's, not run through `s()`, so
 * the line is the same weight in every app: the completed core the wider, a
 * white casing round each core and a soft shadow round that. Round caps and
 * joins throughout.
 */
export const LINE_WIDTHS = {
  completed: 6,
  toComplete: 5,
  edge: 9,
  shadow: 13,
} as const;

/** The completed colour — also the screens' accent for anything "driven". */
export const PATH_BLUE = LINE_COLOURS.completed;

/** A stop pin: orange once the lorry has moved on, red while it is still there. */
export const STOP_COLOURS = { done: '#f97316', ongoing: '#dc2626' } as const;

/** Where the load goes on (a green pin) and comes off (a red flag). */
export const END_COLOURS = { pickup: '#16a34a', drop: '#dc2626' } as const;

/** Which feed placed a position — the box, the driver's phone, or neither now. */
export type TrackSource = 'tracker' | 'app' | 'last-known' | 'sim';

/**
 * A truck's colour from what it is doing — the web panel's `vehicleColour`.
 *
 * A point neither feed is placing any more is grey whatever it was last
 * doing. Otherwise the GPS unit's motion wins; failing that, a plain
 * stopped / moving reading is red or green.
 */
export function truckColour(vehicle: {
  motion?: string | null;
  stopped?: boolean | null;
  source?: TrackSource | null;
}): string {
  if (vehicle.source === 'last-known') {
    return MOTION_COLOURS.not_reporting.colour;
  }
  const motion = vehicle.motion as Motion | null | undefined;
  if (motion && MOTION_COLOURS[motion]) {
    return MOTION_COLOURS[motion].colour;
  }
  return vehicle.stopped
    ? MOTION_COLOURS.parked.colour
    : MOTION_COLOURS.moving.colour;
}

/** The same rule for a lorry already read into a tone (`toneOf`, `unitTone`). */
export function truckColourOfTone(
  tone: FleetTone,
  source?: TrackSource | null,
): string {
  return source === 'last-known'
    ? MOTION_COLOURS.not_reporting.colour
    : (FLEET_TONE[tone] ?? FLEET_TONE.no_signal).color;
}

/* ================================================================ heading */

/** A step shorter than this has no trustworthy direction — GPS wander. */
const MIN_HEADING_M = 8;

const asLatLng = (p: LatLng) => ({ lat: p.latitude, lng: p.longitude });

/**
 * The way a lorry moved between two fixes, degrees clockwise from north — or
 * null when it moved too little for the direction to mean anything.
 */
export function movementBearing(
  from: LatLng | null | undefined,
  to: LatLng | null | undefined,
): number | null {
  if (!from || !to) {
    return null;
  }
  const a = asLatLng(from);
  const b = asLatLng(to);
  if (haversineKm(a, b) * 1000 < MIN_HEADING_M) {
    return null;
  }
  return bearing(a, b);
}

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const normalise = (deg: number) => ((deg % 360) + 360) % 360;

/**
 * Which way to draw the truck: the GPS unit's own heading, else the way it
 * was last seen moving, else north — so a parked lorry keeps facing where it
 * stopped, and one never seen moving points up rather than anywhere at random.
 */
export function resolveHeading(
  gpsHeading: number | null | undefined,
  lastMovement?: number | null,
): number {
  if (finiteNumber(gpsHeading)) {
    return normalise(gpsHeading);
  }
  if (finiteNumber(lastMovement)) {
    return normalise(lastMovement);
  }
  return 0;
}

/**
 * The way a path was last moving — the bearing of its last step long enough
 * to have one, for the truck at a trail's last fix. Null when it never moved.
 */
export function lastBearing(points: readonly LatLng[]): number | null {
  for (let i = points.length - 1; i >= 1; i -= 1) {
    const found = movementBearing(points[i - 1], points[i]);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/* ================================================================ paths */

/**
 * A point on a recorded path. `t` (epoch ms) lets a silence be told from a
 * bend; `est` marks a point on the road the server guessed across a silence.
 */
export type PathPoint = LatLng & { t?: number | null; est?: boolean };

/** What a stretch between two points is: driven, guessed road, or a hole. */
export type Stretch = 'road' | 'est' | 'hole';

/** Silent this long and moved — a hole in the readings, not a bend. */
export const GAP_MS = 10 * 60_000;
/** Moved this far between two readings for it to count as a hole. */
export const GAP_KM = 1;
/** Faster than a lorry goes — a jump, however close in time. */
export const JUMP_KPH = 150;

/**
 * Each stretch of a path (`i → i+1`) by what it is — the web replay's
 * `stretchesOf`.
 *
 * Next to an `est` point it is the road guessed across a GPS silence. Across a
 * `breaks` index (where the server says a hole begins) it is a hole; so is a
 * kilometre or more covered with nothing between, ten minutes quiet or faster
 * than a lorry drives. Points without times cannot be judged, so they are road.
 */
export function stretchesOf(
  points: readonly PathPoint[],
  breaks?: readonly number[] | null,
): Stretch[] {
  const holes = new Set(
    (breaks ?? []).filter(i => Number.isInteger(i) && i > 0 && i < points.length),
  );
  const out: Stretch[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (a.est || b.est) {
      out.push('est');
      continue;
    }
    if (holes.has(i + 1)) {
      out.push('hole');
      continue;
    }
    if (!finiteNumber(a.t) || !finiteNumber(b.t)) {
      out.push('road');
      continue;
    }
    const km = haversineKm(asLatLng(a), asLatLng(b));
    const ms = b.t - a.t;
    const kph = ms > 0 ? km / (ms / 3_600_000) : Infinity;
    out.push(km >= GAP_KM && (ms >= GAP_MS || kph > JUMP_KPH) ? 'hole' : 'road');
  }
  return out;
}

/**
 * Whether the stretch a playhead is on has no readings — road guessed or
 * none — when the replay fades the lorry and says "no GPS".
 */
export function quietAt(stretches: readonly Stretch[], index: number): boolean {
  if (!stretches.length || !Number.isFinite(index)) {
    return false;
  }
  const i = Math.min(Math.max(Math.floor(index), 0), stretches.length - 1);
  return stretches[i] !== 'road';
}

/* ================================================================ stops */

const timeOf = (value: number | string | null | undefined): number => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : Infinity;
  }
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : Infinity;
  }
  return Infinity;
};

/**
 * Each stop's number, 1 for the first it made — in the order given, so a list
 * and the pins on its map can number the same array and always agree.
 * Stops with no readable time come after the rest, in their given order.
 */
export function stopNumbers<T>(
  items: readonly T[],
  startOf: (item: T) => number | string | null | undefined,
): number[] {
  const order = items
    .map((item, index) => ({ index, at: timeOf(startOf(item)) }))
    .sort((a, b) => a.at - b.at || a.index - b.index);
  const numbers: number[] = new Array(items.length);
  order.forEach((entry, rank) => {
    numbers[entry.index] = rank + 1;
  });
  return numbers;
}

/**
 * What a picked stop's pin spells out: the place (with the driver's reason
 * leading it, when logged), or how long it stood when there is no place.
 */
export function stopLabel(stop: {
  place?: string | null;
  reason?: string | null;
  minutes?: number | null;
  ongoing?: boolean;
}): string {
  const place = stop.place?.trim();
  if (place) {
    const reason = stop.reason?.trim();
    return reason ? `${reason} · ${place}` : place;
  }
  return `${formatMinutes(stop.minutes ?? 0)}${stop.ongoing ? ' · now' : ''}`;
}

/* ================================================================ regions */

/** What part of the world a map shows — react-native-maps' `Region`. */
export type MapRegion = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

/** A map's size on screen, in points. */
export type MapSize = { width: number; height: number };

/** Snapped to a power of two, so a small pinch or a pan changes nothing. */
const powerOfTwo = (value: number) => 2 ** Math.round(Math.log2(value));

/* ================================================================ clusters */

/** Lorries closer than about this on screen fold into one numbered bubble. */
export const CLUSTER_CELL_PT = 60;
/** Zoomed in past this span of latitude (street level), nothing is grouped. */
export const CLUSTER_OFF_DELTA = 0.01;

/** A bubble standing for several lorries: where, how many, and which. */
export type MarkerCluster = {
  id: string;
  position: LatLng;
  count: number;
  /** Every member's position — what a tap zooms in to. */
  members: LatLng[];
  ids: string[];
};

/**
 * Lorries grouped the way a fleet tracker's map does it when zoomed out —
 * the web panel's MarkerClusterer, done as a simple grid.
 *
 * The world is cut into squares about `cellPt` points across at this zoom
 * (snapped to a power of two, so the squares only change when the zoom does
 * and a pan never reshuffles them); two or more lorries in one square become
 * one bubble at their middle. `keep` (the picked lorry) is never folded in.
 * Unmeasured, or zoomed in to street level, every lorry stands alone.
 */
export function clusterMarkers<T extends { id: string; position: LatLng }>(
  items: readonly T[],
  region: MapRegion | null | undefined,
  size: MapSize | null | undefined,
  options: { keep?: string | null; cellPt?: number; offDelta?: number } = {},
): { singles: T[]; clusters: MarkerCluster[] } {
  const { keep = null, cellPt = CLUSTER_CELL_PT, offDelta = CLUSTER_OFF_DELTA } = options;
  if (
    !region ||
    !size ||
    !(size.width > 0) ||
    !(size.height > 0) ||
    !(region.latitudeDelta > 0) ||
    !(region.longitudeDelta > 0) ||
    region.latitudeDelta < offDelta
  ) {
    return { singles: [...items], clusters: [] };
  }
  const cellLat = powerOfTwo((region.latitudeDelta / size.height) * cellPt);
  const cellLng = powerOfTwo((region.longitudeDelta / size.width) * cellPt);
  const cells = new Map<string, T[]>();
  const singles: T[] = [];
  for (const item of items) {
    if (item.id === keep) {
      singles.push(item);
      continue;
    }
    const key = `${Math.floor(item.position.latitude / cellLat)}:${Math.floor(
      item.position.longitude / cellLng,
    )}`;
    const bucket = cells.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      cells.set(key, [item]);
    }
  }
  const clusters: MarkerCluster[] = [];
  const scale = `${Math.round(Math.log2(cellLat))}:${Math.round(Math.log2(cellLng))}`;
  cells.forEach((bucket, key) => {
    if (bucket.length < 2) {
      singles.push(bucket[0]);
      return;
    }
    const members = bucket.map(item => item.position);
    clusters.push({
      id: `cluster:${scale}:${key}`,
      position: {
        latitude: members.reduce((sum, p) => sum + p.latitude, 0) / members.length,
        longitude: members.reduce((sum, p) => sum + p.longitude, 0) / members.length,
      },
      count: bucket.length,
      members,
      ids: bucket.map(item => item.id),
    });
  });
  return { singles, clusters };
}

/** The bubble's diameter, in points: bigger for a busier spot. */
export function clusterSize(count: number): number {
  return count >= 50 ? 44 : count >= 10 ? 38 : 32;
}

/**
 * Where a tapped bubble zooms to: its lorries framed, and always at least
 * twice as close as now, so a yard of trucks parked on one spot still opens
 * up as the taps go on.
 */
export function clusterZoomRegion(members: readonly LatLng[], current: MapRegion): MapRegion {
  if (!members.length) {
    return zoomRegion(current, 0.5);
  }
  const lats = members.map(p => p.latitude);
  const lngs = members.map(p => p.longitude);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  const west = Math.min(...lngs);
  const east = Math.max(...lngs);
  const span = Math.max(north - south, east - west) * 2.2;
  const latitudeDelta = Math.min(current.latitudeDelta / 2, Math.max(span, CLUSTER_OFF_DELTA / 2));
  const ratio = current.longitudeDelta / current.latitudeDelta;
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta,
    longitudeDelta: latitudeDelta * (Number.isFinite(ratio) && ratio > 0 ? ratio : 1),
  };
}

/* ================================================================ zoom */

/** The same place, `factor` times the span — ½ zooms in a level, 2 zooms out. */
export function zoomRegion(region: MapRegion, factor: number): MapRegion {
  const f = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return {
    latitude: region.latitude,
    longitude: region.longitude,
    latitudeDelta: Math.min(Math.max(region.latitudeDelta * f, 0.0005), 120),
    longitudeDelta: Math.min(Math.max(region.longitudeDelta * f, 0.0005), 240),
  };
}
