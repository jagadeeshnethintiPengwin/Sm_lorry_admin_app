/**
 * One day of a trip's GPS fixes — the web panel's "Location on [date]" map.
 *
 * The replay plays a whole run back; this answers the office's other
 * question, "where was it on Tuesday?", with that day's fixes, the first and
 * last of them, and which trips were running. Read from
 * `GET /trips/:id/trail?date=YYYY-MM-DD` and checked field by field, so a
 * stray row cannot put a pin in the sea.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export type TrailFix = {
  latitude: number;
  longitude: number;
  at: string;
  speedKph: number | null;
};

export type DayTrail = {
  /** The day the server answered for — it can differ from the one asked. */
  date: string;
  fixes: TrailFix[];
  /** Trip references that ran on that day. */
  trips: string[];
};

const finite = (value: unknown): number | null => {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

export function readDayTrail(raw: unknown): DayTrail {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const fixes: TrailFix[] = [];
  for (const p of Array.isArray(body.positions) ? body.positions : []) {
    const row = p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
    const latitude = finite(row.lat);
    const longitude = finite(row.lng);
    const at = typeof row.recordedAt === 'string' ? row.recordedAt : '';
    if (
      latitude === null ||
      longitude === null ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      (latitude === 0 && longitude === 0) ||
      !at
    ) {
      continue;
    }
    fixes.push({ latitude, longitude, at, speedKph: finite(row.speedKph) });
  }
  fixes.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const trips = (Array.isArray(body.trips) ? body.trips : [])
    .map(t =>
      t && typeof t === 'object' ? String((t as { reference?: unknown }).reference ?? '') : '',
    )
    .filter(Boolean);
  return {
    date: typeof body.date === 'string' ? body.date : '',
    fixes,
    trips,
  };
}

/** `2:05 PM` in India time. */
export function istClock(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? '—'
    : at.toLocaleTimeString('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      });
}

/** "42 fixes · 6:10 AM → 7:48 PM", or what to say on a quiet day. */
export function trailSummary(trail: DayTrail | null): string {
  if (!trail || trail.fixes.length === 0) {
    return 'No GPS fixes on this day';
  }
  const first = trail.fixes[0];
  const last = trail.fixes[trail.fixes.length - 1];
  const count = trail.fixes.length;
  return `${count} fix${count === 1 ? '' : 'es'} · ${istClock(first.at)} → ${istClock(last.at)}`;
}

/** The IST calendar day an instant falls on, as `YYYY-MM-DD`. */
export function istDayOf(iso: unknown): string | null {
  const at = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(at)
    ? new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10)
    : null;
}

/**
 * The days the trip was on the road, oldest first — from the day it started
 * to the day it was handed over (or today, while it runs). Capped: a
 * forgotten trip left open for weeks should offer its latest days, not a
 * strip of forty chips.
 */
export function runDays(
  trip: { startedAt?: unknown; createdAt?: unknown; deliveredAt?: unknown } | null | undefined,
  today: string,
  cap = 10,
): string[] {
  const start = istDayOf(trip?.startedAt) ?? istDayOf(trip?.createdAt);
  const end = istDayOf(trip?.deliveredAt) ?? today;
  if (!start || start > end) {
    return [today];
  }
  const days: string[] = [];
  for (
    let t = Date.parse(`${end}T00:00:00Z`);
    t >= Date.parse(`${start}T00:00:00Z`) && days.length < cap;
    t -= DAY_MS
  ) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days.reverse();
}
