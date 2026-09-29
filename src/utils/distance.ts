import type { TripDistance } from '@services/fleet.service';

/**
 * Trip distances — read one way and written one way, on every screen.
 *
 * Each screen used to work these out for itself from the trip's flat
 * `distanceKm` / `coveredKm`: one rounded to whole kilometres, one printed the
 * raw float, one took the percent from the server and the kilometres from the
 * trip record, and the report fell back to the booking's figure, which is
 * never filled in. So the same trip read `128 / 620 KM` on one screen and
 * `127.64 / 620 KM` on the next, and `KM LEFT` could disagree with `% done`.
 *
 * The server now owns the numbers (`distance` on the trip detail, the tracking
 * read and the live board). `distanceOf` picks that summary up — or builds the
 * same shape from the legacy fields for a response that predates it — and the
 * formatters below are the only way a kilometre figure or an arrival reaches
 * the screen.
 */

export type { TripDistance };
export type DistanceStage = TripDistance['stage'];

/**
 * Anything that may carry a trip's distance: a trip record, a tracking read,
 * a live-board row. Every field is optional and unchecked — they are read
 * defensively below.
 */
export type DistanceSource = {
  distance?: unknown;
  distanceKm?: unknown;
  coveredKm?: unknown;
  progress?: unknown;
  status?: unknown;
  deliveredAt?: unknown;
};

const STAGES: readonly DistanceStage[] = [
  'scheduled',
  'to-pickup',
  'on-the-way',
  'arriving',
  'delivered',
];

/** Within this of the drop, a moving lorry is "arriving" — the server's rule. */
const ARRIVING_KM = 0.5;

