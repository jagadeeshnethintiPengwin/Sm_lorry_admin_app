/**
 * A lorry's or driver's record: the lifetime trip tally the history endpoint
 * sends, the trip the Timeline opens, the lapsed-papers banner (read from the
 * dates, not the stored health), how fresh a phone's fix is, and one day's
 * GPS trail in numbers.
 *
 * The clock is pinned: 30 Sep 2026, noon in India.
 */
import {
  lapsedLine,
  lapsedPapers,
  revenueOf,
  timelineTrip,
  tripCountsOf,
  tripRoute,
  tripStatusMeta,
} from '../src/utils/fleetRecords';
import {
  LIVE_FIX_MAX_AGE_MS,
  coordsLabel,
  fixFreshness,
  sinceLabel,
} from '../src/utils/locationFreshness';
import {
  cleanTrail,
  haversineKm,
  regionFor,
  shiftDay,
  todayInput,
  trailSummary,
} from '../src/utils/trail';

const NOW = new Date('2026-09-30T06:30:00.000Z');

describe('trip history', () => {
  it('reads the lifetime counts and revenue, defaulting to zero', () => {
    expect(
      tripCountsOf({ counts: { all: 9, delivered: 6, inTransit: 1, cancelled: 2 } }),
    ).toEqual({ all: 9, scheduled: 0, inTransit: 1, delivered: 6, cancelled: 2 });
    expect(tripCountsOf(undefined).all).toBe(0);
    expect(revenueOf({ revenue: 48000 })).toBe(48000);
    expect(revenueOf(null)).toBe(0);
  });

  it('opens the timeline on the live trip, else the newest', () => {
    const trips = [
      { id: 'a', status: 'DELIVERED' },
      { id: 'b', status: 'IN_TRANSIT' },
    ];
    expect(timelineTrip(trips)?.id).toBe('b');
    expect(timelineTrip([{ id: 'c', status: 'DELIVERED' }])?.id).toBe('c');
    expect(timelineTrip([])).toBeNull();
  });

  it('draws the route and the status', () => {
    expect(tripRoute({ booking: { pickupPlace: 'Vizag', dropPlace: 'Hyderabad' } })).toBe(
      'Vizag → Hyderabad',
    );
    expect(tripRoute({ booking: null })).toBe('—');
    expect(tripStatusMeta('IN_TRANSIT')).toEqual({ label: 'IN TRANSIT', tone: 'gold' });
  });
});

describe('lapsedPapers', () => {
  const docs = [
    // Stamped VALID when saved, but its date has passed.
    { kind: 'INS', expiresAt: '2026-09-01', health: 'VALID' },
    { kind: 'PUC', expiresAt: '2026-10-10', health: 'VALID' },
    { kind: 'FIT', expiresAt: '2027-06-01', health: 'EXPIRED' },
    // No date — the stored health is the only word on it.
    { kind: 'RC', expiresAt: null, health: 'EXPIRED' },
    // A back and a photo carry no dates of their own.
    { kind: 'RC_BACK', expiresAt: null, health: 'EXPIRED' },
    { kind: 'PHOTO_FRONT', health: 'EXPIRED' },
  ];

  it('reads the dates today, expired first, and ignores backs and photos', () => {
    const lapsed = lapsedPapers(docs, NOW);
    expect(lapsed.map(p => `${p.kind}:${p.state}`)).toEqual([
      'INS:EXPIRED',
      'RC:EXPIRED',
      'PUC:EXPIRING',
    ]);
    expect(lapsedLine(lapsed.slice(0, 1).concat(lapsed[2]))).toBe(
      'Insurance has expired · Pollution certificate is expiring',
    );
    expect(lapsedPapers(undefined, NOW)).toEqual([]);
  });

  /*
   * A new lorry's four placeholders arrive stamped EXPIRING with no date — the
   * server's default for a paper nobody has filed. They are not running out:
   * the banner read "Fitness certificate is expiring · Insurance is expiring ·
   * …" on a lorry added a minute ago (the web's B11, seen in the app too).
   */
  it('does not call a dateless placeholder "expiring"', () => {
    const fresh = ['RC', 'INS', 'FIT', 'PUC'].map(kind => ({
      kind,
      expiresAt: null,
      health: 'EXPIRING',
    }));
    expect(lapsedPapers(fresh, NOW)).toEqual([]);
    // A real date still counts, whatever was stamped.
    expect(
      lapsedPapers([{ kind: 'INS', expiresAt: '2026-10-10', health: 'EXPIRING' }], NOW),
    ).toEqual([{ kind: 'INS', label: 'insurance', state: 'EXPIRING' }]);
  });
});

