/**
 * Live Tracking → Replay's windows: the presets (last hour … last 7 days,
 * today, yesterday), a custom range and its checks, the query each sends, which
 * ones refresh, the speed a window opens at, and the labels — all in India
 * time, whatever zone the test machine is in.
 */
import {
  DAY_MS,
  REPLAY_PRESETS,
  REPLAY_SPEEDS,
  checkRange,
  clockLabel,
  customDraft,
  customWindow,
  defaultSpeed,
  fromIstInput,
  istDate,
  istDayStart,
  istTime,
  isLive,
  playTime,
  rangeLabel,
  refreshInterval,
  replayFileTag,
  shortRangeLabel,
  spanLabel,
  speedOptions,
  toIstInput,
  trailsParams,
  windowKey,
  windowSpan,
  windowTitle,
  withIstDate,
  withIstTime,
  type ReplayWindow,
} from '../src/screens/tracking/replayWindows';
import {
  pointTimes,
  positionAt,
  positionAtTimes,
  replayFileBase,
} from '../src/screens/tracking/helpers';
import type { TrailPoint } from '../src/screens/tracking/types';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** 30 Sep 2026, 10:30 am in India. */
const NOW = Date.parse('2026-09-30T05:00:00Z');
const preset = (key: (typeof REPLAY_PRESETS)[number]['key']): ReplayWindow => ({
  kind: 'preset',
  key,
});
const iso = (t: number) => new Date(t).toISOString();

describe('presets', () => {
  it('offers the hours, the days and the week, in order', () => {
    expect(REPLAY_PRESETS.map(p => p.label)).toEqual([
      'Last hour',
      '3 hours',
      '6 hours',
      '12 hours',
      '24 hours',
      'Today',
      'Yesterday',
      'Last 3 days',
      'Last 7 days',
    ]);
    expect(windowTitle(preset('6h'))).toBe('Last 6 hours');
    expect(windowTitle({ kind: 'custom', from: 0, to: 1 })).toBe('Custom range');
  });

  it('rolls the last N minutes back from now', () => {
    expect(windowSpan(preset('12h'), NOW)).toEqual({ from: NOW - 12 * HOUR, to: NOW });
    expect(windowSpan(preset('7d'), NOW)).toEqual({ from: NOW - 7 * DAY_MS, to: NOW });
  });

  it('starts today and yesterday at India’s midnight', () => {
    const midnight = Date.parse('2026-09-29T18:30:00Z'); // 30 Sep, 00:00 IST
    expect(istDayStart(NOW)).toBe(midnight);
    expect(windowSpan(preset('today'), NOW)).toEqual({ from: midnight, to: NOW });
    expect(windowSpan(preset('yesterday'), NOW)).toEqual({
      from: midnight - DAY_MS,
      to: midnight,
    });
  });

  it('turns the day over at 00:00 IST, not UTC', () => {
    // 29 Sep 23:30 IST is still the 29th; 30 Sep 00:30 IST is the 30th —
    // though both are 29 Sep in UTC.
    const lateEvening = Date.parse('2026-09-29T18:00:00Z');
    const pastMidnight = Date.parse('2026-09-29T19:00:00Z');
    expect(iso(windowSpan(preset('today'), lateEvening).from)).toBe('2026-09-28T18:30:00.000Z');
    expect(iso(windowSpan(preset('today'), pastMidnight).from)).toBe('2026-09-29T18:30:00.000Z');
  });
});

describe('the query each window sends', () => {
  it('asks for minutes for a rolling window', () => {
    expect(trailsParams(preset('1h'), NOW)).toEqual({ minutes: '60' });
    expect(trailsParams(preset('7d'), NOW)).toEqual({ minutes: '10080' });
  });

  it('asks for a from/to for a day — today ends at the server’s now', () => {
    expect(trailsParams(preset('today'), NOW)).toEqual({ from: '2026-09-29T18:30:00.000Z' });
    expect(trailsParams(preset('yesterday'), NOW)).toEqual({
      from: '2026-09-28T18:30:00.000Z',
      to: '2026-09-29T18:30:00.000Z',
    });
  });

  it('sends a picked range, never past now, and one lorry when picked', () => {
    const from = NOW - 20 * HOUR;
    expect(trailsParams({ kind: 'custom', from, to: NOW + MIN }, NOW, 'AP31XX1234')).toEqual({
      from: iso(from),
      to: iso(NOW),
      registration: 'AP31XX1234',
    });
    expect(trailsParams(preset('3h'), NOW, null)).toEqual({ minutes: '180' });
  });

  it('keys loaded trails by window and lorry', () => {
    expect(windowKey(preset('6h'), null)).toBe('6h|all');
    expect(windowKey(preset('6h'), 'AP31XX1234')).toBe('6h|AP31XX1234');
    expect(windowKey({ kind: 'custom', from: 1, to: 2 }, null)).toBe('1-2|all');
    // Without a lorry: the speed picked sticks across lorries.
    expect(windowKey(preset('6h'))).toBe('6h');
  });
});

