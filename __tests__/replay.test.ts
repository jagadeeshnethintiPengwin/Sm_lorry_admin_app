/**
 * Full-trip replay: reading the server's answer, where the lorry is at any
 * moment (holds included), which way it faces, the driven line cut at the
 * replay position, distance so far, "skip stops", the speeds and the IST clock.
 */
import {
  BODY_MAX_LAG,
  BODY_REFRESH_MS,
  REPLAY_SPEEDS,
  advance,
  bearing,
  boundsOf,
  buildTrack,
  defaultSpeed,
  distanceSoFar,
  formatMinutes,
  formatReplayKm,
  fractionOf,
  haversineKm,
  headLine,
  istClock,
  istDateTime,
  istDay,
  marksOf,
  mergeIntervals,
  moveClock,
  nextBodyIndex,
  playedBody,
  positionAt,
  readPoints,
  readReplay,
  remainingFrom,
  sameIstDay,
  segmentAt,
  skipAhead,
  speedOf,
  stillIntervals,
  stopAt,
  summaryChips,
  timeAt,
  trackSplit,
  type ReplayPoint,
  type ReplayStop,
} from '../src/utils/replay';

/** Google's polyline encoding, for a planned route in the fixture. */
/* eslint-disable no-bitwise */
function encode(points: Array<[number, number]>): string {
  let last = [0, 0];
  let out = '';
  const chunk = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    let str = '';
    while (v >= 0x20) {
      str += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return str + String.fromCharCode(v + 63);
  };
  for (const [lat, lng] of points) {
    const e = [Math.round(lat * 1e5), Math.round(lng * 1e5)];
    out += chunk(e[0] - last[0]) + chunk(e[1] - last[1]);
    last = e;
  }
  return out;
}
/* eslint-enable no-bitwise */

const MIN = 60_000;
const T0 = Date.parse('2026-09-26T04:30:00Z'); // 10:00 AM IST

/**
 * A lorry heading east along a parallel: 0.01° of longitude ≈ 1.1 km at 17°N.
 *   p0 10:00 → p1 10:10 → p2 10:20, parked until 10:50 (hold) → p4 11:00
 */
const P: ReplayPoint[] = [
  { lat: 17, lng: 78.0, t: T0, v: 0, src: 'gps' },
  { lat: 17, lng: 78.01, t: T0 + 10 * MIN, v: 6, src: 'gps' },
  { lat: 17, lng: 78.02, t: T0 + 20 * MIN, v: null, src: 'phone' },
  { lat: 17, lng: 78.02, t: T0 + 50 * MIN, v: 0, src: 'gps', hold: true },
  { lat: 17, lng: 78.03, t: T0 + 60 * MIN, v: 7, src: 'gps' },
];
const track = () => buildTrack(P, { from: T0, to: T0 + 60 * MIN });

