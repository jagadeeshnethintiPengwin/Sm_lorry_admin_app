/**
 * The SMT map spec — the pure part.
 *
 * Every map in the app draws the same few things the way the web panel's maps
 * now do (restyled after the WheelsEye fleet tracker): a truck seen from above,
 * turned to its heading and coloured by what it is doing; the road driven as
 * one blue line on a white "sticker", dashed where the road was guessed across
 * a GPS silence and dotted across a silence no road was found for; and
 * numbered round pins at the stops. What decides each of those lives here, so
 * it can be tested without a map:
 *
 *   - the truck's colour (`truckColour`, `truckColourOfTone`),
 *   - which way it faces (`movementBearing`, `lastBearing`, `resolveHeading`),
 *   - what each stretch of a recorded path is (`stretchesOf`, `pathRuns`,
 *     `quietAt`),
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

/** The recorded path's one colour — the web's route blue. */
export const PATH_BLUE = '#2563eb';

/**
 * The dots across a hole in the readings — no GPS between the two ends. Slate
 * grey whatever the line's own colour, as the web panel's map draws them, so
 * a silence never reads as road driven.
 */
export const GAP_GREY = '#64748b';

/**
 * A trip's planned road: dark blue where driven, yellow still to go — and,
 * stepped back under a route history, the whole road faded yellow. The one
 * table `TwoToneRoute` and the legends both read.
 */
export const ROUTE_LINE_COLOURS = {
  completed: '#0d2647',
  remaining: '#facc15',
  casing: 'rgba(13,38,71,0.30)',
  muted: 'rgba(250,204,21,0.55)',
} as const;

/** A stop pin: orange once the lorry has moved on, red while it is still there. */
export const STOP_COLOURS = { done: '#f97316', ongoing: '#dc2626' } as const;

/** Where the load goes on (a green pin) and comes off (a red flag). */
export const END_COLOURS = { pickup: '#16a34a', drop: '#dc2626' } as const;

/** Which feed placed a position — the box, the driver's phone, or neither now. */
export type TrackSource = 'tracker' | 'app' | 'last-known';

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
    : FLEET_TONE[tone].color;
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

/** A run of one kind of stretch, as the line to draw for it. */
export type PathRun = { kind: Stretch; coordinates: LatLng[] };

/**
 * Consecutive stretches of one kind joined into one line each — a polyline
 * per run, each sharing its end point with the next so the line never breaks.
 */
export function pathRuns(
  points: readonly PathPoint[],
  breaks?: readonly number[] | null,
): PathRun[] {
  const stretches = stretchesOf(points, breaks);
  const at = (i: number): LatLng => ({
    latitude: points[i].latitude,
    longitude: points[i].longitude,
  });
  const runs: PathRun[] = [];
  stretches.forEach((kind, i) => {
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) {
      last.coordinates.push(at(i + 1));
    } else {
      runs.push({ kind, coordinates: [at(i), at(i + 1)] });
    }
  });
  return runs;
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

/* ================================================================ arrows */

/** The web panel's arrow spacing along a driven line, in screen points. */
export const ARROW_SPACING_PT = 110;
/** However long the track, no more arrows than this on one path. */
export const MAX_ARROWS = 40;

/** What part of the world a map shows — react-native-maps' `Region`. */
export type MapRegion = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};

/** A map's size on screen, in points. */
export type MapSize = { width: number; height: number };

const KM_PER_DEG = 111.32;

/** Snapped to a power of two, so a small pinch or a pan changes nothing. */
const powerOfTwo = (value: number) => 2 ** Math.round(Math.log2(value));

/**
 * The ground distance between two arrows on a driven line: `spacingPt`
 * points of screen at this zoom, snapped to a power of two (a zoom level) so
 * the arrows hold still while the map is panned and only move when it is
 * zoomed. Null when the map has not been measured yet.
 */
export function arrowSpacingKm(
  region: MapRegion | null | undefined,
  size: MapSize | null | undefined,
  spacingPt: number = ARROW_SPACING_PT,
): number | null {
  if (!region || !size || !(size.width > 0) || !(region.longitudeDelta > 0)) {
    return null;
  }
  const cos = Math.cos((region.latitude * Math.PI) / 180);
  const kmPerPt = (region.longitudeDelta * KM_PER_DEG * Math.max(cos, 0.01)) / size.width;
  const km = kmPerPt * spacingPt;
  return Number.isFinite(km) && km > 0 ? powerOfTwo(km) : null;
}

/** One direction arrow along a path: where, and which way (degrees from north). */
export type ArrowMark = LatLng & { bearing: number };

/**
 * Arrows along the driven stretches of a path, one every `spacingKm` — the
 * first half a spacing in — each turned the way the lorry was going.
 *
 * Only on road actually driven: a guessed stretch or a hole says nothing
 * about direction. A long track at a wide zoom would carry hundreds, so the
 * spacing stretches to keep the count at `max`.
 */
export function arrowMarks(
  points: readonly PathPoint[],
  breaks: readonly number[] | null | undefined,
  spacingKm: number | null | undefined,
  max: number = MAX_ARROWS,
): ArrowMark[] {
  if (!spacingKm || !(spacingKm > 0) || points.length < 2 || max <= 0) {
    return [];
  }
  const runs = pathRuns(points, breaks).filter(run => run.kind === 'road');
  const steps: Array<{ a: LatLng; b: LatLng; km: number }> = [];
  let total = 0;
  for (const run of runs) {
    for (let i = 1; i < run.coordinates.length; i += 1) {
      const a = run.coordinates[i - 1];
      const b = run.coordinates[i];
      const km = haversineKm(asLatLng(a), asLatLng(b));
      if (km > 0) {
        steps.push({ a, b, km });
        total += km;
      }
    }
  }
  if (total <= 0) {
    return [];
  }
  const spacing = Math.max(spacingKm, total / max);
  const marks: ArrowMark[] = [];
  let next = spacing / 2;
  let walked = 0;
  for (const step of steps) {
    while (next <= walked + step.km && marks.length < max) {
      const f = (next - walked) / step.km;
      marks.push({
        latitude: step.a.latitude + (step.b.latitude - step.a.latitude) * f,
        longitude: step.a.longitude + (step.b.longitude - step.a.longitude) * f,
        bearing: bearing(asLatLng(step.a), asLatLng(step.b)),
      });
      next += spacing;
    }
    walked += step.km;
  }
  return marks;
}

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
