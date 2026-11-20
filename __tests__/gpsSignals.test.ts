import {
  PHONE_NAVY,
  UNIT_TEAL,
  accuracyText,
  ageText,
  countText,
  coverageOf,
  coverageTone,
  delayText,
  findGaps,
  gapLabel,
  gapRows,
  gapSpan,
  hourlyStrip,
  istClock,
  istClockSeconds,
  istDayMonth,
  istDayOf,
  istDayStart,
  istToday,
  liveSignalLine,
  pageOf,
  pointDetail,
  pointStyle,
  readMapSignals,
  readSignals,
  showPointsKey,
  signalLog,
  slotCoverage,
  summaryChips,
  thinPoints,
  type Signals,
} from '../src/utils/gpsSignals';
import { readRouteHistory } from '../src/utils/routeHistory';

/** 2026-10-05 20:09:41 IST = 14:39:41Z. */
const AT = '2026-10-05T14:39:41.000Z';
const ist = (hhmm: string, day = '2026-10-05') => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(istDayStart(day) + (h * 60 + m) * 60_000).toISOString();
};

describe('India time', () => {
  it('reads the clock in IST whatever the phone zone', () => {
    expect(istClock(AT)).toBe('20:09');
    expect(istClockSeconds(AT)).toBe('20:09:41');
    expect(istDayMonth(AT)).toBe('5 Oct');
    expect(istDayOf('2026-10-05T19:00:00.000Z')).toBe('2026-10-06'); // 00:30 IST next day
    expect(istToday(Date.parse('2026-10-05T18:29:00.000Z'))).toBe('2026-10-05');
    expect(istToday(Date.parse('2026-10-05T18:31:00.000Z'))).toBe('2026-10-06');
    expect(new Date(istDayStart('2026-10-05')).toISOString()).toBe('2026-10-04T18:30:00.000Z');
    expect(Number.isNaN(istDayStart('5 Oct'))).toBe(true);
    expect(istClock('nope')).toBe('—');
  });
});

describe('words', () => {
  it('spans gaps the way the gap line reads', () => {
    expect(gapSpan(45)).toBe('45 min');
    expect(gapSpan(81)).toBe('1 h 21 min');
    expect(gapSpan(120)).toBe('2 h');
    expect(gapSpan(-3)).toBe('0 min');
  });

  it('labels a gap with both clocks, and the dates when it crossed midnight', () => {
    expect(gapLabel({ from: ist('20:09'), to: ist('21:30'), minutes: 81 })).toBe(
      'No signal 20:09 → 21:30 · 1 h 21 min',
    );
    expect(
      gapLabel({ from: ist('23:40'), to: ist('00:10', '2026-10-06'), minutes: 30 }),
    ).toBe('No signal 5 Oct 23:40 → 6 Oct 00:10 · 30 min');
  });

  it('ages a signal in seconds, minutes, hours and days', () => {
    const now = Date.parse(AT);
    expect(ageText(new Date(now - 40_000).toISOString(), now)).toBe('40 s ago');
    expect(ageText(new Date(now - 125_000).toISOString(), now)).toBe('2 min ago');
    expect(ageText(new Date(now - 65 * 60_000).toISOString(), now)).toBe('1 h 5 min ago');
    expect(ageText(new Date(now - 2 * 3_600_000).toISOString(), now)).toBe('2 h ago');
    expect(ageText(new Date(now - 3 * 86_400_000).toISOString(), now)).toBe('3 d ago');
    expect(ageText(new Date(now + 5000).toISOString(), now)).toBe('0 s ago');
  });

  it('prints counts, accuracy, delay', () => {
    expect(countText(512)).toBe('512');
    expect(countText(123456)).toBe('1,23,456');
    expect(accuracyText(12.4)).toBe('±12 m');
    expect(accuracyText(1500)).toBe('±1.5 km');
    expect(accuracyText(null)).toBe('—');
    expect(delayText(12)).toBe('12 s');
    expect(delayText(180)).toBe('3 min');
    expect(delayText(3840)).toBe('1 h 4 min');
    expect(delayText(undefined)).toBe('—');
  });
});

