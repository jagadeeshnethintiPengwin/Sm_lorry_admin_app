/**
 * The planned road in two colours: decoding the route the server sends once,
 * cutting it at each tracking read's `routeProgress`, the one two-tone line a
 * map draws from it (`twoToneLine` — completed / to complete, for a running
 * trip, a finished one and a unit with no trip), and the legend that spells
 * out completed / to complete / total.
 */
import { decodePolyline } from '../src/utils/polyline';
import {
  readRoute,
  readRouteProgress,
  routeLegendOf,
  sameProgress,
  splitEncodedRoute,
  splitRoute,
  twoToneLine,
  type LatLng,
  type PlannedRoute,
  type RouteProgress,
} from '../src/utils/routeSplit';
import type { TripDistance } from '../src/utils/distance';

/** Google's polyline encoding, for building test routes (as the server's spec does). */
/* eslint-disable no-bitwise */
function encode(points: Array<[number, number]>): string {
  let last = [0, 0];
  let out = '';
  const chunk = (value: number) => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    let s = '';
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return s + String.fromCharCode(v + 63);
  };
  for (const [lat, lng] of points) {
    const e = [Math.round(lat * 1e5), Math.round(lng * 1e5)];
    out += chunk(e[0] - last[0]) + chunk(e[1] - last[1]);
    last = e;
  }
  return out;
}
/* eslint-enable no-bitwise */

const pt = (latitude: number, longitude: number): LatLng => ({ latitude, longitude });

// Four vertices due north: 17.00 → 17.03, one hundredth of a degree apart.
const P = [pt(17, 78.4), pt(17.01, 78.4), pt(17.02, 78.4), pt(17.03, 78.4)];
const ROUTE: PlannedRoute = { version: 'v1', points: P, lengthKm: 3.34 };

const progress = (over: Partial<RouteProgress> = {}): RouteProgress => ({
  version: 'v1',
  index: 1,
  lat: 17.015,
  lng: 78.4,
  alongKm: 1.67,
  lengthKm: 3.34,
  ...over,
});

describe('decodePolyline', () => {
  it("decodes Google's reference polyline", () => {
    const points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(points).toHaveLength(3);
    expect(points[0].latitude).toBeCloseTo(38.5, 5);
    expect(points[0].longitude).toBeCloseTo(-120.2, 5);
    expect(points[1].latitude).toBeCloseTo(40.7, 5);
    expect(points[1].longitude).toBeCloseTo(-120.95, 5);
    expect(points[2].latitude).toBeCloseTo(43.252, 5);
    expect(points[2].longitude).toBeCloseTo(-126.453, 5);
  });

  it('round-trips an encoded route, negative deltas included', () => {
    const route: Array<[number, number]> = [
      [17.38501, 78.48667],
      [16.50622, 80.64802],
      [17.6868, 83.21849],
      [17.1, 78.2],
    ];
    decodePolyline(encode(route)).forEach((p, i) => {
      expect(p.latitude).toBeCloseTo(route[i][0], 5);
      expect(p.longitude).toBeCloseTo(route[i][1], 5);
    });
  });

  it('reads an empty string as no points', () => {
    expect(decodePolyline('')).toEqual([]);
  });
});

describe('readRoute', () => {
  it('reads "no route" for the empty body a null answer arrives as', () => {
    expect(readRoute('')).toBeNull();
    expect(readRoute(null)).toBeNull();
    expect(readRoute(undefined)).toBeNull();
    expect(readRoute({ version: 'v1', polyline: '', lengthKm: 3 })).toBeNull();
    expect(readRoute({ version: 'v1', lengthKm: 3 })).toBeNull();
  });

  it('needs two distinct points to draw a line', () => {
    expect(readRoute({ version: 'v1', polyline: encode([[17, 78]]) })).toBeNull();
    expect(
      readRoute({ version: 'v1', polyline: encode([[17, 78], [17, 78]]) }),
    ).toBeNull();
  });

  it('decodes the polyline and keeps the version and length', () => {
    const route = readRoute({
      version: 'abc123',
      polyline: encode([[17, 78.4], [17.01, 78.4], [17.02, 78.41]]),
      lengthKm: 2.4,
    });
    expect(route?.version).toBe('abc123');
    expect(route?.points).toHaveLength(3);
    expect(route?.points[2].longitude).toBeCloseTo(78.41, 5);
    expect(route?.lengthKm).toBe(2.4);
  });

  it('keeps repeated vertices, so an index means the same point as on the server', () => {
    const route = readRoute({
      version: 'v',
      polyline: encode([[17, 78.4], [17, 78.4], [17.01, 78.4]]),
    });
    expect(route?.points).toHaveLength(3);
    expect(route?.lengthKm).toBeNull();
  });
});

