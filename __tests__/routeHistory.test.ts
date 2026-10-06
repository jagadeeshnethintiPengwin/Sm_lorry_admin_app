/**
 * Route History's pure part: reading the payload (the path's `est` points
 * and `breaks` kept lined up, ongoing stretches, order and numbering), the
 * words and India-time stamps the panel prints, the stops tab's order, the
 * "older server" 404, and where the map centres a picked stop under its card.
 */
import {
  centreBelowCard,
  emptyHistoryText,
  isRouteHistoryMissing,
  istClock,
  istStamp,
  kmText,
  lengthTone,
  longestStop,
  orderStops,
  rangeText,
  readPath,
  readRouteHistory,
  spanLabel,
  stopNeighbours,
  stopWhen,
  timelineText,
  type RouteHistoryStop,
} from '../src/utils/routeHistory';
import { dayWindow, istDayStart } from '../src/screens/tracking/replayWindows';

/** What the API client rejects with — a message and the HTTP status. */
class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** IST wall-clock → ISO instant (UTC). */
const ist = (day: string, time: string) =>
  new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();

const stopRaw = (n: number, start: string, end: string, minutes: number, extra = {}) => ({
  kind: 'stop',
  number: n,
  startedAt: ist('2026-10-04', start),
  endedAt: ist('2026-10-04', end),
  minutes,
  lat: 17.7 + n / 100,
  lng: 83.2 + n / 100,
  place: `Place ${n}`,
  ongoing: false,
  ...extra,
});
const driveRaw = (start: string, end: string, minutes: number, km: number, extra = {}) => ({
  kind: 'drive',
  startedAt: ist('2026-10-04', start),
  endedAt: ist('2026-10-04', end),
  minutes,
  km,
  ongoing: false,
  ...extra,
});

describe('readRouteHistory', () => {
  const payload = {
    tripId: 't1',
    reference: 'SMT-101',
    registration: 'AP31TE6165',
    live: true,
    from: ist('2026-10-04', '08:00'),
    to: ist('2026-10-04', '12:00'),
    summary: { km: 41.55, runningMinutes: 105, stops: 2, stoppedMinutes: 861 },
    // Sent oldest first on purpose — the reader puts the newest first.
    segments: [
      driveRaw('08:00', '09:00', 60, 30),
      stopRaw(1, '09:00', '09:30', 30),
      driveRaw('09:30', '10:15', 45, 11.55),
      stopRaw(2, '10:15', '12:00', 105, { ongoing: true }),
    ],
    stops: [stopRaw(2, '10:15', '12:00', 105, { ongoing: true }), stopRaw(1, '09:00', '09:30', 30)],
    path: [
      { lat: 17.7, lng: 83.2 },
      { lat: 17.71, lng: 83.21, est: true },
      { lat: 17.72, lng: 83.22 },
      { lat: 17.73, lng: 83.23 },
    ],
    breaks: [3],
  };

  it('reads totals, the ongoing stretch, and the order of segments and stops', () => {
    const history = readRouteHistory(payload)!;
    expect(history.tripId).toBe('t1');
    expect(history.live).toBe(true);
    expect(history.summary).toEqual({ km: 41.55, runningMinutes: 105, stops: 2, stoppedMinutes: 861 });
    // Newest first on the timeline…
    expect(history.segments.map(s => s.kind)).toEqual(['stop', 'drive', 'stop', 'drive']);
    expect(history.segments[0]).toMatchObject({ kind: 'stop', number: 2, ongoing: true });
    expect(history.segments[1]).toMatchObject({ kind: 'drive', km: 11.55, ongoing: false });
    // …oldest first for the pins.
    expect(history.stops.map(s => s.number)).toEqual([1, 2]);
    expect(history.stops[1].ongoing).toBe(true);
  });

  it('keeps the guessed road marked `est` and the holes where they begin', () => {
    const history = readRouteHistory(payload)!;
    expect(history.path).toEqual([
      { latitude: 17.7, longitude: 83.2 },
      { latitude: 17.71, longitude: 83.21, est: true },
      { latitude: 17.72, longitude: 83.22 },
      { latitude: 17.73, longitude: 83.23 },
    ]);
    expect(history.breaks).toEqual([3]);
  });

  it('moves the breaks with the points it has to drop, and discards the impossible ones', () => {
    const { path, breaks } = readPath(
      [
        { lat: 17.7, lng: 83.2 },
        { lat: 'x', lng: 83.21 }, // dropped
        { lat: 17.72, lng: 83.22 },
        { lat: 0, lng: 0 }, // no fix — dropped
        { lat: 17.74, lng: 83.24 },
        { lat: 17.75, lng: 83.25 },
      ],
      [2, 3, 0, 9, 1.5, -1, 5],
    );
    expect(path).toHaveLength(4);
    // raw 2 → 1; raw 3 (dropped) → the next kept point, raw 4 → 2; raw 5 → 3.
    expect(breaks).toEqual([1, 2, 3]);
  });

  it('numbers stops it was sent without numbers, and adds up a missing summary', () => {
    const history = readRouteHistory({
      live: false,
      segments: [
        driveRaw('08:00', '09:00', 60, 20.5),
        { ...stopRaw(0, '09:00', '09:20', 20), number: undefined },
        driveRaw('09:20', '10:00', 40, 10),
        { ...stopRaw(0, '10:00', '10:05', 5), number: null },
      ],
    })!;
    expect(history.stops.map(s => s.number)).toEqual([1, 2]);
    expect(history.segments.filter(s => s.kind === 'stop').map(s => (s as RouteHistoryStop).number)).toEqual([2, 1]);
    expect(history.summary).toEqual({ km: 30.5, runningMinutes: 100, stops: 2, stoppedMinutes: 25 });
    expect(history.path).toEqual([]);
    expect(history.breaks).toEqual([]);
  });

  it('is null for an answer that is not a route history', () => {
    expect(readRouteHistory(null)).toBeNull();
    expect(readRouteHistory('nope')).toBeNull();
    expect(readRouteHistory({ hello: 1 })).toBeNull();
    expect(readRouteHistory({ segments: [], summary: {} })).not.toBeNull();
  });
});

