import { batteryPercent } from '@utils/driverStatus';
import { MOTION_TEXT, type Motion } from '@utils/liveFleet';
import {
  mobileDigits,
  mobileMatches,
  nameMatches,
  plateMatches,
  squash,
} from '@utils/searchNormalise';

import { matchPlates } from './plateSearch';

/**
 * GPS units of two kinds — the WheelsEye box wired into a lorry, and the
 * driver's phone running the SMT Driver app — told apart, keyed and named the
 * same way on every Live Tracking view.
 *
 * `GET vehicles/trackers?phones=1` lists both. A lorry can have both at once
 * (its box, and the phone of the driver on its trip), so a unit is never keyed
 * by its plate alone: `tracker:<PLATE>` or `phone:<driverId>` — the server's
 * `unitId`, worked out here for a server that predates it.
 *
 * Pure (no React, no network) — the web panel's `src/lib/gps-units.ts`, rule
 * for rule, so both surfaces file, count and name a unit alike.
 */

export type UnitKind = 'tracker' | 'phone';

/** The source filter: every unit, the boxes, or the phones. */
export type UnitSource = 'all' | UnitKind;

/** The battery as a server may send it — a bare percent, or the handset's own report. */
export type UnitBattery =
  | number
  | {
      level?: number | null;
      battery?: number | null;
      percent?: number | null;
      charging?: boolean | null;
    }
  | null;

/** What these rules read from a unit row — the fields both kinds share. */
export type UnitLike = {
  kind?: UnitKind | null;
  unitId?: string | null;
  provider?: string | null;
  registration?: string | null;
  driverId?: string | null;
  driverName?: string | null;
  driverMobile?: string | null;
  motion?: Motion | string | null;
  stale?: boolean | null;
  speedKmph?: number | null;
  ageSec?: number | null;
};

const MOTIONS: readonly string[] = ['moving', 'idling', 'parked', 'not_reporting'];

/** A phone heard from within this long is still placing its lorry — the server's rule. */
export const PHONE_SILENT_SEC = 15 * 60;
/** Faster than this, a phone-placed lorry is moving — the server's rule. */
export const PHONE_MOVING_KMPH = 5;

/** A box or a phone — the row's `kind`, else its `unitId`, else a box (an older server). */
export function unitKind(row: Pick<UnitLike, 'kind' | 'unitId'>): UnitKind {
  if (row.kind === 'phone' || row.kind === 'tracker') {
    return row.kind;
  }
  return row.unitId?.startsWith('phone:') ? 'phone' : 'tracker';
}

/** `tracker:AP31TE6165` or `phone:<driverId>` — what lists, markers and picks are keyed by. */
export function unitIdOf(
  row: Pick<UnitLike, 'kind' | 'unitId' | 'registration' | 'driverId'>,
): string {
  if (row.unitId) {
    return row.unitId;
  }
  if (unitKind(row) === 'phone' && row.driverId) {
    return `phone:${row.driverId}`;
  }
  return `tracker:${row.registration ?? ''}`;
}

/** A unit id taken apart — `null` for anything that is not one. */
export function parseUnitId(
  id: string | null | undefined,
): { kind: UnitKind; key: string } | null {
  const m = /^(tracker|phone):(.+)$/.exec(id ?? '');
  return m ? { kind: m[1] as UnitKind, key: m[2] } : null;
}

/**
 * What a unit is doing.
 *
 * A box: its own verdict, and "No signal" once it has gone quiet. A phone
 * knows no ignition, so it never idles: the server's `motion` when it sends
 * one, else moving above walking pace and silent past a quarter of an hour —
 * the rule the server itself places a phone-tracked lorry by.
 */
export function unitMotionOf(row: UnitLike): Motion {
  if (row.stale) {
    return 'not_reporting';
  }
  const given = row.motion && MOTIONS.includes(row.motion) ? (row.motion as Motion) : null;
  if (unitKind(row) === 'tracker') {
    return given ?? 'not_reporting';
  }
  if (given) {
    return given;
  }
  if (typeof row.ageSec === 'number' && row.ageSec > PHONE_SILENT_SEC) {
    return 'not_reporting';
  }
  return (row.speedKmph ?? 0) >= PHONE_MOVING_KMPH ? 'moving' : 'parked';
}

/**
 * The status in words, where there is room: `Moving`, `Idling · engine on`,
 * `Parked`, and which unit went quiet — `GPS unit not reporting` or
 * `Driver mobile not reporting`.
 */
export function unitMotionLabel(row: UnitLike): string {
  const motion = unitMotionOf(row);
  if (motion === 'not_reporting' && unitKind(row) === 'phone') {
    return 'Driver mobile not reporting';
  }
  return MOTION_TEXT[motion].label;
}