describe('readRouteProgress', () => {
  it('reads a whole marker', () => {
    expect(readRouteProgress(progress())).toEqual(progress());
  });

  it('refuses a marker that cannot say where to cut', () => {
    expect(readRouteProgress(null)).toBeNull();
    expect(readRouteProgress('')).toBeNull();
    expect(readRouteProgress({ ...progress(), index: undefined })).toBeNull();
    expect(readRouteProgress({ ...progress(), index: -1 })).toBeNull();
    expect(readRouteProgress({ ...progress(), lat: '17.01' })).toBeNull();
    expect(readRouteProgress({ ...progress(), lng: Number.NaN })).toBeNull();
  });

  it('floors a fractional index and fills the optional figures', () => {
    expect(
      readRouteProgress({ index: 2.7, lat: 17, lng: 78 }),
    ).toEqual({ version: '', index: 2, lat: 17, lng: 78, alongKm: 0, lengthKm: 0 });
  });
});

describe('sameProgress', () => {
  it('matches markers that draw the same split', () => {
    expect(sameProgress(progress(), progress())).toBe(true);
    expect(sameProgress(null, undefined)).toBe(true);
  });

  it('tells a moved or different marker apart', () => {
    expect(sameProgress(progress(), progress({ lat: 17.016 }))).toBe(false);
    expect(sameProgress(progress(), progress({ index: 2 }))).toBe(false);
    expect(sameProgress(progress(), progress({ version: 'v2' }))).toBe(false);
    expect(sameProgress(progress(), null)).toBe(false);
  });
});

describe('splitRoute', () => {
  it('draws nothing without a road', () => {
    expect(splitRoute(null, progress())).toBeNull();
    expect(splitRoute({ version: 'v1', points: [P[0]], lengthKm: null }, progress())).toBeNull();
  });

  it('cuts mid-segment: driven up to the split point, to go from it', () => {
    const split = splitRoute(ROUTE, progress());
    const at = pt(17.015, 78.4);
    expect(split?.completed).toEqual([P[0], P[1], at]);
    expect(split?.remaining).toEqual([at, P[2], P[3]]);
    expect(split?.split).toEqual(at);
    expect(split?.path).toBe(P);
  });

  it('meets end to end — the two halves are the whole road plus the split point', () => {
    const split = splitRoute(ROUTE, progress({ index: 2, lat: 17.024, lng: 78.4 }))!;
    const joined = [...split.completed, ...split.remaining.slice(1)];
    expect(joined).toEqual([P[0], P[1], P[2], pt(17.024, 78.4), P[3]]);
  });

  it('reads the whole road as still to go before pickup', () => {
    const split = splitRoute(ROUTE, progress({ index: 0, lat: 17, lng: 78.4, alongKm: 0 }));
    expect(split?.completed).toEqual([]);
    expect(split?.remaining).toEqual(P);
    // One colour covers the road, so there is no meeting point to mark.
    expect(split?.split).toBeNull();
  });

  it('reads the whole road as driven once delivered', () => {
    const split = splitRoute(ROUTE, progress({ index: 2, lat: 17.03, lng: 78.4, alongKm: 3.34 }));
    expect(split?.completed).toEqual(P);
    expect(split?.remaining).toEqual([]);
    expect(split?.split).toBeNull();
  });

  it('does not double a vertex when the split falls exactly on one', () => {
    const split = splitRoute(ROUTE, progress({ index: 2, lat: 17.02, lng: 78.4 }));
    expect(split?.completed).toEqual([P[0], P[1], P[2]]);
    expect(split?.remaining).toEqual([P[2], P[3]]);
    expect(split?.split).toEqual(P[2]);
  });

  it('holds an index past the end to the last segment', () => {
    const split = splitRoute(ROUTE, progress({ index: 40, lat: 17.025, lng: 78.4 }));
    expect(split?.completed).toEqual([P[0], P[1], P[2], pt(17.025, 78.4)]);
    expect(split?.remaining).toEqual([pt(17.025, 78.4), P[3]]);
  });

  it('draws it all as still to go without a marker', () => {
    const split = splitRoute(ROUTE, null);
    expect(split).toEqual({ path: P, completed: [], remaining: P, split: null });
  });

  it('will not cut at an index that belongs to another version of the road', () => {
    const split = splitRoute(ROUTE, progress({ version: 'v2' }));
    expect(split?.completed).toEqual([]);
    expect(split?.remaining).toEqual(P);
    expect(split?.split).toBeNull();
  });

  it('still cuts when either side carries no version', () => {
    expect(splitRoute(ROUTE, progress({ version: '' }))?.split).toEqual(pt(17.015, 78.4));
    expect(
      splitRoute({ ...ROUTE, version: '' }, progress())?.split,
    ).toEqual(pt(17.015, 78.4));
  });
});

