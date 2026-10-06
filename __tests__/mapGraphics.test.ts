/**
 * The SMT map spec's pure rules: the truck's colour (by motion, by tone, by a
 * plain stopped / moving reading), which way it faces, what each stretch of a
 * recorded path is (driven road, road guessed across a silence, or a hole),
 * the replay's "no GPS" moments, and the stops' numbers and labels — plus the
 * status colours the lists share with the map, and the replay payload's new
 * fields (`est`, `readings`, `snapped`).
 */
import type { LiveTrip } from '../src/services/fleet.service';
import {
  FLEET_TONE,
  MOTION_COLOURS,
  PILL_STYLE,
  mapTone,
  truckOf,
} from '../src/utils/liveFleet';
import {
  GAP_MS,
  PATH_BLUE,
  STOP_COLOURS,
  lastBearing,
  movementBearing,
  pathRuns,
  quietAt,
  resolveHeading,
  stopLabel,
  stopNumbers,
  stretchesOf,
  truckColour,
  truckColourOfTone,
  type PathPoint,
} from '../src/utils/mapGraphics';
import { positionsChip, positionsCount, readPoints, readReplay } from '../src/utils/replay';
import { headingAtTimes, pointTimes } from '../src/screens/tracking/helpers';
import type { TrailPoint } from '../src/screens/tracking/types';

const GREEN = '#16a34a';
const AMBER = '#d97706';
const RED = '#dc2626';
const GREY = '#6b7280';

const MIN = 60_000;
const T0 = Date.parse('2026-10-05T04:30:00Z');

/* 0.01° of longitude ≈ 1.06 km at 17°N; 0.0001° ≈ 10.6 m. */
const at = (lng: number, t?: number, est?: boolean): PathPoint => ({
  latitude: 17,
  longitude: lng,
  ...(t !== undefined ? { t } : null),
  ...(est ? { est: true } : null),
});

describe('status colours — the web panel’s, as WheelsEye draws them', () => {
  it('colours each motion: moving green, idling amber, parked red, silent grey', () => {
    expect(MOTION_COLOURS.moving.colour).toBe(GREEN);
    expect(MOTION_COLOURS.idling.colour).toBe(AMBER);
    expect(MOTION_COLOURS.parked.colour).toBe(RED);
    expect(MOTION_COLOURS.not_reporting.colour).toBe(GREY);
  });

  it('draws the tones and the pills in the same colours', () => {
    expect(FLEET_TONE.moving.color).toBe(GREEN);
    expect(FLEET_TONE.idling.color).toBe(AMBER);
    expect(FLEET_TONE.parked.color).toBe(RED);
    // A lorry standing in the yard is parked too.
    expect(FLEET_TONE.yard.color).toBe(RED);
    expect(FLEET_TONE.no_signal.color).toBe(GREY);
    expect(PILL_STYLE.parked.fg).toBe(RED);
    expect(PILL_STYLE.no_signal.fg).toBe(GREY);
    expect(PILL_STYLE.idling.fg).toBe(AMBER);
  });
});

describe('truckColour', () => {
  it('follows the GPS unit’s motion', () => {
    expect(truckColour({ motion: 'moving' })).toBe(GREEN);
    expect(truckColour({ motion: 'idling' })).toBe(AMBER);
    expect(truckColour({ motion: 'parked' })).toBe(RED);
    expect(truckColour({ motion: 'not_reporting' })).toBe(GREY);
  });

  it('greys a point neither feed is placing, whatever it was doing', () => {
    expect(truckColour({ motion: 'moving', source: 'last-known' })).toBe(GREY);
  });

  it('falls back to a plain stopped / moving reading', () => {
    expect(truckColour({ stopped: true })).toBe(RED);
    expect(truckColour({ stopped: false })).toBe(GREEN);
    // An unknown motion word is no verdict at all.
    expect(truckColour({ motion: 'towing', stopped: true })).toBe(RED);
  });

  it('reads a tone the same way, greying a last-known point', () => {
    expect(truckColourOfTone('moving')).toBe(GREEN);
    expect(truckColourOfTone('yard', 'tracker')).toBe(RED);
    expect(truckColourOfTone('moving', 'last-known')).toBe(GREY);
  });
});

describe('mapTone and truckOf', () => {
  it('draws a delivered lorry by its motion, else standing at the drop', () => {
    expect(mapTone('delivered', 'moving')).toBe('moving');
    expect(mapTone('delivered', 'idling')).toBe('idling');
    expect(mapTone('delivered', null)).toBe('parked');
    expect(mapTone('idling', 'moving')).toBe('idling');
  });

  it('reads a board row into the truck a detail map draws', () => {
    expect(truckOf(null)).toEqual({ tone: null, heading: null, source: null });
    const row: LiveTrip = {
      tripId: 't1',
      status: 'IN_TRANSIT',
      location: { lat: 17.4, lng: 78.5 },
      motion: 'parked',
      heading: 135,
      source: 'tracker',
    };
    expect(truckOf(row)).toEqual({ tone: 'parked', heading: 135, source: 'tracker' });
    expect(
      truckOf({ ...row, deliveredAt: '2026-10-05T04:00:00Z', motion: 'moving', heading: null }),
    ).toEqual({ tone: 'moving', heading: null, source: 'tracker' });
  });
});

