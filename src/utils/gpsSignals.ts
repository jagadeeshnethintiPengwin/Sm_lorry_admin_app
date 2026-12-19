/**
 * GPS signals — every fix a driver's phone (or a lorry's GPS unit) sent, the
 * heartbeats the phone sent when it had no fix to give, and the holes of more
 * than five minutes between them — read defensively and put into words.
 *
 * Shared word for word with the web panel's `lib/gps-signals.ts`: the same
 * chips ("Last signal 2 min ago", "5-min coverage 86%"), the same gap line
 * ("No signal 20:09 → 21:30 · 1 h 21 min"), the same colours. Pure — no
 * React, no network, no clock (callers pass `now`) and no `Intl` time zones
 * (Hermes does not reliably carry them): India time is worked out by hand.
 *
 * Reads:
 *   GET drivers/:id/signals?date=YYYY-MM-DD   one India-time day
 *   GET trips/:id/signals                     the trip's window
 *   GET …/route-history → `signals: { points, gaps }`, for the map
 */

/* ================================================================ rules */

/** A silence longer than this is a gap — the office's "every five minutes". */
export const GAP_MINUTES = 5;
/** Coverage is counted in slots this long: a slot with a fix is covered. */
export const SLOT_MINUTES = 5;
/** A fix that reached the server this long after it was taken drew late. */
export const LATE_SECONDS = 120;
/** A fix this unsure of itself is drawn with a ring. */
export const WIDE_ACCURACY_M = 100;
/** How often an open panel, or the live card's line, is re-read. */
export const SIGNALS_REFRESH_MS = 60_000;
/** Rows per page of the signal log. */
export const LOG_PAGE_SIZE = 50;
/** Where "Show GPS points" is remembered, per signed-in user. */
export const SHOW_POINTS_KEY = 'smt.routeHistory.gpsPoints';
export const showPointsKey = (userId: string | null | undefined): string =>
  `${SHOW_POINTS_KEY}:${userId || 'anon'}`;

/** The driver's phone is navy, the lorry's GPS unit teal, a hole red. */
export const PHONE_NAVY = '#0d2647';
export const UNIT_TEAL = '#0d9488';
export const SIM_AMBER = '#d97706';
export const NO_SIGNAL_RED = '#dc2626';

/* ================================================================ shapes */

export type SignalSource = 'native' | 'app' | 'gps' | 'sim';
export type SignalMode = 'trip' | 'duty';
export type HeartbeatReason = 'no-fix' | 'gps-off' | 'permission';
export type SignalSpot = { lat: number; lng: number };

export type SignalPoint = {
  /** When the fix was taken. */
  at: string;
  /** When it reached the server — later than `at` for a replayed or late fix. */
  receivedAt: string | null;
  lat: number;
  lng: number;
  accuracyM: number | null;
  speedKph: number | null;
  source: SignalSource;
  mode: SignalMode | null;
  tripId: string | null;
  reference: string | null;
  /** Queued on the phone while it was offline and sent afterwards. */
  replay: boolean;
  delaySec: number | null;
};

export type SignalHeartbeat = {
  at: string;
  reason: HeartbeatReason;
  lastFixAt: string | null;
};

export type SignalGap = {
  from: string;
  to: string;
  minutes: number;
  /** The last fix before the silence and the first after it, when known. */
  fromPoint: SignalSpot | null;
  toPoint: SignalSpot | null;
};

export type SignalSummary = {
  points: number;
  heartbeats: number;
  firstAt: string | null;
  lastAt: string | null;
  /** The newest fix or heartbeat. */
  lastSignalAt: string | null;
  longestGapMinutes: number;
  /** 0–100, or null when no slot was due yet. */
  coveragePct: number | null;
  expectedSlots: number;
  coveredSlots: number;
};

export type Signals = {
  from: string | null;
  to: string | null;
  /** Oldest first. */
  points: SignalPoint[];
  /** Oldest first. */
  heartbeats: SignalHeartbeat[];
  /** Oldest first. */
  gaps: SignalGap[];
  summary: SignalSummary;
};

/** A dot on a route-history map — the history read carries fewer fields. */
export type MapSignalPoint = SignalSpot & {
  at: string;
  accuracyM: number | null;
  source: SignalSource;
  speedKph?: number | null;
  delaySec?: number | null;
  replay?: boolean;
};

