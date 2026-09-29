import type { RouteProgress } from '@services/fleet.service';

import { formatKm, formatPlanned, formatRemaining, type TripDistance } from './distance';
import { decodePolyline, type LatLng } from './polyline';

/**
 * The planned road in two colours — the part already driven and the part
 * still to go.
 *
 * The server stores one planned road per trip (`GET /trips/:id/route`, sent
 * once as an encoded polyline) and each tracking read carries only a tiny
 * `routeProgress` marker: the segment the lorry is on and the point on it. The
 * split is then pure geometry, done here so every map draws it the same way:
 *
 *   completed = points[0..index] + split
 *   remaining = split + points[index + 1..]
 *
 * Before pickup the marker sits at the start (all still to go); once
 * delivered, at the end (all driven).
 */

export type { LatLng, RouteProgress };

/** A trip's planned road, decoded once. */
export type PlannedRoute = {
  /** Fingerprint of the polyline; a tracking marker names the one it is for. */
  version: string;
  points: LatLng[];
  lengthKm: number | null;
};

/** The road cut at the lorry's progress, ready for three `<Polyline>`s. */
export type RouteSplit = {
  /** The whole road — the white casing runs under both colours. */
  path: LatLng[];
  /** Driven: the start up to the split point. Empty before pickup. */
  completed: LatLng[];
  /** Still to go: the split point on to the drop. Empty once delivered. */
  remaining: LatLng[];
  /** Where the two colours meet; null when one colour covers the whole road. */
  split: LatLng | null;
};

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The route endpoint's answer, decoded — or null for no route.
 *
 * Nest sends an empty body for a `null` result, which axios hands back as
 * `''`; that, a missing polyline, or one with fewer than two points all read
 * as "no route", and the map keeps its previous behaviour.
 */
export function readRoute(value: unknown): PlannedRoute | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const raw = value as { version?: unknown; polyline?: unknown; lengthKm?: unknown };
  if (typeof raw.polyline !== 'string' || !raw.polyline) {
    return null;
  }
  // Kept exactly as decoded — repeats included — so a marker's `index` points
  // at the same vertex here as it does on the server.
  const points = decodePolyline(raw.polyline);
  if (withoutRepeats(points).length < 2) {
    return null;
  }
  return {
    version: typeof raw.version === 'string' ? raw.version : '',
    points,
    lengthKm: finite(raw.lengthKm) && raw.lengthKm > 0 ? raw.lengthKm : null,
  };
}

/**
 * A `routeProgress` marker, checked field by field — or null.
 *
 * Read defensively like every other field the screens take from the API: a
 * marker missing its index or its point cannot say where to cut.
 */
export function readRouteProgress(value: unknown): RouteProgress | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const raw = value as Partial<Record<keyof RouteProgress, unknown>>;
  if (!finite(raw.index) || raw.index < 0 || !finite(raw.lat) || !finite(raw.lng)) {
    return null;
  }
  return {
    version: typeof raw.version === 'string' ? raw.version : '',
    index: Math.floor(raw.index),
    lat: raw.lat,
    lng: raw.lng,
    alongKm: finite(raw.alongKm) ? raw.alongKm : 0,
    lengthKm: finite(raw.lengthKm) ? raw.lengthKm : 0,
  };
}

/** Two markers that would draw the same split. */
export function sameProgress(
  a: RouteProgress | null | undefined,
  b: RouteProgress | null | undefined,
): boolean {
  if (!a || !b) {
    return !a && !b;
  }
  return (
    a.version === b.version &&
    a.index === b.index &&
    a.lat === b.lat &&
    a.lng === b.lng &&
    a.alongKm === b.alongKm &&
    a.lengthKm === b.lengthKm
  );
}

const samePoint = (a: LatLng, b: LatLng) =>
  Math.abs(a.latitude - b.latitude) < 1e-9 && Math.abs(a.longitude - b.longitude) < 1e-9;

/** Drops a point that repeats the one before it — a zero-length step. */
function withoutRepeats(points: LatLng[]): LatLng[] {
  const out: LatLng[] = [];
  points.forEach(point => {
    if (!out.length || !samePoint(out[out.length - 1], point)) {
      out.push(point);
    }
  });
  return out;
}

/** A line needs two distinct points; anything less draws nothing. */
const drawable = (points: LatLng[]) => {
  const clean = withoutRepeats(points);
  return clean.length >= 2 ? clean : [];
};

/**
 * The road cut at the lorry's progress.
 *
 * Null without a road to draw. Without a marker — or with one for a different
 * version of the road, while the new one is being fetched — the whole road
 * reads as still to go rather than being cut at an index that belongs to
 * another polyline. An index past the end is held to the last segment.
 */
export function splitRoute(
  route: PlannedRoute | null | undefined,
  progress: RouteProgress | null | undefined,
): RouteSplit | null {
  if (!route || route.points.length < 2) {
    return null;
  }
  const points = route.points;
  const matches =
    progress != null &&
    (!progress.version || !route.version || progress.version === route.version);
  if (!progress || !matches) {
    return { path: points, completed: [], remaining: drawable(points), split: null };
  }

  const index = Math.min(Math.max(progress.index, 0), points.length - 2);
  const at: LatLng = { latitude: progress.lat, longitude: progress.lng };
  const completed = drawable([...points.slice(0, index + 1), at]);
  const remaining = drawable([at, ...points.slice(index + 1)]);
  return {
    path: points,
    completed,
    remaining,
    split: completed.length && remaining.length ? at : null,
  };
}

/** Decode and cut in one step — for a caller holding the raw API answers. */
export function splitEncodedRoute(
  polyline: string,
  progress: RouteProgress | null | undefined,
  version = '',
): RouteSplit | null {
  return splitRoute(readRoute({ polyline, version }), progress);
}

/* ------------------------------------------------------------ the legend */

/** One entry in the map's route legend: a colour swatch (or none) and text. */
export type RouteLegendItem = {
  tone: 'covered' | 'remaining' | null;
  text: string;
};

/**
 * The legend over a two-colour route:
 *
 *   ● Covered 128 km   ● Remaining 492 km   Total 620 km
 *
 * `On the way to pickup · Total 620 km` before the load is on board (the whole
 * road is still to go, and nothing has been covered on it), and
 * `Delivered · 620 km` once it is handed over. Figures go through the one
 * formatter, `≈` marking a planned figure that rests on an estimate.
 */
export function routeLegendOf(d: TripDistance): RouteLegendItem[] {
  const total = d.plannedKm !== null ? formatPlanned(d) : null;
  if (d.stage === 'to-pickup') {
    return [
      {
        tone: null,
        text: total ? `On the way to pickup · Total ${total}` : 'On the way to pickup',
      },
    ];
  }
  if (d.stage === 'delivered') {
    return [{ tone: null, text: total ? `Delivered · ${total}` : 'Delivered' }];
  }
  const items: RouteLegendItem[] = [
    { tone: 'covered', text: `Covered ${formatKm(d.coveredKm)}` },
  ];
  if (total) {
    items.push(
      { tone: 'remaining', text: `Remaining ${formatRemaining(d)}` },
      { tone: null, text: `Total ${total}` },
    );
  }
  return items;
}
