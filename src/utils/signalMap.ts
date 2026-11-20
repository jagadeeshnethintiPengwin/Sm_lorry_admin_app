/**
 * The GPS-points layer on a native map — the pure part.
 *
 * react-native-maps has no cheap "symbol" layer like the web's
 * `google.maps.Data`: hundreds of custom-view markers would each be a bitmap.
 * So the dots are `Circle` overlays, whose radius is in metres — worked out
 * here from the camera so a dot stays ~3.5 points across at any zoom — and,
 * because a circle cannot be tapped, a tap on the map is matched to the
 * nearest dot drawn within a finger's reach.
 *
 * Pure: no React, no native modules. The words come from `gpsSignals`.
 */
import {
  countText,
  type MapSignalPoint,
  type MapSignals,
} from './gpsSignals';

/** The bit of a map region these sums need. */
export type MapRegion = {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
};
export type MapArea = { width: number; height: number };
export type MapSpot = { latitude: number; longitude: number };

/** Metres in a degree of latitude (and of longitude at the equator). */
const METRES_PER_DEGREE = 111_320;

/** More fixes than this are thinned evenly before they are drawn. */
export const MAX_MAP_DOTS = 600;
/** How far from a dot (in points) a tap still picks it. */
export const DOT_TAP_POINTS = 16;

/**
 * How many metres one screen point covers on this map, measured across its
 * width (a degree of longitude shrinks by `cos(latitude)`), or null before
 * the map has a size or a sane camera.
 */
export function metresPerPoint(region: MapRegion, width: number): number | null {
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(region.longitudeDelta) ||
    region.longitudeDelta <= 0
  ) {
    return null;
  }
  const cos = Math.cos((region.latitude * Math.PI) / 180);
  const metres = (region.longitudeDelta * METRES_PER_DEGREE * Math.max(cos, 0.01)) / width;
  return Number.isFinite(metres) && metres > 0 ? metres : null;
}

/**
 * `metresPerPoint` rounded to quarter-octave steps (~19% apart), so a pan
 * — which nudges the latitude, and so the scale, a hair — does not redraw
 * hundreds of circles; only a real zoom does.
 */
export function dotScale(metres: number | null): number | null {
  if (metres === null || !Number.isFinite(metres) || metres <= 0) {
    return null;
  }
  return 2 ** (Math.round(Math.log2(metres) * 4) / 4);
}

/**
 * The drawn dot nearest a tap, if one lies within `reach` points of it —
 * measured on screen, from the camera's span over the map's size — else null.
 */
export function nearestDot<T extends { lat: number; lng: number }>(
  dots: readonly T[],
  tap: MapSpot,
  region: MapRegion,
  area: MapArea,
  reach: number = DOT_TAP_POINTS,
): T | null {
  if (
    !dots.length ||
    area.width <= 0 ||
    area.height <= 0 ||
    region.latitudeDelta <= 0 ||
    region.longitudeDelta <= 0
  ) {
    return null;
  }
  const perLat = area.height / region.latitudeDelta;
  const perLng = area.width / region.longitudeDelta;
  let best: T | null = null;
  let bestDistance = reach * reach;
  for (const dot of dots) {
    const dy = (dot.lat - tap.latitude) * perLat;
    const dx = (dot.lng - tap.longitude) * perLng;
    const distance = dx * dx + dy * dy;
    if (distance <= bestDistance) {
      best = dot;
      bestDistance = distance;
    }
  }
  return best;
}

/** `#0d2647` at `alpha` → `rgba(13,38,71,0.4)` — circles take no opacity of their own. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) {
    return hex;
  }
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 1));
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}

/** The same fix — a re-read hands back new objects for the same dots. */
export function sameDot(
  a: Pick<MapSignalPoint, 'at' | 'lat' | 'lng'> | null | undefined,
  b: Pick<MapSignalPoint, 'at' | 'lat' | 'lng'> | null | undefined,
): boolean {
  return Boolean(a && b && a.at === b.at && a.lat === b.lat && a.lng === b.lng);
}

/** A history carries something for the "Show GPS points" switch to show. */
export function hasSignalsToShow(signals: MapSignals | null | undefined): signals is MapSignals {
  return Boolean(signals && (signals.points.length > 0 || signals.gaps.length > 0));
}

/**
 * What the switch says beside itself — `512 points` — the web panel's
 * `GpsPointsToggle`. Gaps are not drawn on the map, so they are not counted
 * here either (the GPS signals panel lists them).
 */
export function gpsPointsCaption(signals: MapSignals): { points: string } {
  const n = signals.points.length;
  return { points: `${countText(n)} ${n === 1 ? 'point' : 'points'}` };
}