export type MapSignals = { points: MapSignalPoint[]; gaps: SignalGap[] };

/* ================================================================ reading */

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toNumber = (value: unknown): number | null => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

const toText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const toInstant = (value: unknown): string | null => {
  const text = toText(value);
  return text && Number.isFinite(Date.parse(text)) ? text : null;
};

const toSpot = (lat: unknown, lng: unknown): SignalSpot | null => {
  const a = toNumber(lat);
  const b = toNumber(lng);
  if (a === null || b === null || Math.abs(a) > 90 || Math.abs(b) > 180) {
    return null;
  }
  // 0,0 is the Gulf of Guinea — a reading with no fix, not a lorry.
  return a === 0 && b === 0 ? null : { lat: a, lng: b };
};

const spotOf = (value: unknown): SignalSpot | null =>
  isObject(value) ? toSpot(value.lat, value.lng) : null;

const toSource = (value: unknown): SignalSource =>
  value === 'native' || value === 'gps' || value === 'app' || value === 'sim'
    ? value
    : 'app';

const ms = (iso: string) => Date.parse(iso);
const byAt = (a: { at: string }, b: { at: string }) => ms(a.at) - ms(b.at);

function readPoint(raw: unknown): SignalPoint | null {
  if (!isObject(raw)) {
    return null;
  }
  const at = toInstant(raw.at);
  const spot = toSpot(raw.lat, raw.lng);
  if (!at || !spot) {
    return null;
  }
  const receivedAt = toInstant(raw.receivedAt);
  const sentDelay = toNumber(raw.delaySec);
  const delaySec =
    sentDelay !== null
      ? Math.max(0, sentDelay)
      : receivedAt
        ? Math.max(0, Math.round((ms(receivedAt) - ms(at)) / 1000))
        : null;
  const accuracy = toNumber(raw.accuracyM);
  const speed = toNumber(raw.speedKph);
  return {
    at,
    receivedAt,
    lat: spot.lat,
    lng: spot.lng,
    accuracyM: accuracy !== null && accuracy >= 0 ? accuracy : null,
    speedKph: speed !== null && speed >= 0 ? speed : null,
    source: toSource(raw.source),
    mode: raw.mode === 'trip' || raw.mode === 'duty' ? raw.mode : null,
    tripId: toText(raw.tripId),
    reference: toText(raw.reference),
    replay: raw.replay === true,
    delaySec,
  };
}

function readMapPoint(raw: unknown): MapSignalPoint | null {
  const point = readPoint(raw);
  if (!point) {
    return null;
  }
  const dot: MapSignalPoint = {
    lat: point.lat,
    lng: point.lng,
    at: point.at,
    accuracyM: point.accuracyM,
    source: point.source,
  };
  if (point.speedKph !== null) {
    dot.speedKph = point.speedKph;
  }
  if (point.delaySec !== null) {
    dot.delaySec = point.delaySec;
  }
  if (point.replay) {
    dot.replay = true;
  }
  return dot;
}

function readHeartbeat(raw: unknown): SignalHeartbeat | null {
  if (!isObject(raw)) {
    return null;
  }
  const at = toInstant(raw.at);
  if (!at) {
    return null;
  }
  return {
    at,
    reason: raw.reason === 'gps-off' || raw.reason === 'permission' ? raw.reason : 'no-fix',
    lastFixAt: toInstant(raw.lastFixAt),
  };
}

function readGap(raw: unknown): SignalGap | null {
  if (!isObject(raw)) {
    return null;
  }
  const from = toInstant(raw.from);
  const to = toInstant(raw.to);
  if (!from || !to || ms(to) <= ms(from)) {
    return null;
  }
  const sent = toNumber(raw.minutes);
  return {
    from,
    to,
    minutes: sent !== null && sent >= 0 ? sent : Math.round((ms(to) - ms(from)) / 60_000),
    fromPoint: spotOf(raw.fromPoint),
    toPoint: spotOf(raw.toPoint),
  };
}

/**
 * The holes in a run of fixes: wherever two fixes in a row are more than
 * five minutes apart. Only used when a server sends no `gaps` of its own.
 */