describe('the words', () => {
  it('spells spans the way the web panel does', () => {
    expect(spanLabel(9)).toBe('9 min');
    expect(spanLabel(66)).toBe('1 hr 06 min');
    expect(spanLabel(105)).toBe('1 hr 45 min');
    expect(spanLabel(861)).toBe('14 hrs 21 min');
    expect(spanLabel(-5)).toBe('0 min');
  });

  it('prints kilometres with two places and Indian grouping', () => {
    expect(kmText(41.55)).toBe('41.55');
    expect(kmText(1234.5)).toBe('1,234.50');
    expect(kmText(123456.789)).toBe('1,23,456.79');
    expect(kmText(NaN)).toBe('0.00');
  });

  it('stamps instants in India time, whatever the zone', () => {
    const at = ist('2026-10-04', '20:06');
    expect(istClock(at)).toBe('8:06 pm');
    expect(istStamp(at)).toBe('4 Oct 8:06 pm');
    expect(rangeText(ist('2026-10-04', '10:23'), ist('2026-10-04', '11:40'))).toBe(
      '4 Oct 10:23 am – 11:40 am',
    );
    // Past midnight IST: both dates.
    expect(rangeText(ist('2026-10-04', '23:30'), ist('2026-10-05', '00:15'))).toBe(
      '4 Oct 11:30 pm – 5 Oct 12:15 am',
    );
  });

  it('titles timeline rows by what they are and whether they are going on', () => {
    const history = readRouteHistory({
      live: true,
      segments: [
        driveRaw('08:00', '09:00', 60, 12.4),
        stopRaw(1, '09:00', '09:30', 30),
        driveRaw('09:30', '10:00', 30, 5, { ongoing: true }),
      ],
    })!;
    const [running, stop, ran] = history.segments.map(timelineText);
    expect(running.title).toBe('Running since');
    expect(running.when).toBe('Since 4 Oct 9:30 am');
    expect(stop.title).toBe('Stop 1');
    expect(stop.detail).toBe('Place 1');
    expect(stop.when).toBe('4 Oct 9:00 am – 9:30 am');
    expect(ran.title).toBe('Ran for');
    expect(ran.detail).toBe('Covered 12.40 KMS');
    expect(ran.duration).toBe('1 hr 00 min');

    const standing = timelineText(readRouteHistory({ segments: [stopRaw(4, '10:00', '11:00', 60, { ongoing: true })] })!.segments[0]);
    expect(standing.title).toBe('Stopped since · Stop 4');
  });

  it('says an ongoing stop is still there, and an empty history what is missing', () => {
    const stop = readRouteHistory({ segments: [stopRaw(3, '10:00', '11:00', 60, { ongoing: true })] })!.stops[0];
    expect(stopWhen(stop)).toBe('Since 4 Oct 10:00 am · still here');
    expect(emptyHistoryText('unit')).toBe('No readings stored for this unit on this day.');
    expect(emptyHistoryText('trip')).toMatch(/^No movement recorded for this trip yet/);
  });

  it('tones a stop red from an hour (or while ongoing), amber from 15 min', () => {
    expect(lengthTone(60)).toBe('long');
    expect(lengthTone(5, true)).toBe('long');
    expect(lengthTone(59)).toBe('medium');
    expect(lengthTone(15)).toBe('medium');
    expect(lengthTone(14)).toBe('short');
  });
});

