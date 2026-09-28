/**
 * Live Tracking's pure rules: how a board row is read (tone, filter, pill),
 * the GPS-unit filters, the replay's interpolation and CSV, and the layout
 * that keeps the floating chrome from overlapping on short and tall phones.
 */
import type { LiveTrip } from '../src/services/fleet.service';
import {
  bucketOf,
  countBuckets,
  describeAge,
  matchesQuery,
  pillOf,
  toneOf,
} from '../src/utils/liveFleet';
import {
  controlColumns,
  dayLabel,
  istToday,
  positionAt,
  replayFileBase,
  replayTable,
  shiftDay,
  sheetSnaps,
  toCsv,
  trackingLayout,
  unitCounts,
  unitMatches,
} from '../src/screens/tracking/helpers';
import type { TrackerDevice, VehicleTrail } from '../src/screens/tracking/types';

const NOW = Date.parse('2026-09-26T10:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

const row = (over: Partial<LiveTrip>): LiveTrip => ({
  tripId: 't1',
  status: 'IN_TRANSIT',
  registration: 'AP 31 XX 1234',
  driver: 'Ramesh K',
  reference: 'TR-101',
  location: { lat: 17.4, lng: 78.5 },
  lastPingAt: ago(20),
  ...over,
});

describe('reading a board row', () => {
  it("believes the lorry's own unit over the trip's status", () => {
    // In transit on paper, parked on the ground — the old screen called this moving.
    const parked = row({ motion: 'parked', source: 'tracker' });
    expect(toneOf(parked, NOW)).toBe('parked');
    expect(bucketOf(parked, 'parked')).toBe('stopped');
    expect(pillOf(parked, 'parked')).toEqual({ label: 'PARKED', kind: 'parked' });

    expect(toneOf(row({ motion: 'idling' }), NOW)).toBe('idling');
    expect(toneOf(row({ motion: 'not_reporting' }), NOW)).toBe('no_signal');
  });

  it('falls back to status and ping age only for the phone feed', () => {
    expect(toneOf(row({ source: 'app' }), NOW)).toBe('moving');
    // Ten minutes of silence is "no signal".
    expect(toneOf(row({ source: 'app', lastPingAt: ago(11 * 60) }), NOW)).toBe('no_signal');
    expect(toneOf(row({ status: 'SCHEDULED', source: 'app' }), NOW)).toBe('parked');
  });

  it('never draws a fix that is not a place', () => {
    expect(toneOf(row({ location: null }), NOW)).toBe('no_signal');
    expect(toneOf(row({ location: { lat: 0, lng: 0 } }), NOW)).toBe('no_signal');
  });

  it('reads a handed-over load as delivered, not stopped', () => {
    const delivered = row({ motion: 'parked', deliveredAt: ago(600) });
    const tone = toneOf(delivered, NOW);
    expect(tone).toBe('delivered');
    expect(bucketOf(delivered, tone)).toBe('delivered');
    expect(pillOf(delivered, tone).label).toBe('DELIVERED · AWAITING COMPLETION');
  });

  it('counts a lorry off a trip as "not on a trip" whatever it is doing', () => {
    const idle = row({ status: 'IDLE', tripId: 'veh:v1', reference: '—', motion: 'moving' });
    const tone = toneOf(idle, NOW);
    expect(tone).toBe('moving');
    expect(bucketOf(idle, tone)).toBe('off_trip');
    expect(pillOf(idle, tone)).toEqual({ label: 'NOT ON A TRIP', kind: 'off_trip' });
    // Standing still off a trip is the yard (slate), not a stop on a run (red).
    expect(toneOf(row({ status: 'IDLE', motion: null, lastPingAt: ago(3 * 86400) }), NOW)).toBe(
      'yard',
    );
    expect(toneOf(row({ status: 'IDLE', motion: 'parked' }), NOW)).toBe('yard');
    // Being driven with no trip against it still shows as moving.
    expect(toneOf(row({ status: 'IDLE', motion: 'moving' }), NOW)).toBe('moving');
  });

  it('quotes a speed only when the unit reported one', () => {
    expect(pillOf(row({ motion: 'moving', speedKmph: 41.6 }), 'moving').label).toBe(
      'MOVING · 42 km/h',
    );
    expect(pillOf(row({ motion: 'moving', speedKmph: null }), 'moving').label).toBe('MOVING');
    expect(pillOf(row({ status: 'SCHEDULED', motion: 'parked' }), 'parked').label).toBe(
      'AT PICKUP',
    );
  });

  it('has counts that add up to the board', () => {
    const rows = [
      row({ motion: 'moving' }),
      row({ motion: 'parked' }),
      row({ motion: 'idling' }),
      row({ location: null }),
      row({ status: 'IDLE' }),
      row({ deliveredAt: ago(60) }),
    ];
    const counts = countBuckets(rows.map(r => bucketOf(r, toneOf(r, NOW))));
    expect(counts).toEqual({ moving: 1, stopped: 2, no_signal: 1, off_trip: 1, delivered: 1 });
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(rows.length);
  });

  it('searches plate, driver and trip number, ignoring spaces and #', () => {
    const r = row({});
    expect(matchesQuery(r, 'ap31xx')).toBe(true);
    expect(matchesQuery(r, '#tr-101')).toBe(true);
    expect(matchesQuery(r, 'ramesh')).toBe(true);
    expect(matchesQuery(r, 'suresh')).toBe(false);
    // A lorry off a trip has no trip number to match on.
    expect(matchesQuery(row({ status: 'IDLE', reference: '—' }), '—')).toBe(false);
  });

  it('describes ages at a glance', () => {
    expect(describeAge(null)).toBe('No fix yet');
    expect(describeAge(12)).toBe('12s ago');
    expect(describeAge(4 * 60 + 5)).toBe('4 min ago');
    expect(describeAge(3 * 3600)).toBe('3 h ago');
  });
});

const device = (over: Partial<TrackerDevice>): TrackerDevice => ({
  registration: 'AP31XX1234',
  deviceNumber: '1001',
  location: { lat: 17.4, lng: 78.5 },
  speedKmph: null,
  motion: 'parked',
  basis: 'track',
  movedMetres: null,
  measuredSpeedKmph: null,
  stale: false,
  ageSec: 30,
  heading: null,
  ignition: false,
  accurate: true,
  reportedAt: ago(30),
  firstSeenAt: ago(86400),
  lastMovedAt: null,
  stoppedForSec: null,
  todayKm: 0,
  vehicleId: 'v1',
  vehicleStatus: 'AVAILABLE',
  matched: true,
  ...over,
});

describe('GPS units', () => {
  const devices = [
    device({ registration: 'AP31XX1234', motion: 'moving' }),
    device({ registration: 'AP31XX7034', motion: 'parked' }),
    device({ registration: 'TS09AB0001', motion: 'not_reporting' }),
  ];

  it('filters by motion and a squashed, upper-cased plate', () => {
    expect(devices.filter(d => unitMatches(d, 'moving', ''))).toHaveLength(1);
    expect(devices.filter(d => unitMatches(d, 'all', 'ap 31 xx'))).toHaveLength(2);
    expect(devices.filter(d => unitMatches(d, 'all', 'ts09-ab'))).toHaveLength(1);
  });

  it('counts every filter', () => {
    expect(unitCounts(devices)).toEqual({
      all: 3,
      moving: 1,
      idling: 0,
      parked: 1,
      not_reporting: 1,
    });
  });

  it('works in India time for the trail day', () => {
    // 20:00 UTC is already the next day in India.
    expect(istToday(Date.parse('2026-09-25T20:00:00Z'))).toBe('2026-09-26');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(dayLabel('2026-09-26', '2026-09-26')).toBe('Today');
    expect(dayLabel('2026-09-25', '2026-09-26')).toBe('Yesterday');
  });
});

describe('replay', () => {
  const trail: VehicleTrail = {
    registration: 'AP31XX1234',
    distanceKm: 4,
    movingMinutes: 2,
    maxSpeedKmph: 40,
    stops: [],
    points: [
      { lat: 17, lng: 78, at: '2026-09-26T09:00:00Z', speedKmph: 0, motion: 'parked' },
      { lat: 18, lng: 79, at: '2026-09-26T09:01:00Z', speedKmph: 40, motion: 'moving', place: 'Kondapur' },
    ],
  };

  it('interpolates between readings, and holds at the ends', () => {
    const mid = positionAt(trail.points, Date.parse('2026-09-26T09:00:30Z'));
    expect(mid?.lat).toBeCloseTo(17.5);
    expect(mid?.lng).toBeCloseTo(78.5);
    // Heading for the second reading, so its motion is the one shown.
    expect(mid?.point.motion).toBe('moving');
    expect(positionAt(trail.points, Date.parse('2026-09-26T08:00:00Z'))?.lat).toBe(17);
    expect(positionAt(trail.points, Date.parse('2026-09-26T10:00:00Z'))?.lat).toBe(18);
    expect(positionAt([], NOW)).toBeNull();
  });

  it('builds the web panel’s CSV, oldest reading first', () => {
    const other: VehicleTrail = {
      ...trail,
      registration: 'TS09AB0001',
      points: [
        { lat: 16, lng: 77, at: '2026-09-26T08:59:00Z', speedKmph: 12.4, motion: 'idling', ignition: true },
      ],
    };
    const { headers, rows } = replayTable([trail, other], iso => iso);
    expect(headers).toEqual([
      'Time',
      'Vehicle',
      'Status',
      'Speed (km/h)',
      'Ignition',
      'Place',
      'Latitude',
      'Longitude',
    ]);
    expect(rows.map(r => r[1])).toEqual(['TS09AB0001', 'AP31XX1234', 'AP31XX1234']);
    expect(rows[0]).toEqual(['2026-09-26T08:59:00Z', 'TS09AB0001', 'Idling', 12, 'On', '', 16, 77]);
    expect(rows[2][2]).toBe('Moving');
    expect(rows[2][5]).toBe('Kondapur');
  });

  it('escapes cells and defuses formulas', () => {
    const csv = toCsv(['A', 'B'], [['=SUM(1)', 'Gajuwaka, Vizag'], ['say "hi"', 5]]);
    expect(csv.split('\n')).toEqual(['A,B', "'=SUM(1),\"Gajuwaka, Vizag\"", '"say ""hi""",5']);
  });

  it('names the file the way the web panel does', () => {
    expect(replayFileBase(60, new Date('2026-09-26T14:30:12Z'))).toBe(
      'vehicle-tracking-60min-2026-09-26T1430',
    );
  });
});

describe('layout on short and tall phones', () => {
  // Points, as the screen measures them.
  const small = { windowHeight: 640, topInset: 24, bottomInset: 48 };
  const tall = { windowHeight: 915, topInset: 47, bottomInset: 34 };
  const common = { headerHeight: 74, handleHeight: 21, spacing: 12, minMap: 162 };

  it('keeps the sheet peeking under a card on a tall phone', () => {
    const layout = trackingLayout({
      ...common,
      windowHeight: tall.windowHeight,
      topChromeBottom: tall.topInset + 130,
      bottomInset: tall.bottomInset,
      cardHeight: 220,
    });
    expect(layout.tucked).toBe(false);
    expect(layout.peek).toBe(74 + 34);
    const cardTop = tall.windowHeight - layout.cardBottom - 220;
    expect(cardTop - (tall.topInset + 130)).toBeGreaterThanOrEqual(common.minMap);
  });

  it('tucks the sheet to its handle on a 360 × 640 phone so the map keeps room', () => {
    const topChromeBottom = small.topInset + 130;
    const layout = trackingLayout({
      ...common,
      windowHeight: small.windowHeight,
      topChromeBottom,
      bottomInset: small.bottomInset,
      cardHeight: 220,
    });
    expect(layout.tucked).toBe(true);
    expect(layout.peek).toBe(21 + 48);
    const cardTop = small.windowHeight - layout.cardBottom - 220;
    // Nothing overlaps: the card sits between the top chrome and the sheet.
    expect(cardTop).toBeGreaterThan(topChromeBottom);
    expect(layout.cardBottom).toBeGreaterThan(layout.peek);
  });

  it('never makes "half" taller than "full"', () => {
    const snaps = sheetSnaps({ windowHeight: 640, topChromeBottom: 420, peek: 120, spacing: 12 });
    expect(snaps.half).toBeLessThanOrEqual(snaps.full);
    expect(snaps.peek).toBeLessThanOrEqual(snaps.half);
    expect(snaps.full).toBe(640 - 420 - 12);
  });

  it('wraps the map controls into a second column rather than under a card', () => {
    // Five 46pt buttons with 9pt spacing need 266pt.
    expect(controlColumns(5, 300, 46, 9)).toEqual([[0, 1, 2, 3, 4]]);
    expect(controlColumns(5, 150, 46, 9)).toEqual([[0, 1], [2, 3], [4]]);
    expect(controlColumns(5, 30, 46, 9)).toEqual([]);
  });
});