export function findGaps(points: readonly (SignalSpot & { at: string })[]): SignalGap[] {
  const sorted = [...points].sort(byAt);
  const gaps: SignalGap[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const a = sorted[i - 1];
    const b = sorted[i];
    const minutes = (ms(b.at) - ms(a.at)) / 60_000;
    if (minutes > GAP_MINUTES) {
      gaps.push({
        from: a.at,
        to: b.at,
        minutes: Math.round(minutes),
        fromPoint: { lat: a.lat, lng: a.lng },
        toPoint: { lat: b.lat, lng: b.lng },
      });
    }
  }
  return gaps;
}

/**
 * A gap the server sent without its two ends takes them from the fixes: the
 * newest at or before it began, the oldest at or after it ended.
 */
function withEnds(
  gaps: SignalGap[],
  points: readonly (SignalSpot & { at: string })[],
): SignalGap[] {
  if (!points.length) {
    return gaps;
  }
  return gaps.map(gap => {
    if (gap.fromPoint && gap.toPoint) {
      return gap;
    }
    const from = ms(gap.from);
    const to = ms(gap.to);
    let before: SignalSpot | null = null;
    let after: SignalSpot | null = null;
    for (const p of points) {
      const t = ms(p.at);
      if (t <= from) {
        before = { lat: p.lat, lng: p.lng };
      }
      if (t >= to && !after) {
        after = { lat: p.lat, lng: p.lng };
      }
    }
    return { ...gap, fromPoint: gap.fromPoint ?? before, toPoint: gap.toPoint ?? after };
  });
}

/* ------------------------------------------------------------ slots */

const SLOT_MS = SLOT_MINUTES * 60_000;
const floorSlot = (t: number) => Math.floor(t / SLOT_MS) * SLOT_MS;

/** The five-minute slots that hold at least one fix — by each slot's start. */
const slotsWithFixes = (points: readonly { at: string }[]): Set<number> =>
  new Set(points.map(p => floorSlot(ms(p.at))));

/**
 * Slots due between `from` and `to` (never past `now`), and how many of them
 * hold a fix. India is 5 h 30 min ahead of UTC — a whole number of slots — so
 * the slots line up with the India-time clock too.
 */
export function slotCoverage(
  points: readonly { at: string }[],
  from: number,
  to: number,
): { expected: number; covered: number } {
  const filled = slotsWithFixes(points);
  let expected = 0;
  let covered = 0;
  for (let s = floorSlot(from); s < to; s += SLOT_MS) {
    expected += 1;
    if (filled.has(s)) {
      covered += 1;
    }
  }
  return { expected, covered };
}

/**
 * `GET …/signals`, read defensively — or null when the answer is not a
 * signals read at all. Lists come back oldest first whatever order was sent;
 * missing `gaps` are found from the fixes, and a missing or partial
 * `summary` is added up from the lists, so the chips always agree with the
 * log beneath them.
 */