describe('readReplay', () => {
  const answer = {
    trip: {
      id: 't1',
      reference: 'TR-2026-8836',
      status: 'DELIVERED',
      vehicle: 'AP 31 XX 1234',
      driver: 'Ramesh',
      startedAt: '2026-09-26T04:25:00Z',
      deliveredAt: '2026-09-26T05:40:00Z',
    },
    pickup: { lat: 17, lng: 78 },
    drop: { lat: 0, lng: 0 },
    plannedRoute: encode([
      [17, 78],
      [17, 78.05],
    ]),
    halts: [
      {
        lat: 17,
        lng: 78.02,
        startedAt: '2026-09-26T04:50:00Z',
        endedAt: '2026-09-26T05:20:00Z',
        minutes: 30,
        place: 'Dhaba',
        ongoing: false,
      },
      [17.1, 78.1, '2026-09-26T06:00:00Z', null, 12, 'Toll'],
      { lat: 'x', lng: 1, startedAt: 'nope' },
    ],
    source: 'live',
    window: { from: '2026-09-26T04:25:00Z', to: '2026-09-26T05:40:00Z' },
    points: [
      { lat: 17, lng: 78.01, t: T0 + 10 * MIN, v: 6, src: 'gps' },
      { lat: 17, lng: 78.0, t: T0, v: 0, src: 'gps' },
      { lat: 'bad', lng: 78, t: T0 + 5 * MIN },
      { lat: 17, lng: 78.02, t: T0 + 10 * MIN, v: 9, src: 'phone' }, // same instant — dropped
      { lat: 17.5, lng: 78.5, t: T0 + 40 * MIN, v: 0, src: 'gps', hold: true },
    ],
    stops: [
      { lat: 17, lng: 78.02, from: '2026-09-26T05:20:00Z', to: '2026-09-26T05:30:00Z', minutes: 10, place: null },
      { lat: 17, lng: 78.01, from: '2026-09-26T04:40:00Z', to: '2026-09-26T04:45:00Z', place: 'Gate' },
    ],
    summary: { distanceKm: '2.3', durationMinutes: 75, drivingMinutes: 40, stoppedMinutes: 35, stoppages: 2, avgMovingKph: 3.4, maxKph: 9 },
  };

  it('is null for anything that is not a replay', () => {
    expect(readReplay(null)).toBeNull();
    expect(readReplay('')).toBeNull();
    expect(readReplay([])).toBeNull();
  });

  it('reads every part, defensively', () => {
    const r = readReplay(answer)!;
    expect(r.trip.reference).toBe('TR-2026-8836');
    expect(r.trip.startedAt).toBe(Date.parse('2026-09-26T04:25:00Z'));
    expect(r.pickup).toEqual({ latitude: 17, longitude: 78 });
    expect(r.drop).toBeNull(); // Null Island is no drop
    expect(r.planned).toHaveLength(2);
    expect(r.halts).toHaveLength(2);
    expect(r.halts[1]).toMatchObject({ place: 'Toll', minutes: 12, endedAt: null });
    expect(r.source).toBe('live');
    expect(r.summary?.distanceKm).toBe(2.3);
    // Stops in time order, minutes worked out when missing.
    expect(r.stops.map(s => s.place)).toEqual(['Gate', null]);
    expect(r.stops[0].minutes).toBe(5);
  });

  it('keeps readable points only, in order, one per instant', () => {
    const r = readReplay(answer)!;
    expect(r.points.map(p => p.t)).toEqual([T0, T0 + 10 * MIN, T0 + 40 * MIN]);
    expect(r.points[1].src).toBe('gps');
  });

  it('pins a hold to the point before it', () => {
    const r = readReplay(answer)!;
    expect(r.points[2]).toMatchObject({ lat: 17, lng: 78.01, hold: true });
  });

  it('widens the window to cover every point', () => {
    const r = readReplay({ ...answer, window: { from: T0 + 5 * MIN, to: T0 + 6 * MIN } })!;
    expect(r.window).toEqual({ from: T0, to: T0 + 40 * MIN });
  });

  it('copes with an empty trail', () => {
    const r = readReplay({ trip: {}, points: [], window: {} })!;
    expect(r.points).toEqual([]);
    expect(r.window).toEqual({ from: 0, to: 0 });
    expect(r.summary).toBeNull();
    expect(r.planned).toEqual([]);
  });
});

describe('readPoints', () => {
  it('drops the hold flag from a first point — there is nothing before it to hold at', () => {
    const [first] = readPoints([{ lat: 17, lng: 78, t: 1, v: 0, src: 'gps', hold: true }]);
    expect(first.hold).toBeUndefined();
  });

  it('reads a negative or missing speed as unknown', () => {
    const pts = readPoints([
      { lat: 17, lng: 78, t: 1, v: -3 },
      { lat: 17, lng: 78.1, t: 2 },
    ]);
    expect(pts.map(p => p.v)).toEqual([null, null]);
  });
});