describe('coverage', () => {
  it('is green from 95, amber from 80, red below', () => {
    expect(coverageTone(100)).toBe('green');
    expect(coverageTone(95)).toBe('green');
    expect(coverageTone(94.9)).toBe('amber');
    expect(coverageTone(80)).toBe('amber');
    expect(coverageTone(79)).toBe('red');
    expect(coverageTone(0)).toBe('red');
  });

  it('rounds the sent percent, else works it out from the slots', () => {
    expect(coverageOf({ coveragePct: 85.6, expectedSlots: 0, coveredSlots: 0 })).toBe(86);
    expect(coverageOf({ coveragePct: null, expectedSlots: 12, coveredSlots: 9 })).toBe(75);
    expect(coverageOf({ coveragePct: null, expectedSlots: 0, coveredSlots: 0 })).toBeNull();
  });

  it('counts five-minute slots holding a fix', () => {
    const from = Date.parse(ist('10:00'));
    const points = [ist('10:01'), ist('10:03'), ist('10:12'), ist('10:29')].map(at => ({ at }));
    // 10:00, 10:05 … 10:25 → 6 slots; 10:00, 10:10, 10:25 hold fixes.
    expect(slotCoverage(points, from, from + 30 * 60_000)).toEqual({ expected: 6, covered: 3 });
  });
});

const PAYLOAD = {
  from: ist('00:00'),
  to: ist('23:59'),
  points: [
    { at: ist('20:09'), receivedAt: ist('20:09'), lat: 17.5, lng: 82.8, accuracyM: 12, speedKph: 41.6, source: 'native', mode: 'trip', tripId: 't1', reference: 'SMT181', replay: false, delaySec: 4 },
    { at: ist('21:30'), receivedAt: ist('21:40'), lat: 17.6, lng: 82.9, accuracyM: 240, speedKph: null, source: 'app', replay: true },
    { at: ist('19:58'), lat: '17.4', lng: '82.7', accuracyM: 8, source: 'gps' },
    { at: 'garbage', lat: 1, lng: 2 },
    { at: ist('19:59'), lat: 0, lng: 0 },
  ],
  heartbeats: [
    { at: ist('20:40'), reason: 'gps-off', lastFixAt: ist('20:09') },
    { at: ist('20:50'), reason: 'weird' },
  ],
  gaps: [{ from: ist('20:09'), to: ist('21:30'), minutes: 81 }],
  summary: { points: 3, heartbeats: 2, longestGapMinutes: 81, coveragePct: 86.2, expectedSlots: 100, coveredSlots: 86 },
};

describe('readSignals', () => {
  const now = Date.parse(ist('21:45'));

  it('reads points oldest first, dropping fixes with no place or time', () => {
    const signals = readSignals(PAYLOAD, now)!;
    expect(signals.points.map(p => istClock(p.at))).toEqual(['19:58', '20:09', '21:30']);
    expect(signals.points[0]).toMatchObject({ source: 'gps', lat: 17.4, mode: null, replay: false });
    // A replayed fix with no delay sent takes it from its arrival.
    expect(signals.points[2]).toMatchObject({ replay: true, delaySec: 600, source: 'app' });
    expect(signals.heartbeats.map(h => h.reason)).toEqual(['gps-off', 'no-fix']);
  });

  it('gives a gap its two ends from the fixes when the server left them out', () => {
    const signals = readSignals(PAYLOAD, now)!;
    expect(signals.gaps).toEqual([
      {
        from: ist('20:09'),
        to: ist('21:30'),
        minutes: 81,
        fromPoint: { lat: 17.5, lng: 82.8 },
        toPoint: { lat: 17.6, lng: 82.9 },
      },
    ]);
  });

  it('adds up a missing summary from the lists', () => {
    const signals = readSignals({ points: PAYLOAD.points, heartbeats: PAYLOAD.heartbeats }, now)!;
    expect(signals.summary).toMatchObject({
      points: 3,
      heartbeats: 2,
      firstAt: ist('19:58'),
      lastAt: ist('21:30'),
      lastSignalAt: ist('21:30'),
      longestGapMinutes: 81,
    });
    // No window sent: from the first fix to now — 19:55 … 21:40 slots.
    expect(signals.summary.expectedSlots).toBe(22);
    expect(signals.summary.coveredSlots).toBe(3);
    // Found from the fixes: 19:58 → 20:09 and 20:09 → 21:30.
    expect(signals.gaps.map(g => g.minutes)).toEqual([11, 81]);
  });

  it('is null for something that is not a signals read', () => {
    expect(readSignals(null)).toBeNull();
    expect(readSignals({ hello: 1 })).toBeNull();
    expect(readSignals({ points: [] })).not.toBeNull();
  });

  it('finds gaps over five minutes only', () => {
    const gaps = findGaps([
      { at: ist('10:00'), lat: 1, lng: 1 },
      { at: ist('10:05'), lat: 1, lng: 1 },
      { at: ist('10:11'), lat: 2, lng: 2 },
    ]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ minutes: 6, fromPoint: { lat: 1, lng: 1 }, toPoint: { lat: 2, lng: 2 } });
  });
});

