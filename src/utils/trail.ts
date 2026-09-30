/**
 * One day of a lorry's movement — `GET vehicles/:id/trail?date=YYYY-MM-DD` —
 * as the Day Trail screen draws and summarises it.
 *
 * The server stitches the fixes of every trip that overlapped the day into one
 * time-ordered list, so a lorry that ran two short hauls shows both.
 */

export type TrailPoint = {
  lat: number;
  lng: number;
  recordedAt: string;
  speedKph?: number | null;
  tripReference?: string;
};

export type DayTrail = {
  date: string;
  positions: TrailPoint[];
  trips: Array<{ id: string; reference: string; status: string }>;
};

const EARTH_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two fixes, in km. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Only fixes with real coordinates — a (0, 0) or NaN point is a GPS glitch. */
export function cleanTrail(points: readonly TrailPoint[] | null | undefined): TrailPoint[] {
  return (points ?? []).filter(
    p =>
      Number.isFinite(p?.lat) &&
      Number.isFinite(p?.lng) &&
      !(p.lat === 0 && p.lng === 0),
  );
}

export type TrailSummary = {
  points: number;
  /** Distance along the fixes, in km, rounded to one place. */
  km: number;
  firstAt: string | null;
  lastAt: string | null;
  topSpeedKph: number | null;
};

/**
 * The day in numbers: how many fixes, how far along them, when it started and
 * stopped, and the fastest reading. The distance is the path through the fixes
 * — an estimate of the road, never more than it — so it is labelled as
 * "tracked", not as the odometer.
 */
export function trailSummary(points: readonly TrailPoint[]): TrailSummary {
  const clean = cleanTrail(points);
  let km = 0;
  let top: number | null = null;
  for (let i = 0; i < clean.length; i += 1) {
    if (i > 0) {
      km += haversineKm(clean[i - 1], clean[i]);
    }
    const speed = clean[i].speedKph;
    if (typeof speed === 'number' && Number.isFinite(speed)) {
      top = top === null ? speed : Math.max(top, speed);
    }
  }
  return {
    points: clean.length,
    km: Math.round(km * 10) / 10,
    firstAt: clean[0]?.recordedAt ?? null,
    lastAt: clean[clean.length - 1]?.recordedAt ?? null,
    topSpeedKph: top === null ? null : Math.round(top),
  };
}

/** The map region that frames every fix, with a margin; null when empty. */
export function regionFor(points: readonly { lat: number; lng: number }[]): {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
} | null {
  if (points.length === 0) {
    return null;
  }
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng);
    maxLng = Math.max(maxLng, p.lng);
  }
  // A single fix still needs a street-level frame around it.
  const latDelta = Math.max((maxLat - minLat) * 1.4, 0.02);
  const lngDelta = Math.max((maxLng - minLng) * 1.4, 0.02);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: latDelta,
    longitudeDelta: lngDelta,
  };
}

/** Today as `YYYY-MM-DD` on the phone's own calendar. */
export function todayInput(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`;
}

/** The day before or after a `YYYY-MM-DD`, for the ‹ › steppers. */
export function shiftDay(day: string, by: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) {
    return day;
  }
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + by);
  return todayInput(d);
}

/** `4:52 PM` for a fix's time. */
export function clockOf(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}