describe('buildTrack', () => {
  it('measures the track, a hold adding nothing', () => {
    const tr = track();
    expect(tr.cumKm[0]).toBe(0);
    expect(tr.cumKm[1]).toBeCloseTo(haversineKm(P[0], P[1]), 6);
    expect(tr.cumKm[3]).toBe(tr.cumKm[2]); // the hold
    expect(tr.totalKm).toBeCloseTo(3 * haversineKm(P[0], P[1]), 3);
  });

  it('faces the way it drives, and keeps facing that way while parked', () => {
    const tr = track();
    expect(tr.headings[0]).toBeCloseTo(90, 0);
    expect(tr.headings[2]).toBeCloseTo(90, 0); // the hold leg keeps the last heading
    expect(tr.headings[tr.headings.length - 1]).toBeCloseTo(90, 0);
  });

  it('never narrows the window below the points', () => {
    const tr = buildTrack(P, { from: T0 + MIN, to: T0 + 2 * MIN });
    expect(tr.start).toBe(T0);
    expect(tr.end).toBe(T0 + 60 * MIN);
  });

  it('back-fills the heading before the first real move', () => {
    const tr = buildTrack(
      [
        { lat: 17, lng: 78, t: 0, v: 0, src: 'gps' },
        { lat: 17.00001, lng: 78, t: 1000, v: 0, src: 'gps' }, // ~1 m wander
        { lat: 17.01, lng: 78, t: 2000, v: 0, src: 'gps' }, // north
      ],
      { from: 0, to: 2000 },
    );
    expect(tr.headings[0]).toBeCloseTo(0, 0);
  });
});

describe('bearing', () => {
  it('reads the compass', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(0, 3);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 3);
    expect(bearing({ lat: 0, lng: 0 }, { lat: -1, lng: 0 })).toBeCloseTo(180, 3);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: -1 })).toBeCloseTo(270, 3);
  });
});

describe('segmentAt', () => {
  const times = [0, 10, 20, 30];
  it('finds the leg the clock is on', () => {
    expect(segmentAt(times, -5)).toBe(0);
    expect(segmentAt(times, 0)).toBe(0);
    expect(segmentAt(times, 9.9)).toBe(0);
    expect(segmentAt(times, 10)).toBe(1);
    expect(segmentAt(times, 25)).toBe(2);
    expect(segmentAt(times, 30)).toBe(2);
    expect(segmentAt(times, 99)).toBe(2);
    expect(segmentAt([], 1)).toBe(-1);
    expect(segmentAt([5], 1)).toBe(0);
  });
});

describe('positionAt', () => {
  it('interpolates between readings', () => {
    const pos = positionAt(track(), T0 + 5 * MIN)!;
    expect(pos.index).toBe(0);
    expect(pos.longitude).toBeCloseTo(78.005, 6);
    expect(pos.latitude).toBe(17);
    expect(pos.phase).toBe('moving');
    expect(pos.speedKph).toBe(6); // the speed that got it to p1
    expect(pos.km).toBeCloseTo(haversineKm(P[0], P[1]) / 2, 6);
    expect(pos.heading).toBeCloseTo(90, 0);
  });

  it('works the speed out when the reading has none', () => {
    const pos = positionAt(track(), T0 + 15 * MIN)!;
    const km = haversineKm(P[1], P[2]);
    expect(pos.speedKph).toBe(Math.round(km / (10 / 60)));
    expect(pos.src).toBe('phone');
  });

  it('stays exactly put across a hold', () => {
    const tr = track();
    for (const minutes of [20, 25, 35, 49.9]) {
      const pos = positionAt(tr, T0 + minutes * MIN)!;
      expect(pos.longitude).toBe(78.02);
      expect(pos.phase).toBe('still');
      expect(pos.speedKph).toBe(0);
      expect(pos.km).toBeCloseTo(tr.cumKm[2], 9);
    }
  });

  it('moves again after the hold', () => {
    const pos = positionAt(track(), T0 + 55 * MIN)!;
    expect(pos.index).toBe(3);
    expect(pos.longitude).toBeCloseTo(78.025, 6);
    expect(pos.phase).toBe('moving');
  });

  it('waits at the first reading and rests at the last', () => {
    const tr = track();
    const before = positionAt(tr, T0 - MIN)!;
    expect(before).toMatchObject({ index: 0, phase: 'before', speedKph: 0, km: 0 });
    const after = positionAt(tr, T0 + 90 * MIN)!;
    expect(after).toMatchObject({ index: 4, phase: 'after', speedKph: 0 });
    expect(after.km).toBeCloseTo(tr.totalKm, 9);
    expect(after.longitude).toBe(78.03);
  });

  it('is null for an empty track, and still for a single reading', () => {
    expect(positionAt(buildTrack([], { from: 0, to: 0 }), 5)).toBeNull();
    const one = buildTrack([P[0]], { from: T0, to: T0 });
    expect(positionAt(one, T0)?.phase).toBe('still');
  });
});