describe('fix freshness', () => {
  it('says how old a fix is', () => {
    expect(sinceLabel(new Date(NOW.getTime() - 20_000), NOW)).toBe('just now');
    expect(sinceLabel(new Date(NOW.getTime() - 12 * 60_000), NOW)).toBe('12 min ago');
    expect(sinceLabel(new Date(NOW.getTime() - 3 * 3_600_000), NOW)).toBe('3 hr ago');
    expect(sinceLabel(new Date(NOW.getTime() - 2 * 86_400_000), NOW)).toBe('2 days ago');
    expect(sinceLabel(null, NOW)).toBe('');
  });

  it('calls a fix past half an hour — or of unknown age — not live', () => {
    const fresh = new Date(NOW.getTime() - 5 * 60_000).toISOString();
    const old = new Date(NOW.getTime() - LIVE_FIX_MAX_AGE_MS - 60_000).toISOString();
    expect(fixFreshness(17.38, 78.48, fresh, NOW)).toEqual({
      has: true,
      stale: false,
      since: '5 min ago',
    });
    expect(fixFreshness(17.38, 78.48, old, NOW).stale).toBe(true);
    expect(fixFreshness(17.38, 78.48, null, NOW).stale).toBe(true);
    expect(fixFreshness(null, 78.48, fresh, NOW)).toEqual({ has: false, stale: false, since: '' });
    expect(coordsLabel(17.385044, 78.486671)).toBe('17.3850, 78.4867');
  });
});

describe('day trail', () => {
  const points = [
    { lat: 17.385, lng: 78.4867, recordedAt: '2026-09-30T02:00:00Z', speedKph: 0 },
    { lat: 0, lng: 0, recordedAt: '2026-09-30T02:05:00Z' },
    { lat: 17.4, lng: 78.5, recordedAt: '2026-09-30T02:30:00Z', speedKph: 42.6 },
    { lat: 17.45, lng: 78.55, recordedAt: '2026-09-30T03:00:00Z', speedKph: 55.2 },
  ];

  it('drops a (0, 0) glitch before measuring', () => {
    expect(cleanTrail(points)).toHaveLength(3);
    expect(cleanTrail(null)).toEqual([]);
  });

  it('sums the path, times the day and finds the top speed', () => {
    const sum = trailSummary(points);
    expect(sum.points).toBe(3);
    expect(sum.km).toBeCloseTo(
      Math.round((haversineKm(points[0], points[2]) + haversineKm(points[2], points[3])) * 10) / 10,
      5,
    );
    expect(sum.firstAt).toBe('2026-09-30T02:00:00Z');
    expect(sum.lastAt).toBe('2026-09-30T03:00:00Z');
    expect(sum.topSpeedKph).toBe(55);
    expect(trailSummary([]).topSpeedKph).toBeNull();
  });

  it('frames the fixes, and gives a lone fix a street-level frame', () => {
    const region = regionFor([points[0], points[3]]);
    expect(region?.latitude).toBeCloseTo((17.385 + 17.45) / 2, 6);
    expect(regionFor([points[0]])?.latitudeDelta).toBe(0.02);
    expect(regionFor([])).toBeNull();
  });

  it('steps days on the phone’s calendar', () => {
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('bad', 1)).toBe('bad');
    expect(todayInput(new Date(2026, 8, 30, 10))).toBe('2026-09-30');
  });
});
