/**
 * Live map parity with the web panel — the pure rules: lorries folded into
 * numbered bubbles when zoomed out, the zoom buttons, the map narrowed to one
 * lorry, the legend showing only what is drawn (a line is keyed only
 * "Completed" and "To complete"), and a trip's halts and the drivers' reasons
 * on route-history stops.
 */
import {
  CLUSTER_OFF_DELTA,
  LINE_COLOURS,
  STOP_COLOURS,
  clusterMarkers,
  clusterSize,
  clusterZoomRegion,
  zoomRegion,
  type MapRegion,
} from '../src/utils/mapGraphics';
import {
  haltNoteFor,
  haltSpan,
  haltStops,
  haltWhen,
  historyStops,
  type RouteHistoryStop,
  type TripHaltLike,
} from '../src/utils/routeHistory';
import { boundsOf, narrowToSolo } from '../src/screens/tracking/helpers';
import {
  LEGENDS,
  historyFacts,
  historyLegend,
  tripsLegend,
} from '../src/screens/tracking/legend';

const REGION: MapRegion = { latitude: 17.5, longitude: 78.5, latitudeDelta: 1, longitudeDelta: 1 };
const SIZE = { width: 400, height: 800 };

/* ================================================================ clusters */

const lorry = (id: string, latitude: number, longitude: number) => ({
  id,
  position: { latitude, longitude },
});

describe('lorries folded into bubbles', () => {
  // A wide view: 4° across 400 × 800 points.
  const WIDE: MapRegion = { latitude: 17.5, longitude: 78.5, latitudeDelta: 4, longitudeDelta: 4 };

  it('folds lorries in one square into a bubble at their middle, counted', () => {
    const fleet = [
      lorry('a', 17.401, 78.401),
      lorry('b', 17.402, 78.402),
      lorry('c', 17.403, 78.403),
      lorry('far', 19.9, 76.1),
    ];
    const { singles, clusters } = clusterMarkers(fleet, WIDE, SIZE);
    expect(singles.map(s => s.id)).toEqual(['far']);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].count).toBe(3);
    expect(clusters[0].ids.sort()).toEqual(['a', 'b', 'c']);
    expect(clusters[0].position.latitude).toBeCloseTo(17.402, 3);
    expect(clusters[0].members).toHaveLength(3);
  });

  it('never folds the picked lorry in', () => {
    const fleet = [lorry('a', 17.401, 78.401), lorry('b', 17.402, 78.402), lorry('c', 17.403, 78.403)];
    const { singles, clusters } = clusterMarkers(fleet, WIDE, SIZE, { keep: 'b' });
    expect(singles.map(s => s.id)).toContain('b');
    expect(clusters[0].ids).not.toContain('b');
    expect(clusters[0].count).toBe(2);
  });

  it('keeps the same bubbles while the map is only panned', () => {
    const fleet = [lorry('a', 17.401, 78.401), lorry('b', 17.402, 78.402)];
    const one = clusterMarkers(fleet, WIDE, SIZE);
    const panned = clusterMarkers(fleet, { ...WIDE, latitude: 18.2, longitude: 77.9 }, SIZE);
    expect(panned.clusters.map(c => c.id)).toEqual(one.clusters.map(c => c.id));
  });

  it('lets every lorry stand alone at street level, or before the map is measured', () => {
    const fleet = [lorry('a', 17.401, 78.401), lorry('b', 17.4011, 78.4011)];
    const street = { ...WIDE, latitudeDelta: CLUSTER_OFF_DELTA / 2, longitudeDelta: 0.004 };
    expect(clusterMarkers(fleet, street, SIZE).clusters).toEqual([]);
    expect(clusterMarkers(fleet, WIDE, null).singles).toHaveLength(2);
    expect(clusterMarkers(fleet, null, SIZE).clusters).toEqual([]);
  });

  it('sizes a bubble by how busy the spot is', () => {
    expect(clusterSize(2)).toBe(32);
    expect(clusterSize(10)).toBe(38);
    expect(clusterSize(50)).toBe(44);
  });

  it('zooms a tapped bubble in on its lorries — always at least twice as close', () => {
    const members = [
      { latitude: 17.4, longitude: 78.4 },
      { latitude: 17.42, longitude: 78.43 },
    ];
    const next = clusterZoomRegion(members, WIDE);
    expect(next.latitude).toBeCloseTo(17.41, 5);
    expect(next.longitude).toBeCloseTo(78.415, 5);
    expect(next.latitudeDelta).toBeLessThanOrEqual(WIDE.latitudeDelta / 2);
    expect(next.latitudeDelta).toBeCloseTo(0.066, 3);
    // A yard of lorries on one spot still opens up as the taps go on.
    const yard = clusterZoomRegion([members[0], members[0]], { ...WIDE, latitudeDelta: 0.04, longitudeDelta: 0.04 });
    expect(yard.latitudeDelta).toBeLessThanOrEqual(0.02);
    expect(yard.latitudeDelta).toBeGreaterThan(0);
  });
});