describe('the stops tab and the card', () => {
  const stops = readRouteHistory({
    segments: [],
    stops: [
      stopRaw(1, '08:00', '08:10', 10),
      stopRaw(2, '09:00', '11:32', 152),
      stopRaw(3, '12:00', '12:20', 20),
      stopRaw(4, '13:00', '15:32', 152),
    ],
  })!.stops;

  it('orders newest first, or longest first', () => {
    expect(orderStops(stops, false).map(s => s.number)).toEqual([4, 3, 2, 1]);
    expect(orderStops(stops, true).map(s => s.number)).toEqual([4, 2, 3, 1]);
    expect(longestStop(stops)?.number).toBe(2);
    expect(longestStop([])).toBeNull();
  });

  it('finds the stops either side of the picked one', () => {
    expect(stopNeighbours(stops, 1)).toMatchObject({ index: 0, prev: null, next: { number: 2 } });
    expect(stopNeighbours(stops, 4)).toMatchObject({ index: 3, prev: { number: 3 }, next: null });
    expect(stopNeighbours(stops, 9)).toMatchObject({ index: -1, stop: null, prev: null, next: null });
    expect(stopNeighbours(stops, null).stop).toBeNull();
  });
});

describe('isRouteHistoryMissing', () => {
  it('is an older server: Nest’s own 404 for a path it does not have', () => {
    expect(isRouteHistoryMissing(new ApiError('Cannot GET /admin/v1/trips/x/route-history', 404))).toBe(true);
    expect(isRouteHistoryMissing(new ApiError('Not Found', 404))).toBe(true);
    expect(isRouteHistoryMissing({ status: 404 })).toBe(true);
  });

  it('is a real answer otherwise', () => {
    expect(isRouteHistoryMissing(new ApiError('Trip not found', 404))).toBe(false);
    expect(isRouteHistoryMissing(new ApiError('Cannot GET /x', 500))).toBe(false);
    expect(isRouteHistoryMissing(new Error('Network Error'))).toBe(false);
    expect(isRouteHistoryMissing(null)).toBe(false);
  });
});

describe('centreBelowCard', () => {
  it('moves the centre north by half the card, at the fitted scale', () => {
    // Portrait: fitted across the width.
    const at = { latitude: 0, longitude: 80 };
    const centre = centreBelowCard(at, { width: 200, height: 400 }, 0.02, 100);
    expect(centre.longitude).toBe(80);
    expect(centre.latitude).toBeCloseTo(50 * (0.02 / 200), 10);
    // Landscape: fitted down the height.
    const wide = centreBelowCard(at, { width: 800, height: 200 }, 0.02, 100);
    expect(wide.latitude).toBeCloseTo(50 * (0.02 / 200), 10);
  });

  it('leaves the point alone without a measured map or a card', () => {
    const at = { latitude: 17.7, longitude: 83.2 };
    expect(centreBelowCard(at, { width: 0, height: 0 }, 0.02, 100)).toBe(at);
    expect(centreBelowCard(at, { width: 300, height: 300 }, 0.02, 0)).toBe(at);
  });
});

describe('dayWindow — "Play route" for a unit’s day', () => {
  const now = Date.parse('2026-10-05T10:00:00Z'); // 3:30 pm IST, 5 Oct
  it('opens today and yesterday on their presets, an older day as the whole day', () => {
    expect(dayWindow('2026-10-05', now)).toEqual({ kind: 'preset', key: 'today' });
    expect(dayWindow('2026-10-04', now)).toEqual({ kind: 'preset', key: 'yesterday' });
    const from = istDayStart(Date.parse('2026-10-01T12:00:00Z'));
    expect(dayWindow('2026-10-01', now)).toEqual({ kind: 'custom', from, to: from + 86_400_000 });
  });

  it('falls back to the default window for a future, unreadable or too-old day', () => {
    expect(dayWindow('2026-10-06', now)).toEqual({ kind: 'preset', key: '1h' });
    expect(dayWindow('yesterday', now)).toEqual({ kind: 'preset', key: '1h' });
    expect(dayWindow('2025-01-01', now)).toEqual({ kind: 'preset', key: '1h' });
  });
});