describe('heading', () => {
  it('reads the bearing of a real movement', () => {
    expect(movementBearing(at(78), at(78.01))).toBeCloseTo(90, 0);
    expect(
      movementBearing({ latitude: 17, longitude: 78 }, { latitude: 17.01, longitude: 78 }),
    ).toBeCloseTo(0, 0);
    expect(movementBearing(at(78.01), at(78))).toBeCloseTo(270, 0);
  });

  it('has no direction for GPS wander, or without two fixes', () => {
    expect(movementBearing(at(78), at(78.00005))).toBeNull();
    expect(movementBearing(null, at(78))).toBeNull();
  });

  it('prefers the unit’s heading, then the last movement, then north', () => {
    expect(resolveHeading(45, 270)).toBe(45);
    expect(resolveHeading(-90)).toBe(270);
    expect(resolveHeading(450)).toBe(90);
    expect(resolveHeading(null, 200)).toBe(200);
    expect(resolveHeading(Number.NaN, undefined)).toBe(0);
    expect(resolveHeading(undefined, null)).toBe(0);
  });

  it('finds the way a path was last moving, past a parked tail', () => {
    expect(lastBearing([at(78), at(78.01), at(78.01), at(78.01001)])).toBeCloseTo(90, 0);
    expect(lastBearing([at(78), at(78)])).toBeNull();
    expect(lastBearing([])).toBeNull();
  });

  it('turns a replayed lorry down its leg, and keeps it there while parked', () => {
    const points: TrailPoint[] = [
      { lat: 17, lng: 78, at: new Date(T0).toISOString(), speedKmph: 30, motion: 'moving' },
      { lat: 17.01, lng: 78, at: new Date(T0 + 10 * MIN).toISOString(), speedKmph: 30, motion: 'moving' },
      { lat: 17.01, lng: 78, at: new Date(T0 + 20 * MIN).toISOString(), speedKmph: 0, motion: 'parked' },
      { lat: 17.01, lng: 78.01, at: new Date(T0 + 30 * MIN).toISOString(), speedKmph: 30, motion: 'moving' },
    ];
    const times = pointTimes(points);
    expect(headingAtTimes(points, times, T0 + 5 * MIN)).toBeCloseTo(0, 0);
    // Parked on the second leg: still facing north, the way it came in.
    expect(headingAtTimes(points, times, T0 + 15 * MIN)).toBeCloseTo(0, 0);
    expect(headingAtTimes(points, times, T0 + 25 * MIN)).toBeCloseTo(90, 0);
    expect(headingAtTimes(points, times, T0 + 99 * MIN)).toBeCloseTo(90, 0);
    // Before it starts: the first way it will drive.
    expect(headingAtTimes(points, times, T0 - MIN)).toBeCloseTo(0, 0);
    expect(headingAtTimes(points.slice(0, 1), times.slice(0, 1), T0)).toBeNull();
  });
});

describe('stretchesOf — road, guessed road, or a hole', () => {
  it('reads close, steady readings as road driven', () => {
    expect(stretchesOf([at(78, T0), at(78.005, T0 + MIN), at(78.01, T0 + 2 * MIN)])).toEqual([
      'road',
      'road',
    ]);
  });

  it('marks any stretch touching a guessed point as est', () => {
    expect(
      stretchesOf([at(78, T0), at(78.05, T0 + 20 * MIN, true), at(78.1, T0 + 40 * MIN), at(78.11, T0 + 41 * MIN)]),
    ).toEqual(['est', 'est', 'road']);
  });

  it('calls a kilometre covered over ten silent minutes a hole', () => {
    expect(stretchesOf([at(78, T0), at(78.02, T0 + GAP_MS)])).toEqual(['hole']);
    // Far, but in good time for a lorry: a long stretch of road, not a hole.
    expect(stretchesOf([at(78, T0), at(78.02, T0 + 5 * MIN)])).toEqual(['road']);
    // Ten quiet minutes standing still is a stop, not a hole.
    expect(stretchesOf([at(78, T0), at(78.001, T0 + 30 * MIN)])).toEqual(['road']);
  });

  it('calls a jump faster than a lorry drives a hole, however soon', () => {
    // ~5.3 km in one minute is ~318 km/h.
    expect(stretchesOf([at(78, T0), at(78.05, T0 + MIN)])).toEqual(['hole']);
    expect(stretchesOf([at(78, T0), at(78.05, T0)])).toEqual(['hole']);
  });

  it('splits at the payload’s breaks, and cannot judge points without times', () => {
    expect(stretchesOf([at(78), at(78.001), at(78.002)], [2])).toEqual(['road', 'hole']);
    expect(stretchesOf([at(78), at(78.5)])).toEqual(['road']);
    // A break out of range, or at 0, is ignored.
    expect(stretchesOf([at(78), at(78.001)], [0, 5])).toEqual(['road']);
    expect(stretchesOf([])).toEqual([]);
    expect(stretchesOf([at(78)])).toEqual([]);
  });

  it('joins each kind into one line, the runs sharing their ends', () => {
    const points = [
      at(78, T0),
      at(78.001, T0 + MIN),
      at(78.002, T0 + 2 * MIN),
      at(78.1, T0 + 40 * MIN),
      at(78.101, T0 + 41 * MIN),
    ];
    const runs = pathRuns(points);
    expect(runs.map(r => r.kind)).toEqual(['road', 'hole', 'road']);
    expect(runs.map(r => r.coordinates.length)).toEqual([3, 2, 2]);
    expect(runs[1].coordinates[0]).toEqual(runs[0].coordinates[2]);
    expect(runs[2].coordinates[0]).toEqual(runs[1].coordinates[1]);
    expect(pathRuns([at(78)])).toEqual([]);
  });

  it('says when the playhead is on a stretch with no readings', () => {
    const stretches = stretchesOf([at(78, T0), at(78.01, T0 + MIN, true), at(78.02, T0 + 2 * MIN), at(78.021, T0 + 3 * MIN)]);
    expect(quietAt(stretches, 0)).toBe(true);
    expect(quietAt(stretches, 2)).toBe(false);
    // Past the end it holds the last stretch; before the start, the first.
    expect(quietAt(stretches, 99)).toBe(false);
    expect(quietAt(stretches, -1)).toBe(true);
    expect(quietAt([], 0)).toBe(false);
  });

  it('draws in the web’s route blue', () => {
    expect(PATH_BLUE).toBe('#2563eb');
  });
});