describe('route-history signals', () => {
  it('reads the map dots and keeps a history without them null', () => {
    const history = readRouteHistory({
      segments: [],
      summary: {},
      signals: {
        points: [{ lat: 17.5, lng: 82.8, at: ist('20:09'), accuracyM: 12, source: 'native' }],
        gaps: [{ from: ist('20:09'), to: ist('21:30'), minutes: 81, fromPoint: { lat: 17.5, lng: 82.8 }, toPoint: { lat: 17.6, lng: 82.9 } }],
      },
    })!;
    expect(history.signals?.points).toEqual([
      { lat: 17.5, lng: 82.8, at: ist('20:09'), accuracyM: 12, source: 'native' },
    ]);
    expect(history.signals?.gaps[0].toPoint).toEqual({ lat: 17.6, lng: 82.9 });
    expect(readRouteHistory({ segments: [], summary: {} })!.signals).toBeNull();
    expect(readMapSignals({ gaps: [] })).toBeNull();
  });
});

describe('summary chips', () => {
  const signals = readSignals(PAYLOAD, Date.parse(ist('21:45')))!;

  it('reads in order with the coverage tone', () => {
    const chips = summaryChips(signals.summary, Date.parse(ist('21:32')), true);
    expect(chips.map(c => c.text)).toEqual([
      'Last signal 2 min ago',
      'Points 3',
      'Heartbeats 2',
      'Longest gap 1 h 21 min',
      '5-min coverage 86%',
    ]);
    expect(chips.map(c => c.tone)).toEqual(['neutral', 'neutral', 'neutral', 'neutral', 'amber']);
  });

  it('turns the last signal red past five minutes only while one is expected', () => {
    const later = Date.parse(ist('21:40'));
    expect(summaryChips(signals.summary, later, true)[0]).toEqual({
      key: 'last',
      text: 'Last signal 10 min ago',
      tone: 'red',
    });
    expect(summaryChips(signals.summary, later, false)[0].tone).toBe('neutral');
  });

  it('says so when there is nothing yet', () => {
    const empty = readSignals({ points: [], summary: {} }, Date.parse(AT))!;
    expect(summaryChips(empty.summary, Date.parse(AT), true).map(c => c.text)).toEqual([
      'No signal yet',
      'Points 0',
      'Heartbeats 0',
      'No gap over 5 min',
      '5-min coverage —',
    ]);
  });

  it('writes the live card line', () => {
    const at = Date.parse(ist('21:30')) + 40_000;
    expect(liveSignalLine(signals.summary, at, 'today')).toEqual({
      text: 'Last GPS signal 40 s ago · 5-min coverage today 86%',
      alert: false,
      tone: 'amber',
    });
    expect(liveSignalLine(signals.summary, Date.parse(ist('22:00')), 'trip')).toMatchObject({
      text: 'Last GPS signal 30 min ago · 5-min coverage this trip 86%',
      alert: true,
    });
  });
});

