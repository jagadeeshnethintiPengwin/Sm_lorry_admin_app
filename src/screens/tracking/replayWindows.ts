/**
 * The Replay view's time windows: the presets, a custom range, and what
 * follows from them — the query the trails endpoint takes, whether the view
 * keeps refreshing, a sensible replay speed, and the labels.
 *
 * Pure (no React, no network), so the rules can be tested on their own
 * (`__tests__/replayWindows.test.ts`) — and they are the web panel's:
 * `sm-lorry-admin-web/src/lib/replay-windows.ts` is its twin, so both surfaces
 * offer the same windows, speeds and wording. Days and clock times are India
 * time (IST) whatever the phone's own zone: the office's "today" is India's.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
/** India is UTC+05:30 all year — no daylight saving to allow for. */
export const IST_OFFSET_MS = 330 * MINUTE_MS;

/** The longest range the server replays — and the longest preset. */
export const MAX_RANGE_MS = 7 * DAY_MS;
/** How long the server keeps readings; nothing older can be replayed. */
export const HISTORY_DAYS = 180;
/**
 * An end a minute or two past "now" is the clock ticking over while the
 * office was picking, not a mistake — it is quietly brought back to now.
 */
const FUTURE_SLACK_MS = 2 * MINUTE_MS;

/* ================================================================ presets */

export type ReplayPresetKey =
  | '1h'
  | '3h'
  | '6h'
  | '12h'
  | '24h'
  | 'today'
  | 'yesterday'
  | '3d'
  | '7d';

export type ReplayPreset = {
  key: ReplayPresetKey;
  /** The chip's words. */
  label: string;
  /** The compact chip (`3h`) where room is short. */
  short: string;
  /** Said in full — headings and screen readers. */
  title: string;
  /** A rolling "last N minutes"; absent for a calendar day. */
  minutes?: number;
};

export const REPLAY_PRESETS: readonly ReplayPreset[] = [
  { key: '1h', label: 'Last hour', short: '1h', title: 'Last hour', minutes: 60 },
  { key: '3h', label: '3 hours', short: '3h', title: 'Last 3 hours', minutes: 3 * 60 },
  { key: '6h', label: '6 hours', short: '6h', title: 'Last 6 hours', minutes: 6 * 60 },
  { key: '12h', label: '12 hours', short: '12h', title: 'Last 12 hours', minutes: 12 * 60 },
  { key: '24h', label: '24 hours', short: '24h', title: 'Last 24 hours', minutes: 24 * 60 },
  { key: 'today', label: 'Today', short: 'Today', title: 'Today' },
  { key: 'yesterday', label: 'Yesterday', short: 'Yesterday', title: 'Yesterday' },
  { key: '3d', label: 'Last 3 days', short: '3d', title: 'Last 3 days', minutes: 3 * 24 * 60 },
  { key: '7d', label: 'Last 7 days', short: '7d', title: 'Last 7 days', minutes: 7 * 24 * 60 },
];

/** What the replay shows: a preset, or a range the office picked (epoch ms). */
export type ReplayWindow =
  | { kind: 'preset'; key: ReplayPresetKey }
  | { kind: 'custom'; from: number; to: number };

export const DEFAULT_WINDOW: ReplayWindow = { kind: 'preset', key: '1h' };

export function presetOf(key: ReplayPresetKey): ReplayPreset {
  return REPLAY_PRESETS.find(p => p.key === key) ?? REPLAY_PRESETS[0];
}

/** `Last 6 hours`, `Yesterday`, `Custom range`. */
export function windowTitle(window: ReplayWindow): string {
  return window.kind === 'preset' ? presetOf(window.key).title : 'Custom range';
}

/* ================================================================ days */