export function readSignals(raw: unknown, now: number = Date.now()): Signals | null {
  if (!isObject(raw) || (!Array.isArray(raw.points) && !isObject(raw.summary))) {
    return null;
  }
  const points = (Array.isArray(raw.points) ? raw.points : [])
    .map(readPoint)
    .filter((p): p is SignalPoint => p !== null)
    .sort(byAt);
  const heartbeats = (Array.isArray(raw.heartbeats) ? raw.heartbeats : [])
    .map(readHeartbeat)
    .filter((h): h is SignalHeartbeat => h !== null)
    .sort(byAt);
  const gaps = withEnds(
    Array.isArray(raw.gaps)
      ? raw.gaps.map(readGap).filter((g): g is SignalGap => g !== null).sort((a, b) => ms(a.from) - ms(b.from))
      : findGaps(points),
    points,
  );
  const from = toInstant(raw.from);
  const to = toInstant(raw.to);

  const sent = isObject(raw.summary) ? raw.summary : {};
  const firstAt = toInstant(sent.firstAt) ?? points[0]?.at ?? null;
  const lastAt = toInstant(sent.lastAt) ?? points[points.length - 1]?.at ?? null;
  const newestBeat = heartbeats[heartbeats.length - 1]?.at ?? null;
  const lastSignalAt =
    toInstant(sent.lastSignalAt) ??
    (lastAt && newestBeat ? (ms(lastAt) >= ms(newestBeat) ? lastAt : newestBeat) : (lastAt ?? newestBeat));

  let expectedSlots = toNumber(sent.expectedSlots);
  let coveredSlots = toNumber(sent.coveredSlots);
  if (expectedSlots === null || coveredSlots === null) {
    const start = from ?? firstAt;
    const local = start
      ? slotCoverage(points, ms(start), Math.min(to ? ms(to) : now, now))
      : { expected: 0, covered: 0 };
    expectedSlots = expectedSlots ?? local.expected;
    coveredSlots = coveredSlots ?? local.covered;
  }
  const sentPct = toNumber(sent.coveragePct);
  const coveragePct =
    sentPct !== null
      ? Math.min(100, Math.max(0, sentPct))
      : expectedSlots > 0
        ? Math.min(100, (coveredSlots / expectedSlots) * 100)
        : null;

  return {
    from,
    to,
    points,
    heartbeats,
    gaps,
    summary: {
      points: Math.max(0, toNumber(sent.points) ?? points.length),
      heartbeats: Math.max(0, toNumber(sent.heartbeats) ?? heartbeats.length),
      firstAt,
      lastAt,
      lastSignalAt,
      longestGapMinutes: Math.max(
        0,
        toNumber(sent.longestGapMinutes) ?? gaps.reduce((max, g) => Math.max(max, g.minutes), 0),
      ),
      coveragePct,
      expectedSlots: Math.max(0, expectedSlots),
      coveredSlots: Math.max(0, coveredSlots),
    },
  };
}

/**
 * A route history's `signals` — the dots for its map, and the holes between
 * them — or null when the server sent none (an older server; the map simply
 * draws no dots). The holes are read but not drawn on the map.
 */
export function readMapSignals(raw: unknown): MapSignals | null {
  if (!isObject(raw) || !Array.isArray(raw.points)) {
    return null;
  }
  const points = raw.points
    .map(readMapPoint)
    .filter((p): p is MapSignalPoint => p !== null)
    .sort(byAt);
  const gaps = withEnds(
    Array.isArray(raw.gaps)
      ? raw.gaps.map(readGap).filter((g): g is SignalGap => g !== null).sort((a, b) => ms(a.from) - ms(b.from))
      : findGaps(points),
    points,
  );
  return { points, gaps };
}

/* ================================================================ India time */

const IST_OFFSET_MS = 330 * 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');
const istOf = (t: number) => new Date(t + IST_OFFSET_MS);
const timeOf = (value: string | number) => (typeof value === 'number' ? value : Date.parse(value));