describe('refreshing', () => {
  it('keeps live windows fresh — slower for a window of days', () => {
    expect(isLive(preset('1h'))).toBe(true);
    expect(isLive(preset('today'))).toBe(true);
    expect(refreshInterval(preset('1h'), NOW)).toBe(MIN);
    expect(refreshInterval(preset('24h'), NOW)).toBe(MIN);
    expect(refreshInterval(preset('today'), NOW)).toBe(MIN);
    expect(refreshInterval(preset('3d'), NOW)).toBe(5 * MIN);
    expect(refreshInterval(preset('7d'), NOW)).toBe(5 * MIN);
  });

  it('never refreshes a fixed past range', () => {
    expect(isLive(preset('yesterday'))).toBe(false);
    expect(refreshInterval(preset('yesterday'), NOW)).toBeNull();
    expect(refreshInterval({ kind: 'custom', from: NOW - HOUR, to: NOW }, NOW)).toBeNull();
  });
});

describe('a custom range', () => {
  it('accepts a range up to 7 days that ends by now', () => {
    expect(checkRange(NOW - 20 * HOUR, NOW - HOUR, NOW)).toBeNull();
    expect(checkRange(NOW - 7 * DAY_MS, NOW, NOW)).toBeNull();
    // A minute past now is the clock ticking over while picking.
    expect(checkRange(NOW - HOUR, NOW + MIN, NOW)).toBeNull();
  });

  it('says what is wrong, beside the field that is wrong', () => {
    expect(checkRange(NOW - HOUR, NOW - 2 * HOUR, NOW)).toEqual({
      field: 'to',
      message: 'The end must be after the start',
    });
    expect(checkRange(NOW - HOUR, NOW - HOUR, NOW)?.field).toBe('to');
    expect(checkRange(NOW + HOUR, NOW + 2 * HOUR, NOW)).toEqual({
      field: 'from',
      message: 'The start can’t be in the future',
    });
    expect(checkRange(NOW - HOUR, NOW + HOUR, NOW)).toEqual({
      field: 'to',
      message: 'The end can’t be in the future',
    });
    expect(checkRange(NOW - 7 * DAY_MS - MIN, NOW, NOW)).toEqual({
      field: 'to',
      message: 'Pick a range of 7 days or less',
    });
    expect(checkRange(NOW - 200 * DAY_MS, NOW - 199 * DAY_MS, NOW)?.field).toBe('from');
    expect(checkRange(Number.NaN, NOW, NOW)?.field).toBe('from');
    expect(checkRange(NOW - HOUR, Number.NaN, NOW)?.field).toBe('to');
  });

  it('brings an end a moment past now back to now', () => {
    expect(customWindow(NOW - HOUR, NOW + MIN, NOW)).toEqual({
      kind: 'custom',
      from: NOW - HOUR,
      to: NOW,
    });
  });

  it('opens the pickers on the window on show, to the minute', () => {
    const odd = NOW + 12_345;
    const week = customDraft(preset('7d'), odd);
    expect(week.from % MIN).toBe(0);
    expect(week.to % MIN).toBe(0);
    expect(checkRange(week.from, week.to, odd)).toBeNull();
    expect(customDraft(preset('today'), NOW)).toEqual({ from: istDayStart(NOW), to: NOW });
    const picked: ReplayWindow = { kind: 'custom', from: 5 * MIN, to: 9 * MIN };
    expect(customDraft(picked, NOW)).toEqual({ from: 5 * MIN, to: 9 * MIN });
  });

  it('reads and writes the picker fields in India time', () => {
    expect(toIstInput(NOW)).toBe('2026-09-30T10:30');
    expect(fromIstInput('2026-09-30T10:30')).toBe(NOW);
    expect(fromIstInput(toIstInput(NOW - 7 * HOUR))).toBe(NOW - 7 * HOUR);
    expect(fromIstInput('2026-09-30')).toBeNaN();
    expect(fromIstInput('')).toBeNaN();
  });

  it('changes only the half picked — the day or the time', () => {
    const value = fromIstInput('2026-09-29T14:00');
    expect(toIstInput(withIstDate(value, fromIstInput('2026-09-25T09:15')))).toBe(
      '2026-09-25T14:00',
    );
    expect(toIstInput(withIstTime(value, fromIstInput('2026-09-25T09:15')))).toBe(
      '2026-09-29T09:15',
    );
  });
});