describe('the split', () => {
  const coords = track().coords;
  const head = { latitude: 17, longitude: 78.025 };

  it('lets the body trail the lorry, then catch up', () => {
    expect(nextBodyIndex(10, 12, 0)).toBe(10);
    expect(nextBodyIndex(10, 12, BODY_REFRESH_MS)).toBe(12);
    expect(nextBodyIndex(10, 10 + BODY_MAX_LAG + 1, 0)).toBe(10 + BODY_MAX_LAG + 1);
    // Scrubbing back pulls it back at once.
    expect(nextBodyIndex(10, 4, 0)).toBe(4);
  });

  it('cuts the line into played, head and still to come', () => {
    const split = trackSplit(coords, 3, head, 1);
    expect(split.played).toEqual(coords.slice(0, 2));
    expect(split.head).toEqual([...coords.slice(1, 4), head]);
    expect(split.remaining).toEqual(coords.slice(1));
    // Played + head run unbroken from the start to the lorry.
    expect([...split.played, ...split.head.slice(1)]).toEqual([...coords.slice(0, 4), head]);
  });

  it('never draws played line ahead of the lorry', () => {
    const split = trackSplit(coords, 1, head, 3);
    expect(split.played).toEqual(coords.slice(0, 2));
    expect(split.head).toEqual([coords[1], head]);
  });

  it('draws nothing played at the start and nothing to come at the end', () => {
    expect(playedBody(coords, 0)).toEqual([]);
    expect(remainingFrom(coords, coords.length - 1)).toEqual([]);
    expect(remainingFrom(coords, 0)).toEqual(coords);
  });

  it('moves the clock: held to the window, body trailing then settling', () => {
    const tr = track();
    let clock = moveClock(null, tr, T0 - 99 * MIN, 1000);
    expect(clock).toEqual({ t: T0, body: 0, bodyAt: 1000 });
    // 55 min in is leg 3; the body may trail for a moment…
    clock = moveClock(clock, tr, T0 + 55 * MIN, 1100);
    expect(clock.t).toBe(T0 + 55 * MIN);
    expect(clock.body).toBe(0);
    // …and catches up once the refresh time has passed.
    clock = moveClock(clock, tr, T0 + 56 * MIN, 1000 + BODY_REFRESH_MS);
    expect(clock.body).toBe(3);
    expect(clock.bodyAt).toBe(1000 + BODY_REFRESH_MS);
    // Settling pulls it up at once; past the end it rests on the last point.
    const settled = moveClock({ t: T0, body: 0, bodyAt: 5000 }, tr, T0 + 99 * MIN, 5001, true);
    expect(settled).toEqual({ t: T0 + 60 * MIN, body: 4, bodyAt: 5001 });
    // Scrubbing back never leaves the body ahead of the lorry.
    expect(moveClock(settled, tr, T0 + 5 * MIN, 5002).body).toBe(0);
  });

  it('keeps the head at two points or more, so the native line is never torn down', () => {
    expect(headLine(coords, 2, 2, coords[2])).toHaveLength(2);
    expect(headLine([], 0, 0, head)).toEqual([]);
  });
});