/** The IST midnight that opens the day holding `t`. */
export function istDayStart(t: number): number {
  return Math.floor((t + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/** `t` rounded down to its minute — what a minute-precision picker can show. */
export function floorMinute(t: number): number {
  return Math.floor(t / MINUTE_MS) * MINUTE_MS;
}

/** The stretch a window covers as of `now`, in epoch ms. */
export function windowSpan(window: ReplayWindow, now: number): { from: number; to: number } {
  if (window.kind === 'custom') {
    return { from: window.from, to: Math.min(window.to, now) };
  }
  const preset = presetOf(window.key);
  if (preset.minutes) {
    return { from: now - preset.minutes * MINUTE_MS, to: now };
  }
  const today = istDayStart(now);
  return window.key === 'yesterday' ? { from: today - DAY_MS, to: today } : { from: today, to: now };
}

/**
 * Whether the window moves with the clock — the last N minutes, or today so
 * far. Only those are worth re-reading; yesterday and a picked range are done.
 */
export function isLive(window: ReplayWindow): boolean {
  return window.kind === 'preset' && (Boolean(presetOf(window.key).minutes) || window.key === 'today');
}

/**
 * How often to re-read the trails, or null for a fixed past range. A long
 * window gains little from a fresh minute, and each read of a week is heavy.
 */
export function refreshInterval(window: ReplayWindow, now: number): number | null {
  if (!isLive(window)) {
    return null;
  }
  const { from, to } = windowSpan(window, now);
  return to - from > DAY_MS ? 5 * MINUTE_MS : MINUTE_MS;
}

/**
 * The query for `GET vehicles/trackers/trails`.
 *
 * Rolling presets ask for `minutes`; a day or a picked range for `from`/`to`.
 * Today sends only its start — the server's "now" ends it, so a computer
 * whose clock runs slow still sees the latest minute.
 */
export function trailsParams(
  window: ReplayWindow,
  now: number,
  registration?: string | null,
): Record<string, string> {
  const params: Record<string, string> = {};
  const preset = window.kind === 'preset' ? presetOf(window.key) : null;
  if (preset?.minutes) {
    params.minutes = String(preset.minutes);
  } else {
    const { from, to } = windowSpan(window, now);
    params.from = new Date(from).toISOString();
    if (preset?.key !== 'today') {
      params.to = new Date(to).toISOString();
    }
  }
  if (registration) {
    params.registration = registration;
  }
  return params;
}

/** A stable identity for "this window, this lorry" — what loaded data is keyed by. */
export function windowKey(window: ReplayWindow, registration?: string | null): string {
  const base = window.kind === 'preset' ? window.key : `${window.from}-${window.to}`;
  return registration === undefined ? base : `${base}|${registration ?? 'all'}`;
}

/* ================================================================ custom range */

export type RangeProblem = { field: 'from' | 'to'; message: string };

/**
 * Why a picked range cannot be replayed, or null when it can. The same limits
 * the server enforces (and in its words where it has them), checked first so
 * the office is told beside the field instead of after a round trip.
 */
export function checkRange(from: number, to: number, now: number): RangeProblem | null {
  if (!Number.isFinite(from)) {
    return { field: 'from', message: 'Pick a valid start time' };
  }
  if (!Number.isFinite(to)) {
    return { field: 'to', message: 'Pick a valid end time' };
  }
  if (from >= now) {
    return { field: 'from', message: 'The start can’t be in the future' };
  }
  if (to > now + FUTURE_SLACK_MS) {
    return { field: 'to', message: 'The end can’t be in the future' };
  }
  const end = Math.min(to, now);
  if (from >= end) {
    return { field: 'to', message: 'The end must be after the start' };
  }
  if (end - from > MAX_RANGE_MS) {
    return { field: 'to', message: 'Pick a range of 7 days or less' };
  }
  if (from < now - HISTORY_DAYS * DAY_MS) {
    return { field: 'from', message: `Readings are kept for ${HISTORY_DAYS} days — pick a later start` };
  }
  return null;
}

/** A checked range as the window to show — the end brought back to now. */
export function customWindow(from: number, to: number, now: number): ReplayWindow {
  return { kind: 'custom', from, to: Math.min(to, now) };
}

/**
 * The window for one India-time day (`YYYY-MM-DD`) — "Today" or "Yesterday"
 * for those, the whole day as a picked range otherwise. For "Play route"
 * from a GPS unit's route history. A day that cannot be read, is in the
 * future or is past the kept history falls back to the default window.
 */
export function dayWindow(day: string, now: number): ReplayWindow {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) {
    return DEFAULT_WINDOW;
  }
  const from = Date.UTC(+m[1], +m[2] - 1, +m[3]) - IST_OFFSET_MS;
  const today = istDayStart(now);
  if (!Number.isFinite(from) || from > today || from < now - HISTORY_DAYS * DAY_MS) {
    return DEFAULT_WINDOW;
  }
  if (from === today) {
    return { kind: 'preset', key: 'today' };
  }
  if (from === today - DAY_MS) {
    return { kind: 'preset', key: 'yesterday' };
  }
  return { kind: 'custom', from, to: Math.min(from + DAY_MS, now) };
}

/**
 * Where the custom pickers start: the range on show, to the minute — so
 * "Custom…" from "Last 6 hours" opens on those six hours, ready to nudge.
 */
export function customDraft(window: ReplayWindow, now: number): { from: number; to: number } {
  if (window.kind === 'custom') {
    return { from: window.from, to: window.to };
  }
  const { from, to } = windowSpan(window, now);
  return { from: Math.ceil(from / MINUTE_MS) * MINUTE_MS, to: floorMinute(to) };
}

/* ================================================================ speed */

/** How many real seconds pass per second on screen. */
export const REPLAY_SPEEDS: readonly number[] = [30, 60, 120, 300, 600, 1800, 3600];

/** A whole window should play through in about a minute and a half. */
const TARGET_PLAY_SECONDS = 90;

/**
 * The speed a window opens at: the slowest that plays it all in about 90
 * seconds — 60× for an hour, 1800× for a day — and the fastest for a week, so
 * seven days take under three minutes rather than hours.
 */
export function defaultSpeed(spanMs: number): number {
  const seconds = Math.max(0, spanMs) / 1000;
  return (
    REPLAY_SPEEDS.find(speed => seconds / speed <= TARGET_PLAY_SECONDS) ??
    REPLAY_SPEEDS[REPLAY_SPEEDS.length - 1]
  );
}

/** How many speeds the player offers at once — what fits a phone's card. */
const SPEED_CHOICES = 4;

/**
 * The four speeds worth offering for a window: one slower than its default
 * and the next ones up — 30–300× for an hour, 300–3600× for a week (a week
 * at 30× would take almost six hours). When a speed already picked falls
 * outside them, the four slide to include it, so the lit chip never vanishes.
 */
export function speedOptions(spanMs: number, current?: number): number[] {
  const anchor =
    current !== undefined && REPLAY_SPEEDS.includes(current) ? current : defaultSpeed(spanMs);
  const fallback = REPLAY_SPEEDS.indexOf(defaultSpeed(spanMs));
  const at = REPLAY_SPEEDS.indexOf(anchor);
  const window = (i: number) => {
    const from = Math.min(Math.max(0, i - 1), REPLAY_SPEEDS.length - SPEED_CHOICES);
    return REPLAY_SPEEDS.slice(from, from + SPEED_CHOICES);
  };
  const around = window(fallback);
  return around.includes(anchor) ? around : window(at);
}

/** How long the whole window takes to play at `speed` — `1 min 12 s`. */
export function playTime(spanMs: number, speed: number): string {
  const seconds = Math.round(Math.max(0, spanMs) / 1000 / Math.max(1, speed));
  if (seconds < 60) {
    return `${seconds} s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds % 60;
    return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
  }
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}

/** A span in words — `20 h 30 min`, `2 days 4 h`. */
export function spanLabel(spanMs: number): string {
  const minutes = Math.round(Math.max(0, spanMs) / MINUTE_MS);
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const mins = minutes % 60;
  const parts = [
    days ? `${days} ${days === 1 ? 'day' : 'days'}` : null,
    hours ? `${hours} h` : null,
    mins && !days ? `${mins} min` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : '0 min';
}

/* ================================================================ labels */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number): string => String(n).padStart(2, '0');

/** The IST calendar and clock fields of `t`. */
function istParts(t: number): { y: number; mo: number; d: number; h: number; mi: number } {
  const x = new Date(t + IST_OFFSET_MS);
  return {
    y: x.getUTCFullYear(),
    mo: x.getUTCMonth(),
    d: x.getUTCDate(),
    h: x.getUTCHours(),
    mi: x.getUTCMinutes(),
  };
}

/** `2:30 pm` in India time. */
export function istTime(t: number): string {
  const { h, mi } = istParts(t);
  return `${h % 12 || 12}:${pad(mi)} ${h < 12 ? 'am' : 'pm'}`;
}

/** `29 Sep` in India time — with the year when it is not `now`'s. */
export function istDate(t: number, now?: number): string {
  const { y, mo, d } = istParts(t);
  const year = now !== undefined && istParts(now).y !== y ? ` ${y}` : '';
  return `${d} ${MONTHS[mo]}${year}`;
}

/** `29 Sep, 2:30 pm`. */
export function istStamp(t: number, now?: number): string {
  return `${istDate(t, now)}, ${istTime(t)}`;
}

/**
 * The range on show, said plainly: `29 Sep, 2:00 pm → 30 Sep, 10:30 am`;
 * `30 Sep, 4:30 am → now` while it is live; `29 Sep · whole day` for a day.
 */
export function rangeLabel(from: number, to: number, now: number, live: boolean): string {
  if (!live && to - from === DAY_MS && from === istDayStart(from)) {
    return `${istDate(from, now)} · whole day`;
  }
  const start = istStamp(from, now);
  if (live) {
    return `${start} → now`;
  }
  return `${start} → ${istDayStart(from) === istDayStart(to) ? istTime(to) : istStamp(to, now)}`;
}

/** A picked range, short enough for a chip: `29 Sep, 2:00–6:30 pm` or `27 Sep – 30 Sep`. */
export function shortRangeLabel(from: number, to: number, now?: number): string {
  if (istDayStart(from) === istDayStart(to)) {
    return `${istDate(from, now)}, ${istTime(from)}–${istTime(to)}`;
  }
  return `${istDate(from, now)} – ${istDate(to, now)}`;
}

/**
 * A moment on the scrubber: the clock alone for a stretch of today, the date
 * too once the range runs over midnight or lies on another day.
 */
export function clockLabel(t: number, from: number, to: number, now: number): string {
  const oneDay = istDayStart(from) === istDayStart(to) && istDayStart(to) === istDayStart(now);
  return oneDay ? istTime(t) : istStamp(t, now);
}

/* ================================================================ inputs */

/** `t` as a `<input type="datetime-local">` value, in India time. */
export function toIstInput(t: number): string {
  const { y, mo, d, h, mi } = istParts(t);
  return `${y}-${pad(mo + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}`;
}

/** A `datetime-local` value read as India time; NaN when it is not a full date and time. */
export function fromIstInput(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) {
    return Number.NaN;
  }
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - IST_OFFSET_MS;
}

/** `value` moved to the IST calendar day of `picked`, keeping its clock time. */
export function withIstDate(value: number, picked: number): number {
  const day = istParts(picked);
  const clock = istParts(value);
  return Date.UTC(day.y, day.mo, day.d, clock.h, clock.mi) - IST_OFFSET_MS;
}

/** `value` moved to the IST clock time of `picked`, keeping its day. */
export function withIstTime(value: number, picked: number): number {
  const day = istParts(value);
  const clock = istParts(picked);
  return Date.UTC(day.y, day.mo, day.d, clock.h, clock.mi) - IST_OFFSET_MS;
}

/* ================================================================ files */

/**
 * The window in a download's name: `360min` for a rolling preset (the name
 * the panel always used), `today`, the day for yesterday, and both ends of a
 * picked range — then the lorry when only one is shown.
 */
export function replayFileTag(
  window: ReplayWindow,
  now: number,
  registration?: string | null,
): string {
  const day = (t: number) => toIstInput(t).slice(0, 10);
  const stamp = (t: number) => toIstInput(t).replace(':', '');
  let tag: string;
  if (window.kind === 'custom') {
    tag = `${stamp(window.from)}-to-${stamp(Math.min(window.to, now))}`;
  } else {
    const preset = presetOf(window.key);
    tag = preset.minutes
      ? `${preset.minutes}min`
      : window.key === 'today'
        ? `today-${day(now)}`
        : day(windowSpan(window, now).from);
  }
  return registration ? `${tag}-${registration}` : tag;
}