describe('splitEncodedRoute', () => {
  it('decodes and cuts in one step', () => {
    const encoded = encode([[17, 78.4], [17.01, 78.4], [17.02, 78.4]]);
    const split = splitEncodedRoute(
      encoded,
      progress({ version: 'r', index: 0, lat: 17.005, lng: 78.4 }),
      'r',
    );
    expect(split?.completed).toHaveLength(2);
    expect(split?.completed[1]).toEqual(pt(17.005, 78.4));
    expect(split?.remaining).toHaveLength(3);
    expect(split?.remaining[2].latitude).toBeCloseTo(17.02, 5);
  });

  it('is null for an empty polyline', () => {
    expect(splitEncodedRoute('', progress())).toBeNull();
  });
});

describe('routeLegendOf', () => {
  const dist = (over: Partial<TripDistance> = {}): TripDistance => ({
    plannedKm: 620,
    plannedEstimated: false,
    coveredKm: 128,
    remainingKm: 492,
    percent: 21,
    etaAt: null,
    etaMinutes: null,
    paceKph: null,
    stage: 'on-the-way',
    ...over,
  });

  it('spells out completed, to complete and total on the road', () => {
    expect(routeLegendOf(dist())).toEqual([
      { tone: 'covered', text: 'Completed 128 km' },
      { tone: 'remaining', text: 'To complete 492 km' },
      { tone: null, text: 'Total 620 km' },
    ]);
  });

  it('marks estimated figures, but never the measured covered distance', () => {
    expect(
      routeLegendOf(dist({ plannedEstimated: true, coveredKm: 12.5, plannedKm: 45, remainingKm: 32.5 }))
        .map(item => item.text),
    ).toEqual(['Completed 12.5 km', 'To complete ≈ 32.5 km', 'Total ≈ 45 km']);
  });

  it('reads the same while arriving and before the start', () => {
    expect(routeLegendOf(dist({ stage: 'arriving' }))).toHaveLength(3);
    expect(
      routeLegendOf(dist({ stage: 'scheduled', coveredKm: 0, remainingKm: 620 }))[0].text,
    ).toBe('Completed 0 km');
  });

  it('says it is on the way to pickup before the load is on board', () => {
    expect(routeLegendOf(dist({ stage: 'to-pickup', coveredKm: 0 }))).toEqual([
      { tone: null, text: 'On the way to pickup · Total 620 km' },
    ]);
  });

  it('says delivered, with the total, once handed over', () => {
    expect(routeLegendOf(dist({ stage: 'delivered', remainingKm: 0 }))).toEqual([
      { tone: null, text: 'Delivered · 620 km' },
    ]);
    expect(
      routeLegendOf(dist({ stage: 'delivered', plannedEstimated: true }))[0].text,
    ).toBe('Delivered · ≈ 620 km');
  });

  it('shows only what it knows without a planned distance', () => {
    const none = { plannedKm: null, remainingKm: null };
    expect(routeLegendOf(dist(none))).toEqual([{ tone: 'covered', text: 'Completed 128 km' }]);
    expect(routeLegendOf(dist({ ...none, stage: 'to-pickup' }))[0].text).toBe(
      'On the way to pickup',
    );
    expect(routeLegendOf(dist({ ...none, stage: 'delivered' }))[0].text).toBe('Delivered');
  });
});