describe('distanceSoFar', () => {
  it('scales the track onto the server total', () => {
    const tr = track();
    const half = positionAt(tr, T0 + 10 * MIN)!;
    const { soFarKm, totalKm } = distanceSoFar(tr, half, 30);
    expect(totalKm).toBe(30);
    expect(soFarKm).toBeCloseTo(10, 6); // a third of the way
    const end = positionAt(tr, T0 + 60 * MIN)!;
    expect(distanceSoFar(tr, end, 30).soFarKm).toBeCloseTo(30, 9);
  });

  it('falls back to the track itself without a server total', () => {
    const tr = track();
    expect(distanceSoFar(tr, null, 0)).toEqual({ soFarKm: 0, totalKm: tr.totalKm });
  });
});

describe('skip stops', () => {
  const stops: ReplayStop[] = [
    { lat: 17, lng: 78.01, from: T0 + 10 * MIN, to: T0 + 12 * MIN, minutes: 2, place: 'Gate' },
  ];

  it('merges overlapping and touching intervals', () => {
    expect(
      mergeIntervals([
        { from: 5, to: 8 },
        { from: 0, to: 2 },
        { from: 2, to: 3 },
        { from: 7, to: 10 },
        { from: 4, to: 4 },
      ]),
    ).toEqual([
      { from: 0, to: 3 },
      { from: 5, to: 10 },
    ]);
  });

  it('skips stops, holds and the dead air round the readings', () => {
    const tr = buildTrack(P, { from: T0 - 5 * MIN, to: T0 + 70 * MIN });
    expect(stillIntervals(tr, stops)).toEqual([
      { from: T0 - 5 * MIN, to: T0 },
      { from: T0 + 10 * MIN, to: T0 + 12 * MIN },
      { from: T0 + 20 * MIN, to: T0 + 50 * MIN },
      { from: T0 + 60 * MIN, to: T0 + 70 * MIN },
    ]);
  });

  const intervals = [
    { from: 10, to: 20 },
    { from: 30, to: 40 },
  ];

  it('steps out of a stop', () => {
    expect(skipAhead(5, intervals)).toBe(5);
    expect(skipAhead(10, intervals)).toBe(20);
    expect(skipAhead(15, intervals)).toBe(20);
    expect(skipAhead(20, intervals)).toBe(20);
  });

  it('spends only moving time', () => {
    expect(advance(0, 5)).toBe(5);
    expect(advance(0, 5, intervals)).toBe(5);
    expect(advance(5, 10, intervals)).toBe(25); // 5 to the stop, jump it, 5 more
    expect(advance(5, 20, intervals)).toBe(45); // both stops jumped
    expect(advance(15, 3, intervals)).toBe(23); // starting inside a stop
    expect(advance(5, 5, intervals)).toBe(20); // landing on a stop jumps it
    expect(advance(0, 0, intervals)).toBe(0);
  });

  it('finds the stop the replay is in', () => {
    expect(stopAt(stops, T0 + 11 * MIN)?.place).toBe('Gate');
    expect(stopAt(stops, T0 + 12 * MIN)).toBeNull();
  });

  it('marks stops on the scrubber as fractions', () => {
    expect(marksOf(stops, T0, T0 + 20 * MIN)).toEqual([{ from: 0.5, to: 0.6 }]);
    expect(marksOf(stops, T0, T0)).toEqual([]);
  });
});