describe('hourly strip', () => {
  const day = '2026-10-05';
  const points = [ist('20:00'), ist('20:05'), ist('20:10'), ist('20:15'), ist('20:20'), ist('20:25'), ist('20:30'), ist('20:35'), ist('20:40'), ist('20:45'), ist('20:50'), ist('20:55')].map(at => ({ at, lat: 1, lng: 1 })) as unknown as Signals['points'];

  it('lays a day out as 24 India-time hours, not-yet-due hours empty', () => {
    const now = Date.parse(ist('21:30'));
    const cells = hourlyStrip({ points, gaps: [], from: null, to: null }, { kind: 'day', day }, now);
    expect(cells).toHaveLength(24);
    expect(cells[0].hour).toBe('00');
    expect(cells[20]).toMatchObject({ hour: '20', expected: 12, covered: 12, pct: 100, tone: 'green', gap: false });
    expect(cells[20].title).toBe('20:00–21:00 · 100% of 5-min slots');
    // 21:00–21:30 is due (6 slots), nothing in it.
    expect(cells[21]).toMatchObject({ expected: 6, covered: 0, pct: 0, tone: 'red' });
    expect(cells[22]).toMatchObject({ expected: 0, pct: null, tone: 'empty' });
    expect(cells[22].title).toBe('22:00–23:00 · not due yet');
  });

  it('colours an hour red wherever a gap over five minutes fell', () => {
    const gaps = [{ from: ist('20:55'), to: ist('21:03'), minutes: 8, fromPoint: null, toPoint: null }];
    const cells = hourlyStrip({ points, gaps, from: null, to: null }, { kind: 'day', day }, Date.parse(ist('23:59')));
    expect(cells[20]).toMatchObject({ pct: 100, gap: true, tone: 'red' });
    expect(cells[20].title).toBe('20:00–21:00 · 100% of 5-min slots · gap over 5 min');
    expect(cells[19]).toMatchObject({ gap: false, pct: 0 });
  });

  it('covers a trip hour by hour, with the date at the start and each midnight', () => {
    const cells = hourlyStrip(
      { points, gaps: [], from: null, to: null },
      { kind: 'trip', from: ist('22:20'), to: ist('01:10', '2026-10-06') },
      Date.parse(ist('09:00', '2026-10-06')),
    );
    expect(cells.map(c => c.hour)).toEqual(['22', '23', '00', '01']);
    expect(cells.map(c => c.day)).toEqual(['5 Oct', null, '6 Oct', null]);
    expect(cells[0].expected).toBe(8); // 22:20 … 22:55
    expect(cells[3].expected).toBe(2); // 01:00, 01:05
  });

  it('is empty without a window', () => {
    expect(hourlyStrip({ points: [], gaps: [], from: null, to: null }, { kind: 'trip', from: null, to: null }, 0)).toEqual([]);
    expect(hourlyStrip({ points: [], gaps: [], from: null, to: null }, { kind: 'day', day: 'x' }, 0)).toEqual([]);
  });
});

