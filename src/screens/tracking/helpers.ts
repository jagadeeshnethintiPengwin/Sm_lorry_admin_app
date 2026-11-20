import { MOTION_TEXT, type Motion } from '@utils/liveFleet';
import { movementBearing } from '@utils/mapGraphics';

import type { TrackerDevice, TrailPoint, VehicleTrail } from './types';
import {
  inSource,
  unitIdOf,
  unitKind,
  unitMatchesQuery,
  unitMotionOf,
  unitTitle,
  type UnitLike,
  type UnitSource,
} from './units';

/**
 * The pure parts of Live Tracking — no React, no network — so the rules the
 * screens draw from can be tested on their own.
 */

/* ================================================================ units */

export type UnitFilter = 'all' | Motion;

/** The web panel's GPS-unit filters, in its order and words. */
export const UNIT_FILTERS: Array<{ key: UnitFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'moving', label: 'Moving' },
  { key: 'idling', label: 'Idling' },
  { key: 'parked', label: 'Parked' },
  { key: 'not_reporting', label: 'No signal' },
];

/**
 * The motion a unit files under — a stale one is "No signal" whatever it was
 * last doing, so the No signal chip catches every quiet box and phone (the web
 * panel's `unitFilter`). A phone knows no ignition: moving or parked by its
 * speed, quiet past a quarter of an hour (`unitMotionOf`).
 */
export function unitMotion(device: UnitLike): Motion {
  return unitMotionOf(device);
}

/**
 * Whether a unit passes the filters and the search.
 *
 * The search takes any part of the plate — squashed and upper-cased, so
 * `ap 31 xx` finds `AP31XX1234` — or a phone's driver by name or mobile.
 * `source` narrows to the WheelsEye boxes or the drivers' phones.
 */
export function unitMatches(
  device: TrackerDevice,
  filter: UnitFilter,
  query: string,
  source: UnitSource = 'all',
): boolean {
  if (!inSource(device, source)) {
    return false;
  }
  if (filter !== 'all' && unitMotion(device) !== filter) {
    return false;
  }
  return unitMatchesQuery(device, query);
}

/** How many units each motion filter holds. */
export function unitCounts(
  devices: readonly TrackerDevice[],
): Record<UnitFilter, number> {
  const tally: Record<UnitFilter, number> = {
    all: devices.length,
    moving: 0,
    idling: 0,
    parked: 0,
    not_reporting: 0,
  };
  for (const device of devices) {
    tally[unitMotion(device)] += 1;
  }
  return tally;
}

/** The speed to quote for a unit: the measured one, then the reported one. */
export function unitSpeed(device: TrackerDevice): number | null {
  if (unitMotion(device) !== 'moving') {
    return null;
  }
  const speed = device.measuredSpeedKmph ?? device.speedKmph;
  return typeof speed === 'number' ? Math.round(speed) : null;
}