describe('the clock', () => {
  it('offers the five presets', () => {
    expect(REPLAY_SPEEDS.map(s => s.label)).toEqual([
      '1 min/s',
      '5 min/s',
      '15 min/s',
      '30 min/s',
      '1 h/s',
    ]);
    expect(speedOf('15m')).toBe(15 * MIN);
  });

  it('opens on a speed that plays the trip in about a minute and a half', () => {
    expect(defaultSpeed(60 * MIN)).toBe('1m');
    expect(defaultSpeed(6 * 60 * MIN)).toBe('5m');
    expect(defaultSpeed(20 * 60 * MIN)).toBe('15m');
    expect(defaultSpeed(40 * 60 * MIN)).toBe('30m');
    expect(defaultSpeed(10 * 24 * 60 * MIN)).toBe('1h');
  });

  it('maps the scrubber to the window and back', () => {
    expect(fractionOf(15, 10, 20)).toBe(0.5);
    expect(fractionOf(5, 10, 20)).toBe(0);
    expect(fractionOf(5, 10, 10)).toBe(0);
    expect(timeAt(0.25, 100, 200)).toBe(125);
    expect(timeAt(2, 100, 200)).toBe(200);
  });
});

describe('words', () => {
  it('tells the time in IST, whatever the phone is set to', () => {
    const t = Date.parse('2026-09-26T05:12:00Z');
    expect(istClock(t)).toBe('10:42 AM');
    expect(istDay(t)).toBe('Sat 26 Sep');
    expect(istDateTime(t)).toBe('Sat 26 Sep · 10:42 AM');
    // Past midnight in India while it is still the 26th in UTC.
    const late = Date.parse('2026-09-26T19:00:00Z');
    expect(istClock(late)).toBe('12:30 AM');
    expect(istDay(late)).toBe('Sun 27 Sep');
    expect(istClock(Date.parse('2026-09-26T06:30:00Z'))).toBe('12:00 PM');
    expect(sameIstDay(t, late)).toBe(false);
    expect(istClock(NaN)).toBe('—');
  });

  it('says how long', () => {
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(60)).toBe('1 h');
    expect(formatMinutes(125)).toBe('2 h 5 min');
    expect(formatMinutes(1500)).toBe('1 d 1 h');
    expect(formatMinutes(2880)).toBe('2 d');
  });

  it('says how far', () => {
    expect(formatReplayKm(12.46)).toBe('12.5 km');
    expect(formatReplayKm(40)).toBe('40 km');
    expect(formatReplayKm(-3)).toBe('0 km');
  });

  it('builds the summary chips in the web replay\'s words, a dash for a speed it does not know', () => {
    expect(summaryChips(null)).toEqual([]);
    const chips = summaryChips({
      distanceKm: 418.2,
      durationMinutes: 860,
      drivingMinutes: 545,
      stoppedMinutes: 315,
      stoppages: 6,
      avgMovingKph: 46,
      maxKph: 0,
    });
    expect(chips.map(c => c.key)).toEqual([
      'distance',
      'duration',
      'driving',
      'stopped',
      'stoppages',
      'avg',
      'max',
    ]);
    expect(chips.map(c => c.label)).toEqual([
      'Distance',
      'Duration',
      'Driving',
      'Stopped',
      'Stoppages',
      'Avg moving',
      'Top speed',
    ]);
    expect(chips[1].value).toBe('14 h 20 min');
    expect(chips[4].value).toBe('6');
    expect(chips[5].value).toBe('46 km/h');
    expect(chips[6].value).toBe('—');
  });

  it('frames everything worth seeing in two corners', () => {
    expect(boundsOf([])).toEqual([]);
    expect(boundsOf([null, { latitude: 1, longitude: 2 }])).toEqual([{ latitude: 1, longitude: 2 }]);
    expect(
      boundsOf([
        { latitude: 1, longitude: 5 },
        { latitude: 3, longitude: 2 },
        undefined,
      ]),
    ).toEqual([
      { latitude: 1, longitude: 2 },
      { latitude: 3, longitude: 5 },
    ]);
  });
});