describe('zoom buttons', () => {
  it('halves the span to zoom in and doubles it to zoom out, about the same middle', () => {
    expect(zoomRegion(REGION, 0.5)).toEqual({ ...REGION, latitudeDelta: 0.5, longitudeDelta: 0.5 });
    expect(zoomRegion(REGION, 2)).toEqual({ ...REGION, latitudeDelta: 2, longitudeDelta: 2 });
    // Never past the world or into a single pixel.
    expect(zoomRegion({ ...REGION, latitudeDelta: 100, longitudeDelta: 200 }, 2).latitudeDelta).toBe(120);
    expect(zoomRegion({ ...REGION, latitudeDelta: 0.0006, longitudeDelta: 0.0006 }, 0.5).latitudeDelta).toBe(0.0005);
    expect(zoomRegion(REGION, Number.NaN)).toEqual(REGION);
  });
});

/* ================================================================ solo */

describe('the map narrowed to one lorry', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('shows only the picked lorry while it is on the board', () => {
    expect(narrowToSolo(rows, 'b')).toEqual({ items: [{ id: 'b' }], solo: { id: 'b' } });
  });

  it('shows everything when nothing is picked, or the picked one has gone', () => {
    expect(narrowToSolo(rows, null)).toEqual({ items: rows, solo: null });
    expect(narrowToSolo(rows, 'gone')).toEqual({ items: rows, solo: null });
  });

  it('frames a line by its two corners', () => {
    expect(boundsOf(null)).toEqual([]);
    expect(boundsOf([{ latitude: 1, longitude: 2 }])).toEqual([]);
    expect(
      boundsOf([
        { latitude: 1, longitude: 5 },
        { latitude: 3, longitude: 2 },
        { latitude: 2, longitude: 4 },
      ]),
    ).toEqual([
      { latitude: 1, longitude: 2 },
      { latitude: 3, longitude: 5 },
    ]);
  });
});

/* ================================================================ legend */

const labels = (entries: Array<{ label: string }>) => entries.map(e => e.label);

describe('the legend — only what is drawn', () => {
  const LINE_KEYS = ['Completed', 'To complete'];
  const GONE = ['Driven', 'No GPS · road estimated', 'No GPS signal', 'Planned road', 'GPS point', 'No signal > 5 min'];

  it('keys a route history with the line\'s two colours, then the stops', () => {
    expect(labels(historyLegend({ toComplete: false, stops: false }))).toEqual(['Completed']);
    const all = historyLegend({ toComplete: true, stops: true });
    expect(labels(all)).toEqual(['Completed', 'To complete', 'Stop']);
    expect(all.map(e => e.shape)).toEqual(['line', 'line', 'pin']);
    expect(all[0].color).toBe(LINE_COLOURS.completed);
    expect(all[1].color).toBe(LINE_COLOURS.toComplete);
    expect(all[2].color).toBe(STOP_COLOURS.done);
  });

  it('reads the facts off what is drawn', () => {
    expect(historyFacts(true, 3)).toEqual({ toComplete: true, stops: true });
    expect(historyFacts(false, 0)).toEqual({ toComplete: false, stops: false });
  });

  it('adds the halt only while a trip has halts, and the line as it is drawn', () => {
    const bare = labels(
      tripsLegend({ completed: false, toComplete: false, halts: false, haltLive: false }),
    );
    expect(bare).not.toContain('Halt');
    expect(bare).not.toContain('Completed');
    expect(bare).toEqual(expect.arrayContaining(['Tracked · Lorry GPS', 'Tracked · Driver mobile']));

    const picked = labels(tripsLegend({ completed: true, toComplete: true, halts: true, haltLive: false }));
    expect(picked).toEqual(expect.arrayContaining(['Completed', 'To complete', 'Halt']));
    expect(picked).not.toContain('Halt · still there');

    // A finished trip is all completed — nothing left to key as to complete.
    const done = labels(tripsLegend({ completed: true, toComplete: false, halts: true, haltLive: true }));
    expect(done).toEqual(expect.arrayContaining(['Completed', 'Halt', 'Halt · still there']));
    expect(done).not.toContain('To complete');
  });

  it('keys a line only "Completed" and "To complete" in every fixed key', () => {
    for (const view of ['trips', 'units'] as const) {
      const lines = LEGENDS[view].filter(e => e.shape === 'line');
      expect(labels(lines)).toEqual(LINE_KEYS);
      expect(lines.map(e => e.color)).toEqual([LINE_COLOURS.completed, LINE_COLOURS.toComplete]);
    }
    for (const view of ['trips', 'units', 'replay'] as const) {
      for (const gone of GONE) {
        expect(labels(LEGENDS[view])).not.toContain(gone);
      }
    }
  });
});