describe('twoToneLine — the completed / to-complete split a map draws', () => {
  // The lorry halfway along the second segment of the road.
  const running = splitRoute(ROUTE, progress())!;
  // What it actually drove — off the planned road a little, a GPS hole and a
  // guessed stretch in it — from the trip's start to where it is now.
  const driven = [
    { ...pt(17, 78.4), t: 1 },
    { ...pt(17.004, 78.401), t: 2, est: true },
    { ...pt(17.008, 78.401), t: 3 },
    { ...pt(17.008, 78.401), t: 4 }, // a repeat: no zero-length step
    { ...pt(17.015, 78.4), t: 900 },
  ];

  it('a running trip: the recorded path is completed — one unbroken line — and the road on to the drop is to complete', () => {
    const line = twoToneLine({ driven, route: running });
    expect(line.completed).toEqual([
      pt(17, 78.4),
      pt(17.004, 78.401),
      pt(17.008, 78.401),
      pt(17.015, 78.4),
    ]);
    // No `t` / `est` riding along: nothing on the line marks a guess or a gap.
    expect(line.completed.every(p => Object.keys(p).length === 2)).toBe(true);
    expect(line.toComplete).toEqual([pt(17.015, 78.4), pt(17.02, 78.4), pt(17.03, 78.4)]);
  });

  it('a running trip with no recorded path drawn: the planned road, cut at the lorry', () => {
    const line = twoToneLine({ route: running });
    expect(line.completed).toEqual([pt(17, 78.4), pt(17.01, 78.4), pt(17.015, 78.4)]);
    expect(line.toComplete).toEqual([pt(17.015, 78.4), pt(17.02, 78.4), pt(17.03, 78.4)]);
    // The two colours meet exactly where the lorry is.
    expect(line.completed[line.completed.length - 1]).toEqual(line.toComplete[0]);
  });

  it('a trip not yet started: all of it is to complete', () => {
    const line = twoToneLine({ route: splitRoute(ROUTE, null) });
    expect(line.completed).toEqual([]);
    expect(line.toComplete).toEqual(P);
  });

  it('a finished trip: entirely completed, nothing to complete', () => {
    // Delivered: the marker sits at the drop.
    const delivered = splitRoute(ROUTE, progress({ index: 2, lat: 17.03, alongKm: 3.34 }))!;
    expect(twoToneLine({ route: delivered })).toEqual({ completed: P, toComplete: [] });
    // Finished but the last marker never reached the drop: still all completed.
    expect(twoToneLine({ route: running, running: false })).toEqual({ completed: P, toComplete: [] });
    // With its route history drawn, that is the completed line.
    const withHistory = twoToneLine({ driven, route: running, running: false });
    expect(withHistory.completed).toHaveLength(4);
    expect(withHistory.toComplete).toEqual([]);
  });

  it('a GPS unit with no trip: only the completed colour, for its day', () => {
    expect(twoToneLine({ driven })).toEqual({
      completed: [pt(17, 78.4), pt(17.004, 78.401), pt(17.008, 78.401), pt(17.015, 78.4)],
      toComplete: [],
    });
    expect(twoToneLine({ driven, route: null })).toEqual(twoToneLine({ driven }));
  });

  it('draws nothing from less than two distinct points', () => {
    expect(twoToneLine({})).toEqual({ completed: [], toComplete: [] });
    expect(twoToneLine({ driven: [pt(17, 78)] })).toEqual({ completed: [], toComplete: [] });
    expect(twoToneLine({ driven: [pt(17, 78), pt(17, 78)] }).completed).toEqual([]);
  });
});
