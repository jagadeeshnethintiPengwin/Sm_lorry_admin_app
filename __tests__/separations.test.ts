/**
 * The driver-away alarm: silences are per episode, new episodes ring, closed
 * ones are forgotten, and the banner's sentence.
 */
import {
  freshAlerts,
  metresLabel,
  pruneSilenced,
  ringing,
  separationDetail,
  separationKey,
  type Separation,
} from '../src/utils/separations';

const alert = (over: Partial<Separation> = {}): Separation => ({
  tripId: 'trip-1',
  reference: 'SMT104',
  registration: 'AP31 TX 1234',
  driverName: 'Ramesh',
  metres: 240,
  place: 'Kompally',
  since: '2026-09-30T08:00:00.000Z',
  alertedAt: '2026-09-30T08:04:00.000Z',
  ...over,
});

describe('separationKey', () => {
  it('is one episode — the same trip alerting again is a new key', () => {
    expect(separationKey(alert())).not.toBe(
      separationKey(alert({ alertedAt: '2026-09-30T09:00:00.000Z' })),
    );
  });
});

describe('ringing', () => {
  it('leaves out the silenced episodes only', () => {
    const first = alert();
    const again = alert({ alertedAt: '2026-09-30T09:00:00.000Z' });
    const silenced = new Set([separationKey(first)]);
    expect(ringing([first, again], silenced)).toEqual([again]);
  });
});

describe('freshAlerts', () => {
  it('rings for every open alert on the first read when starting from nothing', () => {
    const { fresh, known } = freshAlerts(new Set(), [alert()]);
    expect(fresh).toHaveLength(1);
    expect(known.has(separationKey(alert()))).toBe(true);
  });

  it('only learns, without ringing, when told nothing was known yet', () => {
    const { fresh, known } = freshAlerts(null, [alert()]);
    expect(fresh).toHaveLength(0);
    expect(known.size).toBe(1);
  });

  it('rings once per episode, not on every read', () => {
    const first = freshAlerts(new Set(), [alert()]);
    const second = freshAlerts(first.known, [alert()]);
    expect(second.fresh).toHaveLength(0);
    const third = freshAlerts(second.known, [
      alert(),
      alert({ tripId: 'trip-2', reference: 'SMT200' }),
    ]);
    expect(third.fresh.map(a => a.tripId)).toEqual(['trip-2']);
  });
});

describe('pruneSilenced', () => {
  it('forgets silences for episodes that have closed', () => {
    const open = alert();
    const closed = alert({ tripId: 'trip-9' });
    const pruned = pruneSilenced(
      new Set([separationKey(open), separationKey(closed)]),
      [open],
    );
    expect([...pruned]).toEqual([separationKey(open)]);
  });
});

describe('wording', () => {
  it('reads distances in metres, then kilometres', () => {
    expect(metresLabel(84.4)).toBe('84 m');
    expect(metresLabel(1440)).toBe('1.4 km');
    expect(metresLabel(Number.NaN)).toBe('0 m');
  });

  it('names the driver, the gap, the lorry and where', () => {
    const text = separationDetail(alert());
    expect(text).toContain(
      "Ramesh's phone is 240 m from AP31 TX 1234's GPS unit near Kompally",
    );
    expect(text).toContain('since');
  });

  it('leaves out a place it does not have', () => {
    expect(separationDetail(alert({ place: null }))).not.toContain('near');
  });
});