describe('stop pins', () => {
  it('numbers stops in the order they happened, aligned with the list', () => {
    const halts = [
      { startedAt: '2026-10-05T09:00:00Z' },
      { startedAt: '2026-10-05T07:00:00Z' },
      { startedAt: '2026-10-05T08:00:00Z' },
    ];
    expect(stopNumbers(halts, h => h.startedAt)).toEqual([3, 1, 2]);
  });

  it('keeps the given order on a tie, and puts stops with no time last', () => {
    expect(stopNumbers([{ t: 5 }, { t: null }, { t: 5 }, { t: 1 }], s => s.t)).toEqual([2, 4, 3, 1]);
    expect(stopNumbers([], () => 0)).toEqual([]);
  });

  it('labels a stop by its place, reason first, else how long it stood', () => {
    expect(stopLabel({ place: 'Kurnool', reason: 'Food', minutes: 40 })).toBe('Food · Kurnool');
    expect(stopLabel({ place: 'Kurnool', minutes: 40 })).toBe('Kurnool');
    expect(stopLabel({ place: '  ', minutes: 40 })).toBe('40 min');
    expect(stopLabel({ minutes: 125, ongoing: true })).toBe('2 h 5 min · now');
  });

  it('paints a stop orange, red while the lorry is still there', () => {
    expect(STOP_COLOURS.done).toBe('#f97316');
    expect(STOP_COLOURS.ongoing).toBe(RED);
  });
});

describe('the replay payload — road-snapped points', () => {
  it('keeps the server’s est mark on a guessed point', () => {
    const points = readPoints([
      { lat: 17, lng: 78, t: T0, v: 30, src: 'gps' },
      { lat: 17, lng: 78.01, t: T0 + MIN, v: 30, src: 'gps', est: true },
      { lat: 17, lng: 78.02, t: T0 + 2 * MIN, v: 30, src: 'gps', est: 'yes' },
    ]);
    expect(points.map(p => p.est)).toEqual([undefined, true, undefined]);
  });

  it('counts positions from the readings, never the road points', () => {
    const base = {
      trip: { id: 't1' },
      window: {},
      points: [
        { lat: 17, lng: 78, t: T0, src: 'gps' },
        { lat: 17, lng: 78.01, t: T0 + MIN, src: 'gps' },
        { lat: 17, lng: 78.02, t: T0 + 2 * MIN, src: 'gps' },
      ],
    };
    const snapped = readReplay({ ...base, snapped: true, readings: 2 })!;
    expect(snapped.snapped).toBe(true);
    expect(snapped.readings).toBe(2);
    expect(positionsCount(snapped)).toBe(2);

    // An older server: no count, and its points are the readings.
    const old = readReplay(base)!;
    expect(old.snapped).toBe(false);
    expect(old.readings).toBeNull();
    expect(positionsCount(old)).toBe(3);

    // Snapped with no count has no honest figure.
    expect(positionsCount(readReplay({ ...base, snapped: true }))).toBeNull();
    expect(positionsCount(readReplay({ ...base, readings: -4 }))).toBe(3);
    expect(positionsCount(null)).toBeNull();
  });

  it('shows the count as a chip only when there is one', () => {
    expect(positionsChip(1204)).toEqual({ key: 'positions', label: 'Positions', value: '1,204' });
    expect(positionsChip(0)).toBeNull();
    expect(positionsChip(null)).toBeNull();
  });
});