describe('the log', () => {
  const signals = readSignals(PAYLOAD, Date.parse(ist('21:45')))!;

  it('merges fixes and heartbeats newest first, in words', () => {
    const rows = signalLog(signals);
    expect(rows.map(r => `${r.kind}:${r.time}`)).toEqual([
      'point:21:30:00',
      'heartbeat:20:50:00',
      'heartbeat:20:40:00',
      'point:20:09:00',
      'point:19:58:00',
    ]);
    expect(rows[0]).toMatchObject({
      where: '17.60000, 82.90000',
      accuracy: '±240 m',
      wide: true,
      speed: '—',
      sourceText: 'Phone app',
      delay: '10 min',
      late: true,
      replay: true,
    });
    expect(rows[2]).toMatchObject({ text: 'Phone alive · GPS switched off', lastFix: 'last fix 20:09' });
    expect(rows[1]).toMatchObject({ lastFix: 'no fix yet' });
    expect(rows[3]).toMatchObject({ speed: '42 km/h', sourceText: 'Phone service', late: false, reference: 'SMT181' });
  });

  it('lists gaps newest first', () => {
    const rows = gapRows([
      { from: ist('10:00'), to: ist('10:20'), minutes: 20, fromPoint: null, toPoint: null },
      { from: ist('20:09'), to: ist('21:30'), minutes: 81, fromPoint: null, toPoint: null },
    ]);
    expect(rows.map(r => r.label)).toEqual([
      'No signal 20:09 → 21:30 · 1 h 21 min',
      'No signal 10:00 → 10:20 · 20 min',
    ]);
  });

  it('dates a same-day gap only in a list that spans more than one day', () => {
    const oneDay = gapRows([
      { from: ist('10:00'), to: ist('10:20'), minutes: 20, fromPoint: null, toPoint: null },
    ]);
    expect(oneDay[0]).toMatchObject({ day: '5 Oct', sameDay: true, manyDays: false });
    const twoDays = gapRows([
      { from: ist('23:40'), to: ist('00:10', '2026-10-06'), minutes: 30, fromPoint: null, toPoint: null },
      { from: ist('09:00', '2026-10-06'), to: ist('09:20', '2026-10-06'), minutes: 20, fromPoint: null, toPoint: null },
    ]);
    expect(twoDays.map(r => [r.day, r.sameDay, r.manyDays])).toEqual([
      ['6 Oct', true, true],
      ['5 Oct', false, true],
    ]);
    expect(twoDays[1].label).toBe('No signal 5 Oct 23:40 → 6 Oct 00:10 · 30 min');
  });

  it('pages, clamped', () => {
    const rows = Array.from({ length: 120 }, (_, i) => i);
    expect(pageOf(rows, 0)).toMatchObject({ page: 0, pages: 3, first: 1, last: 50 });
    expect(pageOf(rows, 2)).toMatchObject({ page: 2, first: 101, last: 120 });
    expect(pageOf(rows, 9).page).toBe(2);
    expect(pageOf([], 0)).toMatchObject({ pages: 1, first: 0, last: 0, rows: [] });
  });
});

describe('the map', () => {
  it('draws the phone navy, the unit teal, replayed or late faded, unsure ringed', () => {
    expect(pointStyle({ source: 'native', accuracyM: 12 })).toEqual({
      colour: PHONE_NAVY,
      faded: false,
      opacity: 0.95,
      radius: 3.5,
      ring: false,
      ringRadius: 8,
    });
    expect(pointStyle({ source: 'gps', accuracyM: 8 }).colour).toBe(UNIT_TEAL);
    expect(pointStyle({ source: 'app', accuracyM: 30, replay: true })).toMatchObject({ faded: true, opacity: 0.4 });
    expect(pointStyle({ source: 'app', accuracyM: 30, delaySec: 300 }).faded).toBe(true);
    expect(pointStyle({ source: 'app', accuracyM: 30, delaySec: 30 }).faded).toBe(false);
    expect(pointStyle({ source: 'app', accuracyM: 101 }).ring).toBe(true);
    expect(pointStyle({ source: 'app', accuracyM: 100 }).ring).toBe(false);
    expect(pointStyle({ source: 'app', accuracyM: null }).ring).toBe(false);
  });

  it('describes a tapped dot', () => {
    expect(
      pointDetail({ lat: 1, lng: 1, at: AT, accuracyM: 12, source: 'native', speedKph: 41.6, delaySec: 300, replay: true }),
    ).toEqual({
      title: '20:09:41 IST · 5 Oct',
      rows: [
        ['Source', 'Driver phone · background service'],
        ['Accuracy', '±12 m'],
        ['Speed', '42 km/h'],
        ['Delay', '5 min'],
      ],
      badges: ['Replayed', 'Late'],
    });
    expect(pointDetail({ lat: 1, lng: 1, at: AT, accuracyM: null, source: 'gps' }).rows).toEqual([
      ['Source', 'Lorry GPS unit'],
      ['Accuracy', '—'],
      ['Speed', '—'],
      ['Delay', '—'],
    ]);
  });

  it('thins a long run of dots evenly, keeping both ends', () => {
    const many = Array.from({ length: 1000 }, (_, i) => i);
    const thin = thinPoints(many, 11);
    expect(thin).toHaveLength(11);
    expect(thin[0]).toBe(0);
    expect(thin[10]).toBe(999);
    expect(thinPoints([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  it('remembers the toggle per user', () => {
    expect(showPointsKey('u1')).toBe('smt.routeHistory.gpsPoints:u1');
    expect(showPointsKey(null)).toBe('smt.routeHistory.gpsPoints:anon');
  });
});

// Keeps the shape honest for the screens.
export type _S = Signals;