/** A finite number, or null — `'12'` and `12` both read; `NaN`, `''` do not. */
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const round1 = (km: number) => Math.round(km * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function isSummary(value: unknown): value is Partial<TripDistance> {
  return (
    typeof value === 'object' &&
    value !== null &&
    ('plannedKm' in value || 'coveredKm' in value || 'percent' in value)
  );
}

function validIso(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** The server's summary, trusted but not blindly: every figure is re-checked. */
function fromSummary(d: Partial<TripDistance>): TripDistance {
  const planned = num(d.plannedKm);
  const plannedKm = planned !== null && planned > 0 ? planned : null;
  const coveredKm = Math.max(0, num(d.coveredKm) ?? 0);
  const stage: DistanceStage = STAGES.includes(d.stage as DistanceStage)
    ? (d.stage as DistanceStage)
    : 'scheduled';
  const delivered = stage === 'delivered';

  const sentRemaining = num(d.remainingKm);
  const remainingKm =
    plannedKm === null
      ? null
      : delivered
        ? 0
        : Math.max(0, sentRemaining ?? round1(plannedKm - coveredKm));

  const sentPercent = num(d.percent);
  const percent = delivered
    ? 100
    : clamp(
        Math.round(
          sentPercent ?? (plannedKm ? (coveredKm / plannedKm) * 100 : 0),
        ),
        0,
        99,
      );

  const etaMinutes = num(d.etaMinutes);
  const paceKph = num(d.paceKph);
  return {
    plannedKm,
    plannedEstimated: plannedKm !== null && d.plannedEstimated === true,
    coveredKm,
    remainingKm,
    percent,
    etaAt: delivered ? null : validIso(d.etaAt),
    etaMinutes: delivered || etaMinutes === null || etaMinutes < 0 ? null : etaMinutes,
    paceKph: paceKph !== null && paceKph > 0 ? paceKph : null,
    stage,
  };
}

/**
 * The same shape from the flat fields a response sent before `distance`.
 *
 * Only the trip's own `distanceKm` counts as planned — it is the road distance
 * set at approval. A booking's `distanceKm` is never filled in and is not read.
 * No ETA: the flat fields carry nothing to base one on.
 */
function fromLegacy(t: DistanceSource): TripDistance {
  const status = String(t.status ?? '').toUpperCase();
  const delivered =
    Boolean(t.deliveredAt) || status === 'DELIVERED' || status === 'COMPLETED';
  const planned = num(t.distanceKm);
  const plannedKm = planned !== null && planned > 0 ? round1(planned) : null;
  const coveredKm = round1(Math.max(0, num(t.coveredKm) ?? 0));
  const remainingKm =
    plannedKm === null ? null : delivered ? 0 : round1(Math.max(0, plannedKm - coveredKm));

  const legacyPercent = num(t.progress);
  const percent = delivered
    ? 100
    : clamp(
        Math.round(
          plannedKm
            ? (coveredKm / plannedKm) * 100
            : (legacyPercent ?? 0),
        ),
        0,
        99,
      );

  const stage: DistanceStage = delivered
    ? 'delivered'
    : status === 'IN_TRANSIT'
      ? remainingKm !== null && remainingKm <= ARRIVING_KM
        ? 'arriving'
        : 'on-the-way'
      : 'scheduled';

  return {
    plannedKm,
    plannedEstimated: false,
    coveredKm,
    remainingKm,
    percent,
    etaAt: null,
    etaMinutes: null,
    paceKph: null,
    stage,
  };
}

/**
 * A trip's distance picture, from whichever reads a screen has.
 *
 * Pass the sources best first — say the tracking read, then the trip record,
 * then the live-board row. The first that carries the server's `distance`
 * summary wins; if none does, it is built from the first source's legacy flat
 * fields. Never throws: no source at all reads as nothing planned, 0 covered.
 */
export function distanceOf(
  ...sources: Array<DistanceSource | null | undefined>
): TripDistance {
  const present = sources.filter((s): s is DistanceSource => s != null);
  const withSummary = present.find(s => isSummary(s.distance));
  if (withSummary) {
    return fromSummary(withSummary.distance as Partial<TripDistance>);
  }
  return fromLegacy(present[0] ?? {});
}

/* ------------------------------------------------------------ formatting */

/** `1234567` → `12,34,567` — Indian grouping, without leaning on `Intl`. */
function groupIndian(whole: number): string {
  const digits = String(Math.round(whole));
  if (digits.length <= 3) {
    return digits;
  }
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${head},${digits.slice(-3)}`;
}

/**
 * A distance for people: `12.5 km`, `8 km`, `1,234 km`, `≈ 45 km`, or `—`.
 *
 * Under 100 km one decimal, dropped when it is `.0`; from 100 km whole
 * kilometres with Indian grouping — nobody on a 600 km run needs the tenth.
 * `approx` marks a figure resting on a straight-line estimate. `unit: false`
 * leaves off ` km`, for a tile whose label already says it.
 */
export function formatKm(
  km: number | null | undefined,
  { approx = false, unit = true }: { approx?: boolean; unit?: boolean } = {},
): string {
  const value = num(km);
  if (value === null) {
    return '—';
  }
  const v = Math.max(0, value);
  const tenth = round1(v);
  const text =
    tenth < 100
      ? Number.isInteger(tenth)
        ? String(tenth)
        : tenth.toFixed(1)
      : groupIndian(v);
  return `${approx ? '≈ ' : ''}${text}${unit ? ' km' : ''}`;
}

/**
 * Covered against planned — `128 / 620 km`, `12.5 / ≈ 45 km` — or
 * `12.5 km covered` when there is no planned figure to set it against.
 */
export function kmProgress(d: TripDistance): string {
  if (d.plannedKm === null) {
    return `${formatKm(d.coveredKm)} covered`;
  }
  return `${formatKm(d.coveredKm, { unit: false })} / ${formatKm(d.plannedKm, {
    approx: d.plannedEstimated,
  })}`;
}

/** Kilometres left, marked `≈` when the plan behind them is an estimate. */
export const formatRemaining = (d: TripDistance, unit = true): string =>
  formatKm(d.remainingKm, { approx: d.plannedEstimated, unit });

/** Planned kilometres, marked `≈` when they are an estimate. */
export const formatPlanned = (d: TripDistance, unit = true): string =>
  formatKm(d.plannedKm, { approx: d.plannedEstimated, unit });

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const FIVE_MINUTES = 5 * 60 * 1000;

/** `4:30 PM` — local time, spelt the same on every device. */
function clock12(at: Date): string {
  const hours = at.getHours();
  const minutes = String(at.getMinutes()).padStart(2, '0');
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

const startOfDay = (at: Date) =>
  new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();

/**
 * When the lorry should arrive, as a sentence: `Arrives ~4:30 PM`,
 * `Arrives tomorrow ~9:10 AM`, `Arrives Tue ~10:15 AM`, `Arrives 12 Oct ~8:00 AM`.
 *
 * Rounded to five minutes — it is an estimate, the `~` says so, and a figure
 * that ticks by a minute on every poll reads as more precise than it is.
 * Null without a readable time.
 */
export function formatEta(
  etaAt: string | number | Date | null | undefined,
  now: Date = new Date(),
): string | null {
  if (etaAt === null || etaAt === undefined || etaAt === '') {
    return null;
  }
  const raw = new Date(etaAt).getTime();
  if (Number.isNaN(raw)) {
    return null;
  }
  const at = new Date(Math.round(raw / FIVE_MINUTES) * FIVE_MINUTES);
  const days = Math.round((startOfDay(at) - startOfDay(now)) / 86_400_000);
  const time = `~${clock12(at)}`;
  if (days <= 0) {
    return `Arrives ${time}`;
  }
  if (days === 1) {
    return `Arrives tomorrow ${time}`;
  }
  if (days < 7) {
    return `Arrives ${WEEKDAYS[at.getDay()]} ${time}`;
  }
  return `Arrives ${at.getDate()} ${MONTHS[at.getMonth()]} ${time}`;
}

/** `45 m`, `2 h`, `2 h 10 m`, `1 d 6 h` — or `—` without a figure. */
export function durationLabel(minutes: number | null | undefined): string {
  const value = num(minutes);
  if (value === null || value < 0) {
    return '—';
  }
  const total = Math.round(value);
  if (total < 60) {
    return `${total} m`;
  }
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours < 24) {
    return rest ? `${hours} h ${rest} m` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const leftover = hours % 24;
  return leftover ? `${days} d ${leftover} h` : `${days} d`;
}

/**
 * The arrival line for a trip on the road: `Arrives ~4:30 PM · in 2 h 10 m`,
 * `Arriving at the drop`, or null when there is nothing honest to say (not
 * started, delivered, or no ETA to go on).
 */
export function arrivalLabel(d: TripDistance, now: Date = new Date()): string | null {
  if (d.stage === 'delivered' || d.stage === 'scheduled') {
    return null;
  }
  if (d.stage === 'arriving') {
    return 'Arriving at the drop';
  }
  if (d.stage === 'to-pickup') {
    // Started but not loaded: no arrival at the drop to promise yet.
    return 'On the way to pickup';
  }
  const eta = formatEta(d.etaAt, now);
  if (!eta) {
    return null;
  }
  return d.etaMinutes !== null ? `${eta} · in ${durationLabel(d.etaMinutes)}` : eta;
}