describe('speed', () => {
  it('opens each window at a speed that plays it in about 90 seconds', () => {
    const speedOf = (key: Parameters<typeof preset>[0]) => {
      const { from, to } = windowSpan(preset(key), NOW);
      return defaultSpeed(to - from);
    };
    expect(speedOf('1h')).toBe(60);
    expect(speedOf('3h')).toBe(120);
    expect(speedOf('6h')).toBe(300);
    expect(speedOf('12h')).toBe(600);
    expect(speedOf('24h')).toBe(1800);
    expect(speedOf('yesterday')).toBe(1800);
    expect(speedOf('3d')).toBe(3600);
    expect(speedOf('7d')).toBe(3600);
  });

  it('plays a week in minutes, not hours', () => {
    expect(playTime(7 * DAY_MS, defaultSpeed(7 * DAY_MS))).toBe('2 min 48 s');
    expect(playTime(HOUR, 60)).toBe('1 min');
    expect(playTime(HOUR, 300)).toBe('12 s');
    expect(playTime(7 * DAY_MS, 30)).toBe('5 h 36 min');
  });

  it('offers the speeds that suit the window, and keeps the one picked', () => {
    expect(REPLAY_SPEEDS).toEqual([30, 60, 120, 300, 600, 1800, 3600]);
    // Always four — what fits the phone's player card.
    expect(speedOptions(HOUR)).toEqual([30, 60, 120, 300]);
    expect(speedOptions(3 * HOUR)).toEqual([60, 120, 300, 600]);
    expect(speedOptions(6 * HOUR)).toEqual([120, 300, 600, 1800]);
    expect(speedOptions(7 * DAY_MS)).toEqual([300, 600, 1800, 3600]);
    // A picked speed inside the four changes nothing…
    expect(speedOptions(HOUR, 300)).toEqual([30, 60, 120, 300]);
    // …and one outside slides them to include it.
    expect(speedOptions(7 * DAY_MS, 60)).toEqual([30, 60, 120, 300]);
    expect(speedOptions(HOUR, 3600)).toEqual([300, 600, 1800, 3600]);
  });

  it('says a span in words', () => {
    expect(spanLabel(20.5 * HOUR)).toBe('20 h 30 min');
    expect(spanLabel(2 * DAY_MS + 4 * HOUR + 10 * MIN)).toBe('2 days 4 h');
    expect(spanLabel(45 * MIN)).toBe('45 min');
    expect(spanLabel(DAY_MS)).toBe('1 day');
  });
});