/** `20:09` — India time, 24-hour, the way the gap line reads. */
export function istClock(value: string | number): string {
  const t = timeOf(value);
  if (!Number.isFinite(t)) {
    return '—';
  }
  const d = istOf(t);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** `20:09:41` — India time, for a row of the log. */
export function istClockSeconds(value: string | number): string {
  const t = timeOf(value);
  if (!Number.isFinite(t)) {
    return '—';
  }
  const d = istOf(t);
  return `${istClock(t)}:${pad2(d.getUTCSeconds())}`;
}

/** `4 Oct` — the India-time date. */
export function istDayMonth(value: string | number): string {
  const t = timeOf(value);
  if (!Number.isFinite(t)) {
    return '—';
  }
  const d = istOf(t);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The India-time calendar day, `YYYY-MM-DD`. */
export function istDayOf(value: string | number): string {
  const t = timeOf(value);
  return Number.isFinite(t) ? istOf(t).toISOString().slice(0, 10) : '';
}

/** Today in India, `YYYY-MM-DD`. */
export const istToday = (now: number = Date.now()): string => istDayOf(now);

/** The instant an India-time day begins (00:00 IST), or NaN for a bad day. */
export function istDayStart(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - IST_OFFSET_MS : Number.NaN;
}

/** The start of the India-time hour an instant falls in. */
const floorHour = (t: number) =>
  Math.floor((t + IST_OFFSET_MS) / HOUR_MS) * HOUR_MS - IST_OFFSET_MS;

/* ================================================================ words */

/** `1,23,456` — a count, Indian grouping. */
export function countText(n: number): string {
  const whole = String(Math.max(0, Math.round(Number.isFinite(n) ? n : 0)));
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  return rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
}

/** `45 min` · `1 h 21 min` · `2 h` — how long a silence lasted. */
export function gapSpan(minutes: number): string {
  const m = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (m < 60) {
    return `${m} min`;
  }
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/**
 * `No signal 20:09 → 21:30 · 1 h 21 min` — the dates in front only when the
 * silence ran past midnight: `No signal 4 Oct 23:40 → 5 Oct 00:10 · 30 min`.
 */
export function gapLabel(gap: Pick<SignalGap, 'from' | 'to' | 'minutes'>): string {
  const sameDay = istDayOf(gap.from) === istDayOf(gap.to);
  const from = sameDay ? istClock(gap.from) : `${istDayMonth(gap.from)} ${istClock(gap.from)}`;
  const to = sameDay ? istClock(gap.to) : `${istDayMonth(gap.to)} ${istClock(gap.to)}`;
  return `No signal ${from} → ${to} · ${gapSpan(gap.minutes)}`;
}

/** `40 s ago` · `2 min ago` · `1 h 5 min ago` · `3 d ago`. */
export function ageText(value: string | number, now: number): string {
  const t = timeOf(value);
  if (!Number.isFinite(t)) {
    return '—';
  }
  const sec = Math.max(0, Math.round((now - t) / 1000));
  if (sec < 60) {
    return `${sec} s ago`;
  }
  if (sec < 3600) {
    return `${Math.floor(sec / 60)} min ago`;
  }
  if (sec < 86_400) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return m ? `${h} h ${m} min ago` : `${h} h ago`;
  }
  return `${Math.floor(sec / 86_400)} d ago`;
}

/** `12 s` · `3 min` · `1 h 4 min` — how long a fix took to arrive. */
export function delayText(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) {
    return '—';
  }
  const s = Math.max(0, Math.round(sec));
  return s < 60 ? `${s} s` : gapSpan(s / 60);
}

/** `±12 m` · `±1.2 km`. */
export function accuracyText(metres: number | null | undefined): string {
  if (typeof metres !== 'number' || !Number.isFinite(metres)) {
    return '—';
  }
  return metres >= 1000 ? `±${(metres / 1000).toFixed(1)} km` : `±${Math.round(metres)} m`;
}

/** `42 km/h`. */
export function speedText(kph: number | null | undefined): string {
  return typeof kph === 'number' && Number.isFinite(kph) ? `${Math.round(kph)} km/h` : '—';
}

export const SOURCE_META: Record<SignalSource, { label: string; short: string; colour: string }> = {
  native: { label: 'Driver phone · background service', short: 'Mobile', colour: PHONE_NAVY },
  app: { label: 'Driver phone · app', short: 'Mobile', colour: PHONE_NAVY },
  gps: { label: 'Lorry GPS unit', short: 'GPS', colour: UNIT_TEAL },
  sim: { label: 'Carrier SIM · Freight Tiger', short: 'SIM', colour: SIM_AMBER },
};

export const HEARTBEAT_TEXT: Record<HeartbeatReason, string> = {
  'no-fix': 'Phone alive · no GPS fix',
  'gps-off': 'Phone alive · GPS switched off',
  permission: 'Phone alive · location permission off',
};

/* ================================================================ tones */

export type SignalTone = 'green' | 'amber' | 'red' | 'neutral' | 'empty';

/** Text, chip background and strip fill for each tone — both apps use these. */
export const TONE_COLOURS: Record<SignalTone, { fg: string; bg: string; fill: string }> = {
  green: { fg: '#15803d', bg: '#dcfce7', fill: '#22c55e' },
  amber: { fg: '#b45309', bg: '#fef3c7', fill: '#f59e0b' },
  red: { fg: '#b91c1c', bg: '#fee2e2', fill: '#ef4444' },
  neutral: { fg: '#0d2647', bg: '#f1f5f9', fill: '#cbd5e1' },
  empty: { fg: '#94a3b8', bg: '#f8fafc', fill: '#e2e8f0' },
};

/** Green from 95 %, amber from 80 %, red below. */
export function coverageTone(pct: number): 'green' | 'amber' | 'red' {
  return pct >= 95 ? 'green' : pct >= 80 ? 'amber' : 'red';
}

/** The summary's coverage as a whole percent, or null when nothing was due. */
export function coverageOf(summary: Pick<SignalSummary, 'coveragePct' | 'expectedSlots' | 'coveredSlots'>): number | null {
  if (summary.coveragePct !== null && Number.isFinite(summary.coveragePct)) {
    return Math.round(summary.coveragePct);
  }
  return summary.expectedSlots > 0
    ? Math.round((summary.coveredSlots / summary.expectedSlots) * 100)
    : null;
}

/** The newest fix or heartbeat is older than five minutes. */
export function signalQuiet(summary: Pick<SignalSummary, 'lastSignalAt' | 'lastAt'>, now: number): boolean {
  const at = summary.lastSignalAt ?? summary.lastAt;
  return !at || now - Date.parse(at) > GAP_MINUTES * 60_000;
}

export type SignalChip = {
  key: 'last' | 'points' | 'heartbeats' | 'gap' | 'coverage';
  text: string;
  tone: SignalTone;
};

/**
 * The panel's summary chips, in order. "Last signal" turns red past five
 * minutes only while the driver should be sending (`expectLive` — online or
 * on a trip, and the day is today); a past day is history, not an alarm.
 */
export function summaryChips(
  summary: SignalSummary,
  now: number,
  expectLive: boolean,
): SignalChip[] {
  const at = summary.lastSignalAt ?? summary.lastAt;
  const pct = coverageOf(summary);
  return [
    {
      key: 'last',
      text: at ? `Last signal ${ageText(at, now)}` : 'No signal yet',
      tone: expectLive && signalQuiet(summary, now) ? 'red' : 'neutral',
    },
    { key: 'points', text: `Points ${countText(summary.points)}`, tone: 'neutral' },
    { key: 'heartbeats', text: `Heartbeats ${countText(summary.heartbeats)}`, tone: 'neutral' },
    {
      key: 'gap',
      text:
        summary.longestGapMinutes > GAP_MINUTES
          ? `Longest gap ${gapSpan(summary.longestGapMinutes)}`
          : 'No gap over 5 min',
      tone: 'neutral',
    },
    {
      key: 'coverage',
      text: pct === null ? '5-min coverage —' : `5-min coverage ${pct}%`,
      tone: pct === null ? 'neutral' : coverageTone(pct),
    },
  ];
}

/**
 * The live card's one line: `Last GPS signal 40 s ago · 5-min coverage
 * today 92%` (a trip's read says "this trip"). `alert` when the newest signal
 * is over five minutes old.
 */
export function liveSignalLine(
  summary: SignalSummary,
  now: number,
  scope: 'today' | 'trip',
): { text: string; alert: boolean; tone: SignalTone } {
  const at = summary.lastSignalAt ?? summary.lastAt;
  const pct = coverageOf(summary);
  const last = at ? `Last GPS signal ${ageText(at, now)}` : 'No GPS signal yet';
  const cover =
    pct === null ? null : `5-min coverage ${scope === 'today' ? 'today' : 'this trip'} ${pct}%`;
  return {
    text: cover ? `${last} · ${cover}` : last,
    alert: signalQuiet(summary, now),
    tone: pct === null ? 'neutral' : coverageTone(pct),
  };
}

/* ================================================================ hourly strip */

export type HourCell = {
  /** The hour's start, epoch ms. */
  start: number;
  /** `20` — the India-time hour. */
  hour: string;
  /** `4 Oct` — set on the first cell and on each midnight, for a trip's strip. */
  day: string | null;
  expected: number;
  covered: number;
  pct: number | null;
  /** A silence of more than five minutes touched this hour. */
  gap: boolean;
  /** Coverage's colour, red wherever a gap fell, `empty` for an hour not yet due. */
  tone: SignalTone;
  /** `20:00–21:00 · 92% of 5-min slots · gap over 5 min`. */
  title: string;
};

export type StripWindow =
  | { kind: 'day'; day: string }
  | { kind: 'trip'; from: string | null; to: string | null };

/** At most a month of hours — the newest kept. */
const MAX_CELLS = 24 * 31;

/**
 * One cell per India-time hour — 24 for a day, one per hour across a trip —
 * coloured by the share of its five-minute slots that held a fix, and red
 * where a silence of more than five minutes fell. Hours not yet due (later
 * today, or past a trip's end) are `empty`.
 */
export function hourlyStrip(
  signals: Pick<Signals, 'points' | 'gaps' | 'from' | 'to'>,
  window: StripWindow,
  now: number,
): HourCell[] {
  let first: number;
  let last: number;
  let activeFrom: number;
  let activeTo: number;
  if (window.kind === 'day') {
    first = istDayStart(window.day);
    if (!Number.isFinite(first)) {
      return [];
    }
    last = first + DAY_MS;
    activeFrom = first;
    activeTo = Math.min(last, now);
  } else {
    const fromIso = window.from ?? signals.from ?? signals.points[0]?.at ?? null;
    if (!fromIso) {
      return [];
    }
    activeFrom = Date.parse(fromIso);
    const toIso = window.to ?? signals.to;
    activeTo = Math.min(toIso ? Date.parse(toIso) : now, now);
    if (!Number.isFinite(activeFrom) || !Number.isFinite(activeTo) || activeTo < activeFrom) {
      return [];
    }
    first = floorHour(activeFrom);
    last = floorHour(activeTo) + HOUR_MS;
    first = Math.max(first, last - MAX_CELLS * HOUR_MS);
  }

  const filled = slotsWithFixes(signals.points);
  const gaps = signals.gaps.map(g => [Date.parse(g.from), Date.parse(g.to)] as const);
  const dueFrom = floorSlot(activeFrom);
  const cells: HourCell[] = [];
  for (let start = first; start < last; start += HOUR_MS) {
    const end = start + HOUR_MS;
    let expected = 0;
    let covered = 0;
    for (let s = start; s < end; s += SLOT_MS) {
      if (s >= dueFrom && s < activeTo) {
        expected += 1;
        if (filled.has(s)) {
          covered += 1;
        }
      }
    }
    const pct = expected ? Math.round((covered / expected) * 100) : null;
    const gap = gaps.some(([a, b]) => a < end && b > start);
    const hour = pad2(istOf(start).getUTCHours());
    const next = pad2((istOf(start).getUTCHours() + 1) % 24);
    const tone: SignalTone = pct === null ? 'empty' : gap ? 'red' : coverageTone(pct);
    const day =
      window.kind === 'trip' && (start === first || hour === '00') ? istDayMonth(start) : null;
    cells.push({
      start,
      hour,
      day,
      expected,
      covered,
      pct,
      gap,
      tone,
      title: [
        `${day ? `${day} ` : ''}${hour}:00–${next}:00`,
        pct === null ? 'not due yet' : `${pct}% of 5-min slots`,
        gap ? 'gap over 5 min' : null,
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  return cells;
}

/* ================================================================ the log */

export type LogRow =
  | {
      kind: 'point';
      key: string;
      at: string;
      time: string;
      day: string;
      lat: number;
      lng: number;
      where: string;
      accuracy: string;
      wide: boolean;
      speed: string;
      source: SignalSource;
      sourceText: string;
      delay: string;
      late: boolean;
      replay: boolean;
      reference: string | null;
    }
  | {
      kind: 'heartbeat';
      key: string;
      at: string;
      time: string;
      day: string;
      reason: HeartbeatReason;
      text: string;
      lastFix: string;
    };

/** Every fix and heartbeat as a row, newest first. */
export function signalLog(signals: Pick<Signals, 'points' | 'heartbeats'>): LogRow[] {
  const rows: LogRow[] = [
    ...signals.points.map((p, i): LogRow => ({
      kind: 'point',
      key: `p:${p.at}:${i}`,
      at: p.at,
      time: istClockSeconds(p.at),
      day: istDayMonth(p.at),
      lat: p.lat,
      lng: p.lng,
      where: `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`,
      accuracy: accuracyText(p.accuracyM),
      wide: p.accuracyM !== null && p.accuracyM > WIDE_ACCURACY_M,
      speed: speedText(p.speedKph),
      source: p.source,
      sourceText: SOURCE_META[p.source].short,
      delay: delayText(p.delaySec),
      late: (p.delaySec ?? 0) >= LATE_SECONDS,
      replay: p.replay,
      reference: p.reference,
    })),
    ...signals.heartbeats.map((h, i): LogRow => ({
      kind: 'heartbeat',
      key: `h:${h.at}:${i}`,
      at: h.at,
      time: istClockSeconds(h.at),
      day: istDayMonth(h.at),
      reason: h.reason,
      text: HEARTBEAT_TEXT[h.reason],
      lastFix: h.lastFixAt ? `last fix ${istClock(h.lastFixAt)}` : 'no fix yet',
    })),
  ];
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/**
 * The gaps as the list prints them, newest first. `day` (`6 Oct`) is for a
 * list that spans more than one day (`manyDays`): a same-day gap's label has
 * no date of its own, so the list puts it in front.
 */
export function gapRows(gaps: readonly SignalGap[]): Array<
  SignalGap & { key: string; label: string; day: string; sameDay: boolean; manyDays: boolean }
> {
  const days = new Set(gaps.flatMap(g => [istDayOf(g.from), istDayOf(g.to)]));
  return [...gaps]
    .sort((a, b) => Date.parse(b.from) - Date.parse(a.from))
    .map(g => ({
      ...g,
      key: `${g.from}:${g.to}`,
      label: gapLabel(g),
      day: istDayMonth(g.from),
      sameDay: istDayOf(g.from) === istDayOf(g.to),
      manyDays: days.size > 1,
    }));
}

/** One page of a list: `page` is 0-based and clamped. */
export function pageOf<T>(rows: readonly T[], page: number, size: number = LOG_PAGE_SIZE): {
  rows: T[];
  page: number;
  pages: number;
  first: number;
  last: number;
} {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = Math.min(Math.max(0, Math.floor(page)), pages - 1);
  const slice = rows.slice(at * size, at * size + size);
  return {
    rows: slice,
    page: at,
    pages,
    first: slice.length ? at * size + 1 : 0,
    last: at * size + slice.length,
  };
}

/* ================================================================ the map */

export type PointStyle = {
  colour: string;
  /** Replayed or late — drawn see-through. */
  faded: boolean;
  opacity: number;
  /** The dot's radius, in screen pixels / points. */
  radius: number;
  /** Accuracy over 100 m — a larger ring round the dot. */
  ring: boolean;
  ringRadius: number;
};

/**
 * How a fix is drawn: navy for the driver's phone, teal for the lorry's GPS
 * unit; see-through when it was replayed or arrived late; ringed when it was
 * unsure of itself by more than 100 m.
 */
export function pointStyle(point: Pick<MapSignalPoint, 'source' | 'accuracyM' | 'replay' | 'delaySec'>): PointStyle {
  const faded = point.replay === true || (point.delaySec ?? 0) >= LATE_SECONDS;
  return {
    colour: SOURCE_META[point.source].colour,
    faded,
    opacity: faded ? 0.4 : 0.95,
    radius: 3.5,
    ring: point.accuracyM !== null && point.accuracyM > WIDE_ACCURACY_M,
    ringRadius: 8,
  };
}

/** What a tapped dot's card says: when (India time), from what, how sure, how fast, how late. */
export function pointDetail(point: MapSignalPoint): {
  title: string;
  rows: Array<[string, string]>;
  badges: string[];
} {
  const late = (point.delaySec ?? 0) >= LATE_SECONDS;
  return {
    title: `${istClockSeconds(point.at)} IST · ${istDayMonth(point.at)}`,
    rows: [
      ['Source', SOURCE_META[point.source].label],
      ['Accuracy', accuracyText(point.accuracyM)],
      ['Speed', speedText(point.speedKph)],
      ['Delay', delayText(point.delaySec)],
    ],
    badges: [point.replay ? 'Replayed' : null, late ? 'Late' : null].filter(
      (b): b is string => b !== null,
    ),
  };
}

/**
 * At most `max` dots, evenly spaced, the first and last always kept — a day
 * can hold thousands of fixes, more than a map should draw one by one.
 */
export function thinPoints<T>(points: readonly T[], max: number): T[] {
  if (points.length <= max || max < 2) {
    return [...points];
  }
  const step = (points.length - 1) / (max - 1);
  const out: T[] = [];
  for (let i = 0; i < max; i += 1) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}