/* ================================================================ halts */

const ist = (time: string, day = '2026-10-04') =>
  new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();

const halt = (over: Partial<TripHaltLike>): TripHaltLike => ({
  lat: 17.5,
  lng: 82.8,
  startedAt: ist('10:00'),
  endedAt: ist('10:40'),
  ongoing: false,
  minutes: 40,
  ...over,
});

const stop = (over: Partial<RouteHistoryStop>): RouteHistoryStop => ({
  kind: 'stop',
  number: 1,
  startedAt: ist('10:05'),
  endedAt: ist('10:35'),
  minutes: 30,
  lat: 17.5,
  lng: 82.8,
  place: null,
  ongoing: false,
  ...over,
});

describe("a trip's halts", () => {
  const NOW = Date.parse(ist('15:00'));

  it("carries the driver's reason onto a stop that overlaps the halt they logged", () => {
    const halts = [halt({ reason: 'Lunch', source: 'manual' })];
    expect(haltNoteFor(stop({}), halts, NOW)).toBe('Lunch');
    // Not when they do not overlap, nor for a halt with no reason.
    expect(haltNoteFor(stop({ startedAt: ist('11:00'), endedAt: ist('11:30') }), halts, NOW)).toBeNull();
    expect(haltNoteFor(stop({}), [halt({ reason: '  ' })], NOW)).toBeNull();
    // An open halt runs to now.
    const open = [halt({ endedAt: null, ongoing: true, reason: 'Tyre puncture' })];
    expect(haltNoteFor(stop({ startedAt: ist('14:00'), endedAt: ist('14:30') }), open, NOW)).toBe(
      'Tyre puncture',
    );
  });

  it('numbers the halts oldest first, with their notes and a stable key', () => {
    const list = haltStops([
      halt({ startedAt: ist('12:00'), endedAt: null, ongoing: true, minutes: 75, note: 'Waiting' }),
      halt({ startedAt: ist('09:00'), reason: 'Food', place: ' Anakapalli ' }),
    ]);
    expect(list.map(h => h.number)).toEqual([1, 2]);
    expect(list[0]).toMatchObject({ note: 'Food', place: 'Anakapalli', ongoing: false });
    // An open halt ends where it started — its card says "Still here".
    expect(list[1]).toMatchObject({ note: 'Waiting', ongoing: true, endedAt: ist('12:00') });
    expect(list[0].key).toBe(`halt:${ist('09:00')}:17.5,82.8`);
  });

  it("gives a history's stops their keys and the drivers' notes", () => {
    const list = historyStops([stop({ number: 4 })], [halt({ reason: 'Lunch' })], NOW);
    expect(list[0]).toMatchObject({ number: 4, note: 'Lunch', key: `stop:4:${ist('10:05')}` });
  });

  it('says how long and when, the web strip’s way', () => {
    expect(haltSpan(46)).toBe('46 min');
    expect(haltSpan(112)).toBe('1 h 52 min');
    expect(haltSpan(120)).toBe('2 h');
    const sameDayNow = Date.parse(ist('18:00'));
    expect(haltWhen({ startedAt: ist('10:12'), endedAt: ist('11:40'), ongoing: false }, sameDayNow)).toBe(
      '10:12 am – 11:40 am',
    );
    expect(haltWhen({ startedAt: ist('10:12'), endedAt: ist('10:12'), ongoing: true }, sameDayNow)).toBe(
      '10:12 am · still here',
    );
    // Another day carries its date.
    const nextDay = Date.parse(ist('09:00', '2026-10-05'));
    expect(haltWhen({ startedAt: ist('10:12'), endedAt: ist('11:40'), ongoing: false }, nextDay)).toBe(
      '4 Oct 10:12 am – 11:40 am',
    );
  });
});
