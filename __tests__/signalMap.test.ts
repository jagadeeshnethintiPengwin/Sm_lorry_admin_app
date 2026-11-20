/**
 * The GPS-points layer's sums on a native map: how many metres a screen
 * point covers (so a `Circle` dot keeps ~3.5 points at any zoom), the steps
 * that keep a pan from redrawing every dot, the tap matched to the nearest
 * dot within a finger's reach, the circle colours and the switch's caption.
 * The dots are an optional diagnostic: no map legend ever keys them.
 */
import { PHONE_NAVY, type MapSignals } from '../src/utils/gpsSignals';
import {
  DOT_TAP_POINTS,
  dotScale,
  gpsPointsCaption,
  hasSignalsToShow,
  metresPerPoint,
  nearestDot,
  sameDot,
  withAlpha,
} from '../src/utils/signalMap';
import { LEGENDS, historyLegend } from '../src/screens/tracking/legend';

const REGION = { latitude: 0, longitude: 78, latitudeDelta: 1, longitudeDelta: 1 };
const AREA = { width: 400, height: 400 };

const dot = (lat: number, lng: number, at = '2026-10-05T14:39:41.000Z') => ({
  lat,
  lng,
  at,
  accuracyM: 10,
  source: 'app' as const,
});

describe('dot size', () => {
  it('measures the metres a point covers across the map, shrinking with latitude', () => {
    // 1° of longitude at the equator over 400 points.
    expect(metresPerPoint(REGION, 400)).toBeCloseTo(111_320 / 400, 3);
    // At 60° a degree of longitude is half as long.
    expect(metresPerPoint({ ...REGION, latitude: 60 }, 400)).toBeCloseTo(111_320 / 800, 3);
    expect(metresPerPoint(REGION, 0)).toBeNull();
    expect(metresPerPoint({ ...REGION, longitudeDelta: 0 }, 400)).toBeNull();
  });

  it('rounds the scale to quarter-octave steps, so a pan does not redraw every dot', () => {
    const a = dotScale(270);
    const b = dotScale(275);
    expect(a).toBe(b);
    expect(a).toBe(256);
    expect(dotScale(540)).toBeCloseTo((a as number) * 2, 5);
    expect(dotScale(null)).toBeNull();
    expect(dotScale(0)).toBeNull();
  });
});

describe('a tap on the map', () => {
  // 400 points per degree: 0.01° is 4 points.
  it('picks the nearest dot within reach', () => {
    const dots = [dot(0.1, 78.1), dot(0.11, 78.1), dot(0.3, 78.3)];
    expect(nearestDot(dots, { latitude: 0.112, longitude: 78.1 }, REGION, AREA)).toBe(dots[1]);
    expect(nearestDot(dots, { latitude: 0.3, longitude: 78.32 }, REGION, AREA)).toBe(dots[2]);
  });

  it(`picks nothing farther than ${DOT_TAP_POINTS} points away`, () => {
    const dots = [dot(0.1, 78.1)];
    // 0.05° = 20 points.
    expect(nearestDot(dots, { latitude: 0.15, longitude: 78.1 }, REGION, AREA)).toBeNull();
    expect(nearestDot(dots, { latitude: 0.135, longitude: 78.1 }, REGION, AREA)).toBe(dots[0]);
    expect(nearestDot([], { latitude: 0.1, longitude: 78.1 }, REGION, AREA)).toBeNull();
    expect(nearestDot(dots, { latitude: 0.1, longitude: 78.1 }, REGION, { width: 0, height: 0 })).toBeNull();
  });

  it('knows the same fix after a re-read hands back new objects', () => {
    expect(sameDot(dot(1, 2), dot(1, 2))).toBe(true);
    expect(sameDot(dot(1, 2), dot(1, 2.0001))).toBe(false);
    expect(sameDot(dot(1, 2), dot(1, 2, '2026-10-05T14:40:00.000Z'))).toBe(false);
    expect(sameDot(null, dot(1, 2))).toBe(false);
  });
});

describe('colours and words', () => {
  it('turns a hex colour and an opacity into rgba', () => {
    expect(withAlpha(PHONE_NAVY, 0.4)).toBe('rgba(13,38,71,0.4)');
    expect(withAlpha('#ffffff', 2)).toBe('rgba(255,255,255,1)');
    expect(withAlpha('navy', 0.5)).toBe('navy');
  });

  const SIGNALS: MapSignals = {
    points: [dot(17.7, 83.2), { ...dot(17.71, 83.21), source: 'gps' }],
    gaps: [
      {
        from: '2026-10-05T14:39:00.000Z',
        to: '2026-10-05T16:00:00.000Z',
        minutes: 81,
        fromPoint: { lat: 17.7, lng: 83.2 },
        toPoint: { lat: 17.71, lng: 83.21 },
      },
    ],
  };

  it('says how many points the switch shows — never the gaps, which the map no longer draws', () => {
    expect(gpsPointsCaption(SIGNALS)).toEqual({ points: '2 points' });
    expect(gpsPointsCaption({ points: [dot(1, 1)], gaps: [] })).toEqual({ points: '1 point' });
    expect(hasSignalsToShow(SIGNALS)).toBe(true);
    expect(hasSignalsToShow({ points: [], gaps: [] })).toBe(false);
    expect(hasSignalsToShow(null)).toBe(false);
  });

  it('never keys the dots or a gap in a map legend — the line keys are only its two colours', () => {
    const keys = [
      ...historyLegend({ toComplete: true, stops: true }),
      ...LEGENDS.trips,
      ...LEGENDS.units,
      ...LEGENDS.replay,
    ].map(entry => entry.label);
    expect(keys).not.toContain('GPS point');
    expect(keys).not.toContain('No signal > 5 min');
  });
});
