/**
 * The notification rows that carry their own decision — an off-route alert
 * ("Allow or deny") and a replacement request ("Reassign …") — and the rule
 * that the server's list of what is still open decides, never the sentence.
 */
import {
  alertAction,
  deviationOffer,
  replacementOffer,
  tripKeyOf,
  type OpenDeviation,
  type OpenReplacement,
} from '../src/utils/alertOffers';

const deviation = (over: Partial<OpenDeviation> = {}): OpenDeviation => ({
  tripId: 'trip-1',
  reference: 'SMT104',
  driverName: 'Ramesh',
  since: '2026-09-30T08:00:00.000Z',
  limitMeters: 500,
  ...over,
});

const ask = (over: Partial<OpenReplacement> = {}): OpenReplacement => ({
  tripId: 'trip-1',
  reference: 'SMT104',
  needs: 'VEHICLE',
  ...over,
});

describe('tripKeyOf', () => {
  it('reads the trip segment of a path, a URL, and a path with extras', () => {
    expect(tripKeyOf('/trips/trip-1')).toBe('trip-1');
    expect(tripKeyOf('trips/trip-1/')).toBe('trip-1');
    expect(tripKeyOf('https://admin.example.com/trips/SMT104?x=1#top')).toBe(
      'SMT104',
    );
  });

  it('answers null for anything that is not one trip', () => {
    expect(tripKeyOf(null)).toBeNull();
    expect(tripKeyOf('')).toBeNull();
    expect(tripKeyOf('/bookings/SMB1')).toBeNull();
    expect(tripKeyOf('/trips/trip-1/replay')).toBeNull();
  });
});

describe('deviationOffer', () => {
  const row = { title: 'Driver off route', link: '/trips/trip-1' };

  it('offers the ruling while the server still lists the trip as open', () => {
    expect(deviationOffer(row, [deviation()])).toEqual(deviation());
  });

  it('offers nothing once the detour has been ruled on', () => {
    expect(deviationOffer(row, [])).toBeNull();
    expect(
      deviationOffer(row, [deviation({ tripId: 'other', reference: 'X' })]),
    ).toBeNull();
  });

  it('matches a link that names the trip by its reference', () => {
    expect(
      deviationOffer({ title: 'Driver off route', link: '/trips/SMT104' }, [
        deviation(),
      ]),
    ).not.toBeNull();
  });

  it('is only the alert itself — news about the same trip is not a prompt', () => {
    expect(
      deviationOffer({ title: 'Driver back on route', link: '/trips/trip-1' }, [
        deviation(),
      ]),
    ).toBeNull();
    expect(
      deviationOffer({ title: 'Trip started', link: '/trips/trip-1' }, [
        deviation(),
      ]),
    ).toBeNull();
  });
});

describe('replacementOffer', () => {
  const row = { title: 'Lorry replacement requested', link: '/trips/trip-1' };

  it('names the half that was asked for, as the route param spells it', () => {
    expect(replacementOffer(row, [ask({ needs: 'VEHICLE' })])).toMatchObject({
      label: 'Reassign lorry',
      need: 'vehicle',
      tripId: 'trip-1',
    });
    expect(replacementOffer(row, [ask({ needs: 'DRIVER' })])).toMatchObject({
      label: 'Reassign driver',
      need: 'driver',
    });
    expect(replacementOffer(row, [ask({ needs: 'BOTH' })])).toMatchObject({
      label: 'Reassign both',
      need: 'both',
    });
  });

  it('promises no half when the server could not read the note', () => {
    const offer = replacementOffer(row, [ask({ needs: null })]);
    expect(offer).toMatchObject({ label: 'Reassign' });
    expect(offer?.need).toBeUndefined();
  });

  it('accepts the older plain wording of the title', () => {
    expect(
      replacementOffer(
        { title: 'Replacement requested', link: '/trips/trip-1' },
        [ask()],
      ),
    ).not.toBeNull();
  });

  it('offers nothing once the handover has been made', () => {
    expect(replacementOffer(row, [])).toBeNull();
    expect(
      replacementOffer({ title: 'Trip started', link: '/trips/trip-1' }, [
        ask(),
      ]),
    ).toBeNull();
  });
});

describe('alertAction — where the row’s button leads', () => {
  it('opens an off-route alert on the trip with the deviation prompt up', () => {
    expect(
      alertAction(
        { title: 'Driver off route', link: '/trips/trip-1' },
        [deviation()],
        [],
      ),
    ).toEqual({
      label: 'Allow or deny',
      tone: 'red',
      kind: 'deviation',
      route: {
        screen: 'TripDetails',
        params: { tripId: 'trip-1', focus: 'deviation' },
      },
    });
  });

  it('opens a replacement request on the reassign screen with the half asked for', () => {
    expect(
      alertAction(
        { title: 'Driver replacement requested', link: '/trips/SMT104' },
        [],
        [ask({ needs: 'DRIVER' })],
      )?.route,
    ).toEqual({
      screen: 'ReassignTrip',
      params: { tripId: 'trip-1', need: 'driver' },
    });
  });

  it('sends no `need` when the half is unknown', () => {
    expect(
      alertAction(
        { title: 'Replacement requested', link: '/trips/trip-1' },
        [],
        [ask({ needs: null })],
      )?.route.params,
    ).toEqual({ tripId: 'trip-1' });
  });

  it('has no button for news, or for a decision already made', () => {
    expect(
      alertAction(
        { title: 'Trip started', link: '/trips/trip-1' },
        [deviation()],
        [ask()],
      ),
    ).toBeNull();
    expect(
      alertAction({ title: 'Driver off route', link: '/trips/trip-1' }, [], []),
    ).toBeNull();
  });
});