describe('labels', () => {
  it('tells the time the way the rest of the app does, in India time', () => {
    expect(istTime(NOW)).toBe('10:30 am');
    expect(istTime(istDayStart(NOW))).toBe('12:00 am');
    expect(istTime(istDayStart(NOW) + 12 * HOUR)).toBe('12:00 pm');
    expect(istTime(istDayStart(NOW) + 14 * HOUR + 5 * MIN)).toBe('2:05 pm');
    expect(istDate(NOW)).toBe('30 Sep');
    expect(istDate(NOW - 365 * DAY_MS, NOW)).toBe('30 Sep 2025');
  });

  it('names the range on show', () => {
    const from = fromIstInput('2026-09-29T14:00');
    expect(rangeLabel(from, NOW, NOW, false)).toBe('29 Sep, 2:00 pm → 30 Sep, 10:30 am');
    expect(rangeLabel(NOW - 6 * HOUR, NOW, NOW, true)).toBe('30 Sep, 4:30 am → now');
    expect(rangeLabel(NOW - 3 * HOUR, NOW, NOW, false)).toBe('30 Sep, 7:30 am → 10:30 am');
    const { from: y0, to: y1 } = windowSpan(preset('yesterday'), NOW);
    expect(rangeLabel(y0, y1, NOW, false)).toBe('29 Sep · whole day');
  });

  it('fits a picked range on a chip', () => {
    expect(shortRangeLabel(fromIstInput('2026-09-29T14:00'), fromIstInput('2026-09-29T18:30'))).toBe(
      '29 Sep, 2:00 pm–6:30 pm',
    );
    expect(shortRangeLabel(fromIstInput('2026-09-27T09:00'), NOW)).toBe('27 Sep – 30 Sep');
  });

  it('adds the date on the scrubber only when the range needs it', () => {
    expect(clockLabel(NOW - HOUR, NOW - 2 * HOUR, NOW, NOW)).toBe('9:30 am');
    expect(clockLabel(NOW - 20 * HOUR, NOW - 24 * HOUR, NOW, NOW)).toBe('29 Sep, 2:30 pm');
    const { from, to } = windowSpan(preset('yesterday'), NOW);
    expect(clockLabel(from + HOUR, from, to, NOW)).toBe('29 Sep, 1:00 am');
  });
});

describe('downloads', () => {
  it('names the file after the window, and the lorry', () => {
    expect(replayFileTag(preset('6h'), NOW)).toBe('360min');
    expect(replayFileTag(preset('today'), NOW)).toBe('today-2026-09-30');
    expect(replayFileTag(preset('yesterday'), NOW, 'AP31XX1234')).toBe('2026-09-29-AP31XX1234');
    expect(
      replayFileTag({ kind: 'custom', from: fromIstInput('2026-09-29T14:00'), to: NOW }, NOW),
    ).toBe('2026-09-29T1400-to-2026-09-30T1030');
    expect(replayFileBase('today-2026-09-30', new Date('2026-09-30T05:00:40Z'))).toBe(
      'vehicle-tracking-today-2026-09-30-2026-09-30T0500',
    );
  });
});

/** The plain walk the replay used to do — the reference the search must match. */
function walk(points: TrailPoint[], t: number) {
  const times = points.map(p => Date.parse(p.at));
  if (t <= times[0]) {
    return { lat: points[0].lat, lng: points[0].lng, point: points[0] };
  }
  const last = points.length - 1;
  if (t >= times[last]) {
    return { lat: points[last].lat, lng: points[last].lng, point: points[last] };
  }
  let i = 1;
  while (times[i] < t) {
    i += 1;
  }
  const f = (t - times[i - 1]) / (times[i] - times[i - 1] || 1);
  const a = points[i - 1];
  const b = points[i];
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, point: b };
}

describe('finding a lorry on a long line', () => {
  it('finds the same spot by halving as by walking', () => {
    const t0 = Date.parse('2026-09-24T00:00:00Z');
    const points: TrailPoint[] = Array.from({ length: 1500 }, (_, i) => ({
      lat: 17 + i * 0.001,
      lng: 78 + i * 0.002,
      at: new Date(t0 + i * 6 * MIN).toISOString(),
      speedKmph: i % 3 ? 40 : 0,
      motion: i % 3 ? 'moving' : 'parked',
    }));
    const times = pointTimes(points);
    for (const minutes of [-5, 0, 3, 600, 4321.5, 8994, 9000]) {
      const t = t0 + minutes * MIN;
      const walked = walk(points, t);
      const halved = positionAtTimes(points, times, t);
      expect(halved?.lat).toBeCloseTo(walked.lat, 9);
      expect(halved?.lng).toBeCloseTo(walked.lng, 9);
      expect(halved?.point).toBe(walked.point);
      expect(positionAt(points, t)).toEqual(halved);
    }
    // Half-way between two readings, heading for the second.
    const mid = positionAtTimes(points, times, t0 + 3 * MIN);
    expect(mid?.lat).toBeCloseTo(17.0005, 9);
    expect(mid?.point).toBe(points[1]);
    expect(positionAtTimes([], [], t0)).toBeNull();
  });
});