/** `WheelsEye` for `WHEELSEYE`; any other provider in title case. */
export function providerName(provider: string | null | undefined): string {
  const p = (provider ?? '').trim();
  if (!p || p.toUpperCase() === 'WHEELSEYE') {
    return 'WheelsEye';
  }
  return p
    .toLowerCase()
    .split(/[\s_-]+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** The badge's words: `Driver mobile` for a phone, the provider for a box. */
export function unitSourceName(row: Pick<UnitLike, 'kind' | 'unitId' | 'provider'>): string {
  return unitKind(row) === 'phone' ? 'Driver mobile' : providerName(row.provider);
}

/** The unit's name: its lorry's plate, else (a phone off any lorry) the driver's. */
export function unitTitle(row: UnitLike): string {
  if (row.registration) {
    return row.registration;
  }
  if (unitKind(row) === 'phone') {
    return row.driverName?.trim() || 'Driver mobile';
  }
  return 'GPS unit';
}

/** A phone's second line — `Edwin Xaviour · 98480 12345`; null for a box. */
export function unitSubtitle(row: UnitLike): string | null {
  if (unitKind(row) !== 'phone') {
    return null;
  }
  const parts = [row.driverName?.trim() || null, row.driverMobile?.trim() || null].filter(
    Boolean,
  );
  return parts.length ? parts.join(' · ') : null;
}

/** `±12 m`, `±1.2 km` — how far off the fix may be; null without one. */
export function accuracyText(metres: number | null | undefined): string | null {
  if (typeof metres !== 'number' || !Number.isFinite(metres) || metres < 0) {
    return null;
  }
  if (metres >= 1000) {
    return `±${(metres / 1000).toFixed(1)} km`;
  }
  return `±${Math.max(1, Math.round(metres))} m`;
}

/** The handset's battery as a whole percent and whether it is charging; null without one. */
export function unitBattery(
  battery: UnitBattery | undefined,
): { percent: number; charging: boolean } | null {
  if (battery === null || battery === undefined) {
    return null;
  }
  if (typeof battery === 'number') {
    const percent = batteryPercent(battery);
    return percent === null ? null : { percent, charging: false };
  }
  const percent = batteryPercent(battery.level ?? battery.battery ?? battery.percent ?? null);
  return percent === null ? null : { percent, charging: battery.charging === true };
}

/** `62%`, `62% · charging`. */
export function batteryText(battery: UnitBattery | undefined): string | null {
  const b = unitBattery(battery);
  return b ? `${b.percent}%${b.charging ? ' · charging' : ''}` : null;
}

/** `N 0°`, `NE 45°` — which way a unit faces; null without a heading. */
export function headingText(heading: number | null | undefined): string | null {
  if (typeof heading !== 'number' || !Number.isFinite(heading)) {
    return null;
  }
  const deg = ((Math.round(heading) % 360) + 360) % 360;
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return `${points[Math.round(deg / 45) % 8]} ${deg}°`;
}

/** The source filters, in the web panel's order and words. */
export const SOURCE_FILTERS: Array<{ key: UnitSource; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'tracker', label: 'WheelsEye' },
  { key: 'phone', label: 'Driver mobile' },
];

/** How many units each source filter holds. */
export function sourceCounts(rows: readonly UnitLike[]): Record<UnitSource, number> {
  const tally: Record<UnitSource, number> = { all: rows.length, tracker: 0, phone: 0 };
  for (const row of rows) {
    tally[unitKind(row)] += 1;
  }
  return tally;
}

/** Whether a unit is under a source filter. */
export function inSource(row: Pick<UnitLike, 'kind' | 'unitId'>, source: UnitSource): boolean {
  return source === 'all' || unitKind(row) === source;
}

/**
 * Whether a unit answers to what was typed (`@utils/searchNormalise`): any
 * part of its plate, spaces, hyphens and case ignored — the last four digits
 * find both the lorry's WheelsEye unit and its driver's phone — its driver's
 * name, or four or more digits of their mobile ("98480", "+91 98480 …").
 */
export function unitMatchesQuery(row: UnitLike, query: string): boolean {
  if (!query.trim()) {
    return true;
  }
  return (
    plateMatches(row.registration, query) ||
    nameMatches(row.driverName, query) ||
    mobileMatches(row.driverMobile, query)
  );
}

/**
 * The query to highlight a phone's "driver · mobile" line with — only when the
 * name or the mobile is what matched, so a plate's digits are not lit up in a
 * phone number by chance. A mobile is lit by its own digits, `+91` left out.
 */
export function subtitleQuery(row: UnitLike, query: string): string {
  if (nameMatches(row.driverName, query)) {
    return query;
  }
  return mobileMatches(row.driverMobile, query) ? mobileDigits(query) : '';
}

/**
 * The lorry's other units — its WheelsEye box for a phone, the phone (or the
 * phones of two drivers) on it for a box — matched on the plate, the box first.
 */
export function twinUnits<T extends UnitLike>(rows: readonly T[], row: T): T[] {
  const plate = squash(row.registration);
  if (!plate) {
    return [];
  }
  const self = unitIdOf(row);
  return rows
    .filter(other => unitIdOf(other) !== self && squash(other.registration) === plate)
    .sort((a, b) => (unitKind(a) === unitKind(b) ? 0 : unitKind(a) === 'tracker' ? -1 : 1));
}

/**
 * "Switch to …" on a lorry's card: `WheelsEye`, `Driver mobile` — with the
 * driver's name once the lorry carries more than one phone.
 */
export function switchLabel<T extends UnitLike>(twin: T, twins: readonly T[]): string {
  const phones = twins.filter(t => unitKind(t) === 'phone').length;
  const name = twin.driverName?.trim();
  return unitKind(twin) === 'phone' && phones > 1 && name
    ? `Switch to Driver mobile · ${name}`
    : `Switch to ${unitSourceName(twin)}`;
}

/**
 * The trails query's say on whose trails to read: every unit (`phones=1` adds
 * the drivers' phones to the boxes), or one — a box by `registration` (as an
 * older server reads it), a phone by `units=<unit id>`, which picks exactly it.
 */
export function unitTrailsParams(unitId: string | null | undefined): Record<string, string> {
  const unit = parseUnitId(unitId);
  if (!unit) {
    return { phones: '1' };
  }
  return unit.kind === 'tracker'
    ? { registration: unit.key }
    : { units: unitId as string };
}

/* ================================================================ the picker */

/**
 * One unit the replay can play alone: a lorry's WheelsEye box, or a driver's
 * phone — named by its plate (or, a phone off any lorry, its driver), with the
 * driver and mobile beside a phone. The web panel's `UnitOption`.
 */
export type UnitOption = {
  /** `tracker:<PLATE>` / `phone:<driverId>`. */
  id: string;
  kind: UnitKind;
  /** The plate, or the driver's name for a phone with no lorry. */
  title: string;
  /** A phone's `Driver mobile · Edwin Xaviour · 98480 12345`. */
  subtitle?: string | null;
  registration?: string | null;
  driverName?: string | null;
  driverMobile?: string | null;
};

/** A unit row (or a trail) as a picker option. */
export function unitOptionOf(row: UnitLike): UnitOption {
  const phone = unitKind(row) === 'phone';
  return {
    id: unitIdOf(row),
    kind: unitKind(row),
    title: unitTitle(row),
    subtitle: phone
      ? ['Driver mobile', row.registration ? unitSubtitle(row) : row.driverMobile]
          .filter(Boolean)
          .join(' · ')
      : null,
    registration: row.registration ?? null,
    driverName: row.driverName ?? null,
    driverMobile: row.driverMobile ?? null,
  };
}

/**
 * Every unit to pick from, once each, in the picker's order: by plate (a
 * lorry's box before its phone), then the phones with no lorry by driver. A
 * picked unit the lists do not hold (yet) is kept, named from its id.
 */
export function unitOptions(
  groups: ReadonlyArray<readonly UnitOption[]>,
  picked?: string | null,
): UnitOption[] {
  const all = new Map<string, UnitOption>();
  for (const group of groups) {
    for (const option of group) {
      if (!all.has(option.id)) {
        all.set(option.id, option);
      }
    }
  }
  const unit = parseUnitId(picked);
  if (picked && unit && !all.has(picked)) {
    all.set(picked, {
      id: picked,
      kind: unit.kind,
      title: unit.kind === 'tracker' ? unit.key : 'Driver mobile',
      registration: unit.kind === 'tracker' ? unit.key : null,
    });
  }
  return [...all.values()].sort(
    (a, b) =>
      Number(!a.registration) - Number(!b.registration) ||
      a.title.localeCompare(b.title) ||
      (a.kind === b.kind ? 0 : a.kind === 'tracker' ? -1 : 1),
  );
}

/**
 * The units matching what was typed, best first: plates that start with it,
 * then plates that contain it (`matchPlates`), then a driver's name or mobile
 * number — so "6165", "edwin" and "98480" all find their unit.
 */
export function matchUnits(units: readonly UnitOption[], query: string): UnitOption[] {
  if (!query.trim()) {
    return [...units];
  }
  const byPlate = matchPlates(
    units.map(u => u.registration ?? ''),
    query,
  );
  const rank = new Map<string, number>();
  byPlate.forEach((plate, i) => {
    if (plate && !rank.has(plate)) {
      rank.set(plate, i);
    }
  });
  const plated = units
    .filter(u => u.registration && rank.has(u.registration))
    .sort((a, b) => (rank.get(a.registration!) ?? 0) - (rank.get(b.registration!) ?? 0));
  const seen = new Set(plated.map(u => u.id));
  return [...plated, ...units.filter(u => !seen.has(u.id) && unitMatchesQuery(u, query))];
}

/** A unit's name in a sentence: its plate (· Driver mobile for a phone on a lorry), or its driver. */
export function unitOptionName(option: UnitOption | null | undefined, fallback = ''): string {
  if (!option) {
    return fallback;
  }
  return option.kind === 'phone' && option.registration
    ? `${option.title} · Driver mobile`
    : option.title;
}

/** A unit named in a file: its plate, or `phone-<driver>` — letters, digits and dashes. */
export function unitFileTag(
  option: UnitOption | null | undefined,
  unitId: string | null | undefined,
): string | null {
  if (!unitId) {
    return null;
  }
  const base = option
    ? option.kind === 'phone'
      ? `phone-${option.title}`
      : option.title
    : unitId;
  return base.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || null;
}