/* ================================================================ days */

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Today in India, as the `YYYY-MM-DD` the trail endpoint takes. */
export function istToday(now: number = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` moved by whole days. */
export function shiftDay(day: string, delta: number): string {
  const base = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(base)) {
    // A malformed `day` would make `.toISOString()` throw a RangeError; leave
    // the day unmoved rather than take the screen down over a bad input.
    return day;
  }
  return new Date(base + delta * DAY_MS).toISOString().slice(0, 10);
}

/**
 * A Date the native date picker can safely accept.
 *
 * `new Date(badInput)` yields an Invalid Date, and handing one to the native
 * `DateTimePicker` as its `value` can throw *inside* the native module — a
 * crash no try/catch around the JSX would catch. The picker only needs a
 * sensible starting point, so anything unparseable falls back to now.
 */
export function toValidDate(
  input: Date | string | number,
  fallback: Date = new Date(),
): Date {
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

/** A picked calendar date, as the IST day it names. */
export function dayOf(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** `Today`, `Yesterday`, or `Mon 22 Sep`. */
export function dayLabel(day: string, today: string): string {
  if (day === today) {
    return 'Today';
  }
  if (day === shiftDay(today, -1)) {
    return 'Yesterday';
  }
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/* ================================================================ replay */

/** Distinct, colour-blind-safe-ish hues, one per lorry — the web's palette. */
export const REPLAY_PALETTE = [
  '#2563eb',
  '#db2777',
  '#059669',
  '#ea580c',
  '#7c3aed',
  '#0891b2',
  '#ca8a04',
];

/*
 * The replay's windows (last hour … last 7 days, today, yesterday, a picked
 * range) and its speeds live in `./replayWindows`, the web panel's twin.
 */
export { REPLAY_SPEEDS } from './replayWindows';

/**
 * The colour of each unit, by its place in the (plate-sorted) list — keyed by
 * unit id, as a lorry's box and its driver's phone are two trails.
 */
export function replayColours(
  vehicles: readonly VehicleTrail[],
): Map<string, string> {
  return new Map(
    vehicles.map((v, i) => [unitIdOf(v), REPLAY_PALETTE[i % REPLAY_PALETTE.length]]),
  );
}

/**
 * Where a lorry was at `t`: interpolated between the readings either side.
 *
 * Before its first reading it is at the first; after its last, at the last —
 * a lorry does not vanish from the replay for the minutes it was not heard.
 * `point` is the reading it is heading to, which is what its motion and speed
 * are read from. Same as the web panel's replay.
 */
export function positionAt(
  points: readonly TrailPoint[],
  t: number,
): { lat: number; lng: number; point: TrailPoint } | null {
  return positionAtTimes(points, pointTimes(points), t);
}

/** Each reading's instant, parsed once per trail rather than on every tick. */
export function pointTimes(points: readonly TrailPoint[]): number[] {
  return points.map(p => Date.parse(p.at));
}

/**
 * `positionAt` over instants already parsed (`pointTimes`), found by halving.
 *
 * A week's replay carries up to ~1,500 readings a lorry and the clock ticks
 * several times a second; walking and re-parsing every reading on each tick
 * would stutter a modest phone.
 */
export function positionAtTimes(
  points: readonly TrailPoint[],
  times: readonly number[],
  t: number,
): { lat: number; lng: number; point: TrailPoint } | null {
  if (points.length === 0) {
    return null;
  }
  const lastIndex = points.length - 1;
  const first = points[0];
  const last = points[lastIndex];
  if (t <= times[0]) {
    return { lat: first.lat, lng: first.lng, point: first };
  }
  if (t >= times[lastIndex]) {
    return { lat: last.lat, lng: last.lng, point: last };
  }
  // The first reading at or after `t`.
  let lo = 1;
  let hi = lastIndex;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid] < t) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const a = points[lo - 1];
  const b = points[lo];
  const f = (t - times[lo - 1]) / (times[lo] - times[lo - 1] || 1);
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lng: a.lng + (b.lng - a.lng) * f,
    point: b,
  };
}

/** How far either way `headingAtTimes` looks for a leg the lorry moved along. */
const HEADING_LOOKUP = 60;

/**
 * Which way a lorry in the replay faces at `t`: along the leg it is on, or —
 * standing still, or before or after its readings — the last leg it actually
 * moved along, so a parked lorry keeps facing where it stopped (the first leg
 * it will drive, before it has driven one). Null when it never moved.
 */
export function headingAtTimes(
  points: readonly TrailPoint[],
  times: readonly number[],
  t: number,
): number | null {
  const n = points.length;
  if (n < 2) {
    return null;
  }
  // The reading it is heading to — the end of the leg it is on.
  let end = 1;
  if (t >= times[n - 1]) {
    end = n - 1;
  } else if (t > times[0]) {
    let lo = 1;
    let hi = n - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (times[mid] < t) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    end = lo;
  }
  const leg = (i: number) =>
    movementBearing(
      { latitude: points[i - 1].lat, longitude: points[i - 1].lng },
      { latitude: points[i].lat, longitude: points[i].lng },
    );
  for (let i = end; i >= 1 && i > end - HEADING_LOOKUP; i -= 1) {
    const found = leg(i);
    if (found !== null) {
      return found;
    }
  }
  for (let i = end + 1; i < n && i <= end + HEADING_LOOKUP; i += 1) {
    const found = leg(i);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/**
 * One CSV cell.
 *
 * A cell opening with `=`, `+`, `-`, `@` (or a tab/CR) runs as a formula when
 * the file is opened in Excel or Sheets — a CSV-injection foothold from any
 * field an outsider can set. A leading apostrophe shows it verbatim instead.
 */
function csvCell(value: string | number): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Headers and rows as CSV — the web panel's `toCsv`. */
export function toCsv(
  headers: string[],
  rows: Array<Array<string | number>>,
): string {
  return [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\n');
}

/**
 * The window's readings as a table: one row per vehicle per reading (about one
 * a minute), oldest first, with where it was and what it was doing. The same
 * columns as the web panel's download.
 */
export function replayTable(
  vehicles: readonly VehicleTrail[],
  formatTime: (iso: string) => string = iso =>
    new Date(iso).toLocaleString('en-IN'),
): { headers: string[]; rows: Array<Array<string | number>> } {
  const headers = [
    'Time',
    'Vehicle',
    'Status',
    'Speed (km/h)',
    'Ignition',
    'Place',
    'Latitude',
    'Longitude',
  ];
  const rows = vehicles
    .flatMap(v => v.points.map(p => ({ v, p })))
    .sort((a, b) => Date.parse(a.p.at) - Date.parse(b.p.at))
    .map(({ v, p }) => [
      formatTime(p.at),
      // A phone's readings say so — a lorry's box and phone are two rows a minute.
      unitKind(v) === 'phone' ? `${unitTitle(v)} (Driver mobile)` : unitTitle(v),
      MOTION_TEXT[p.motion as Motion]?.short ?? p.motion,
      Math.round(p.speedKmph),
      p.ignition == null ? '' : p.ignition ? 'On' : 'Off',
      p.place ?? '',
      p.lat,
      p.lng,
    ]);
  return { headers, rows };
}

/**
 * `vehicle-tracking-60min-2026-09-26T1430` — the web panel's file name.
 *
 * `window` is a rolling window's minutes, or the tag `replayFileTag` makes
 * for any window (`today-2026-09-30`, a picked range's two ends, a lorry).
 */
export function replayFileBase(
  window: number | string,
  now: Date = new Date(),
): string {
  const tag = typeof window === 'number' ? `${window}min` : window;
  return `vehicle-tracking-${tag}-${now
    .toISOString()
    .slice(0, 16)
    .replace(':', '')}`;
}

/* ================================================================ layout */

/**
 * The bottom sheet's three heights, in points.
 *
 * `peek` is measured (the grab handle and the counts, plus the home-indicator
 * inset). `full` stops short of the floating top bar so the search and filters
 * stay usable over an expanded list. `half` is half the screen, kept between
 * the other two so a short phone never gets a "half" taller than "full".
 */
export function sheetSnaps(o: {
  windowHeight: number;
  topChromeBottom: number;
  peek: number;
  spacing: number;
}): { peek: number; half: number; full: number } {
  const full = Math.max(o.peek, Math.round(o.windowHeight - o.topChromeBottom - o.spacing));
  const half = Math.min(full, Math.max(o.peek, Math.round(o.windowHeight * 0.5)));
  return { peek: o.peek, half, full };
}

/**
 * Where the sheet rests and the floating card sits, for this screen and chrome.
 *
 * The card (a picked vehicle, or the replay's player) floats above the
 * peeking sheet. On a tall phone that leaves plenty of map between the top bar
 * and the card. On a short one (a 360 × 640 dp Android) the peek, the card and
 * the top bar together would leave a sliver — so there the sheet tucks down to
 * its grab handle while a card is open, still draggable, and the card drops to
 * sit just above it. `minMap` is the least map worth keeping visible.
 */
export function trackingLayout(o: {
  windowHeight: number;
  topChromeBottom: number;
  /** The sheet's header (grab handle + counts) as measured. */
  headerHeight: number;
  /** The grab handle alone. */
  handleHeight: number;
  bottomInset: number;
  /** The floating card's measured height; 0 when there is none. */
  cardHeight: number;
  spacing: number;
  minMap: number;
}): {
  peek: number;
  half: number;
  full: number;
  /** True when the sheet is tucked to its handle to make room for the card. */
  tucked: boolean;
  /** The card's distance from the bottom of the screen. */
  cardBottom: number;
  /** How much of the map's bottom edge is covered at rest. */
  bottomCover: number;
} {
  const fullPeek = Math.round(o.headerHeight + o.bottomInset);
  const miniPeek = Math.round(o.handleHeight + o.bottomInset);
  let peek = fullPeek;
  let tucked = false;
  if (o.cardHeight > 0) {
    const cardTop = o.windowHeight - fullPeek - o.spacing - o.cardHeight;
    if (cardTop - o.topChromeBottom < o.minMap) {
      peek = miniPeek;
      tucked = true;
    }
  }
  const snaps = sheetSnaps({
    windowHeight: o.windowHeight,
    topChromeBottom: o.topChromeBottom,
    peek,
    spacing: o.spacing,
  });
  const cardBottom = peek + o.spacing;
  return {
    ...snaps,
    tucked,
    cardBottom,
    bottomCover: o.cardHeight > 0 ? cardBottom + o.cardHeight : peek,
  };
}

/**
 * How the round map controls are laid out in the space they have.
 *
 * One column down the right edge when it fits. On a short phone with a vehicle
 * card open there may not be room for all of them, and a column that ran on
 * would sit under the card — so the buttons wrap into a second column to the
 * left instead. Returns the button indices per column, rightmost first; empty
 * when not even one button fits.
 */
export function controlColumns(
  count: number,
  available: number,
  button: number,
  spacing: number,
): number[][] {
  if (count <= 0) {
    return [];
  }
  const rows = Math.floor((available + spacing) / (button + spacing));
  if (rows < 1) {
    return [];
  }
  const columns: number[][] = [];
  for (let i = 0; i < count; i += rows) {
    columns.push(
      Array.from({ length: Math.min(rows, count - i) }, (_, k) => i + k),
    );
  }
  return columns;
}

/* ================================================================ solo */

/**
 * The map narrowed to the one lorry the office picked — the web panel's
 * "solo": only that lorry, while it is still among `items`; everything when
 * nothing is picked or the picked one has gone (filtered out, off the board).
 */
export function narrowToSolo<T extends { id: string }>(
  items: readonly T[],
  soloId: string | null | undefined,
): { items: T[]; solo: T | null } {
  const solo = soloId ? (items.find(item => item.id === soloId) ?? null) : null;
  return { items: solo ? [solo] : [...items], solo };
}

/**
 * A line's bounding box as two corners — enough to frame all of it (a road
 * can bulge well past the line between its ends) without handing the map
 * every vertex of a 600 km route. Empty for fewer than two points.
 */
export function boundsOf(
  points: ReadonlyArray<{ latitude: number; longitude: number }> | null | undefined,
): Array<{ latitude: number; longitude: number }> {
  if (!points || points.length < 2) {
    return [];
  }
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of points) {
    south = Math.min(south, p.latitude);
    north = Math.max(north, p.latitude);
    west = Math.min(west, p.longitude);
    east = Math.max(east, p.longitude);
  }
  return [
    { latitude: south, longitude: west },
    { latitude: north, longitude: east },
  ];
}
