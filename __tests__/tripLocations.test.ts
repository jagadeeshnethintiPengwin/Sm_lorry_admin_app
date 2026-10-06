/**
 * Edit locations' rules, the web panel's: only a running trip not yet handed
 * over can have its ends moved; the pickup locks once the load is aboard;
 * retyping lets go of the pin and typing the old name back restores it; a
 * moved end must be pinned; and Save sends only the end that moved.
 */
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
const mockApiGet = jest.fn();
jest.mock('../src/services/api.client', () => ({
  API_ORIGIN: 'http://api.test',
  apiClient: { get: (...a: unknown[]) => mockApiGet(...a) },
}));

import { placesService } from '../src/services/places.service';
import {
  PIN_PROBLEM,
  RECENT_CHIPS_MAX,
  canEditTripLocations,
  customerIdOf,
  endOfRecent,
  loadAboard,
  readRecentPlaces,
  recentChipsFor,
  spotKeyOf,
  usesLabel,
  locationsNoteOf,
  locationsSavedMessage,
  pickEnd,
  planTripLocations,
  retypeEnd,
  tripEndOf,
  type TripEnd,
} from '../src/utils/tripLocations';

const BOOKING = {
  reference: 'SMB214',
  pickupPlace: 'Kompally',
  pickupAddress: 'Kompally, Hyderabad, Telangana',
  pickupLat: '17.5361',
  pickupLng: 78.4867,
  dropPlace: 'Vijayawada',
  dropAddress: 'Benz Circle, Vijayawada',
  dropLat: 16.5062,
  dropLng: 80.648,
};

const initial = {
  pickup: tripEndOf(BOOKING, 'pickup'),
  drop: tripEndOf(BOOKING, 'drop'),
};

const GUNTUR = {
  place: 'Guntur',
  address: 'Brodipet, Guntur, Andhra Pradesh, India',
  latitude: 16.3067,
  longitude: 80.4365,
};

describe('who can edit the locations', () => {
  it('is offered while the trip is scheduled or in transit', () => {
    expect(canEditTripLocations({ status: 'SCHEDULED', deliveredAt: null })).toBe(true);
    expect(canEditTripLocations({ status: 'IN_TRANSIT', deliveredAt: null })).toBe(true);
  });

  it('goes once the load is handed over, delivered or cancelled', () => {
    expect(
      canEditTripLocations({ status: 'IN_TRANSIT', deliveredAt: '2026-10-05T08:00:00Z' }),
    ).toBe(false);
    expect(canEditTripLocations({ status: 'DELIVERED', deliveredAt: '2026-10-05T08:00:00Z' })).toBe(
      false,
    );
    expect(canEditTripLocations({ status: 'CANCELLED', deliveredAt: null })).toBe(false);
    expect(canEditTripLocations(null)).toBe(false);
  });
});

describe('the pickup lock', () => {
  it('locks once the timeline has PICKUP_COMPLETED', () => {
    expect(loadAboard([{ stage: 'ASSIGNED' }, { stage: 'PICKUP_COMPLETED' }])).toBe(true);
  });

  it('stays open before it — arrival at the pickup is not the load aboard', () => {
    expect(loadAboard([{ stage: 'ASSIGNED' }, { stage: 'REACHED_PICKUP' }])).toBe(false);
    expect(loadAboard([])).toBe(false);
    expect(loadAboard(undefined)).toBe(false);
  });

  it('ignores a pickup change while locked — only the drop is sent', () => {
    const plan = planTripLocations({
      initial,
      pickup: pickEnd(retypeEnd(initial.pickup, 'Medchal'), { ...GUNTUR, place: 'Medchal' }),
      drop: pickEnd(retypeEnd(initial.drop, 'Guntur'), GUNTUR),
      pickupLocked: true,
    });
    expect(plan.pickupMoved).toBe(false);
    expect(Object.keys(plan.body).sort()).toEqual(['dropAddress', 'dropLat', 'dropLng', 'dropPlace']);
  });
});

describe('the ends', () => {
  it('reads stored coordinates, text or number', () => {
    expect(initial.pickup).toEqual({
      place: 'Kompally',
      address: 'Kompally, Hyderabad, Telangana',
      lat: 17.5361,
      lng: 78.4867,
    });
    expect(tripEndOf({ dropPlace: 'X', dropLat: 16.5 }, 'drop')).toEqual({
      place: 'X',
      address: '',
      lat: null,
      lng: null,
    });
  });

  it('lets the pin go on retyping, and brings it back when the name is typed back', () => {
    const typed = retypeEnd(initial.drop, 'Vijayawad');
    expect(typed).toEqual({ place: 'Vijayawad', address: '', lat: null, lng: null });
    expect(retypeEnd(initial.drop, ' Vijayawada ')).toBe(initial.drop);
  });

  it('takes the picked spot and cuts a long address to the column', () => {
    const picked = pickEnd(retypeEnd(initial.drop, 'Guntur'), {
      ...GUNTUR,
      address: 'x'.repeat(250),
    });
    expect(picked.place).toBe('Guntur');
    expect(picked.address).toHaveLength(190);
    expect(picked.lat).toBe(16.3067);
    expect(picked.lng).toBe(80.4365);
  });

  it('names the end by the picked town, as the web panel does — not the suggestion’s own name', () => {
    // "Guntur Bus Stand" was tapped; the town is what the trip is filed under.
    const picked = pickEnd(retypeEnd(initial.drop, 'Guntur Bus Stand'), {
      ...GUNTUR,
      place: '  Guntur  ',
    });
    expect(picked.place).toBe('Guntur');
    // No town in the answer: the name the field showed stands.
    expect(pickEnd(retypeEnd(initial.drop, 'Guntur Bus Stand'), { ...GUNTUR, place: '' }).place).toBe(
      'Guntur Bus Stand',
    );
    expect(pickEnd(initial.drop, { ...GUNTUR, place: 'G'.repeat(250) }).place).toHaveLength(190);
  });
});

describe('what Save sends', () => {
  const plan = (pickup: TripEnd, drop: TripEnd, pickupLocked = false) =>
    planTripLocations({ initial, pickup, drop, pickupLocked });

  it('has nothing to send while nothing moved', () => {
    const nothing = plan(initial.pickup, initial.drop);
    expect(nothing.ready).toBe(false);
    expect(nothing.pickupMoved || nothing.dropMoved).toBe(false);
    expect(nothing.body).toEqual({});
  });

  it('refuses a changed end that was typed, not picked', () => {
    const typed = plan(initial.pickup, retypeEnd(initial.drop, 'Guntur'));
    expect(typed.dropMoved).toBe(true);
    expect(typed.dropProblem).toBe(PIN_PROBLEM);
    expect(typed.ready).toBe(false);
    expect(typed.body).toEqual({});

    const blank = plan(initial.pickup, retypeEnd(initial.drop, '  '));
    expect(blank.dropProblem).toBe('Enter the place.');
  });

  it('sends only the drop when only the drop moved', () => {
    const drop = plan(initial.pickup, pickEnd(retypeEnd(initial.drop, 'Guntur'), GUNTUR));
    expect(drop.ready).toBe(true);
    expect(drop.body).toEqual({
      dropPlace: 'Guntur',
      dropAddress: 'Brodipet, Guntur, Andhra Pradesh, India',
      dropLat: 16.3067,
      dropLng: 80.4365,
    });
  });

  it('sends only the pickup when only the pickup moved, the address falling back to the place', () => {
    const pickup = plan(
      pickEnd(retypeEnd(initial.pickup, 'Medchal'), {
        place: 'Medchal',
        address: '',
        latitude: 17.6299,
        longitude: 78.4815,
      }),
      initial.drop,
    );
    expect(pickup.body).toEqual({
      pickupPlace: 'Medchal',
      pickupAddress: 'Medchal',
      pickupLat: 17.6299,
      pickupLng: 78.4815,
    });
  });
});

describe('the words', () => {
  it('names who was told in the confirmation', () => {
    expect(
      locationsSavedMessage({
        tripReference: 'SMT166',
        pickupMoved: false,
        dropMoved: true,
        driverName: 'Ramesh Kumar',
      }),
    ).toBe(
      'Trip #SMT166: drop changed. The road and distance are re-planned, and the customer and Ramesh Kumar have been told.',
    );
    expect(
      locationsSavedMessage({
        tripReference: 'SMT166',
        pickupMoved: true,
        dropMoved: true,
        driverName: null,
      }),
    ).toBe(
      // No driver named: the customer alone, in the web panel's words.
      'Trip #SMT166: pickup and drop changed. The road and distance are re-planned, and the customer have been told.',
    );
  });

  it('says what saving does', () => {
    expect(locationsNoteOf(null)).toBe(
      'Saving re-plans the trip’s road and distance, records the change on its timeline, and tells the customer — the driver’s navigation takes the new spot. Off-route alerts start over against the new road.',
    );
    expect(locationsNoteOf('Ramesh Kumar')).toMatch(/tells the customer and Ramesh Kumar —/);
  });
});

describe('the customer\u2019s recent places', () => {
  const answer = {
    places: [
      { place: 'Medchal Yard', address: 'NH44, Medchal', lat: 17.6299, lng: 78.4815, uses: 9, lastUsedAt: '2026-09-30T08:00:00Z', kinds: ['pickup'] },
      { place: 'Vijayawada', address: 'Benz Circle, Vijayawada', lat: 16.5062, lng: 80.648, uses: 7, lastUsedAt: '2026-09-29T08:00:00Z', kinds: ['drop'] },
      { place: 'Guntur', address: 'Brodipet, Guntur', lat: '16.3067', lng: '80.4365', uses: 4, lastUsedAt: '2026-09-28T08:00:00Z', kinds: ['DROP'] },
      { place: '', address: 'No name', lat: 1, lng: 2, uses: 1, kinds: ['drop'] },
      { place: 'No pin', address: '', lat: null, lng: 2, uses: 1, kinds: ['drop'] },
    ],
  };

  it('reads the pinned, named places and leaves the rest out', () => {
    const places = readRecentPlaces(answer);
    expect(places.map(p => p.place)).toEqual(['Medchal Yard', 'Vijayawada', 'Guntur']);
    expect(places[2]).toEqual({
      place: 'Guntur',
      address: 'Brodipet, Guntur',
      lat: 16.3067,
      lng: 80.4365,
      uses: 4,
      lastUsedAt: '2026-09-28T08:00:00Z',
      kinds: ['drop'],
    });
    expect(readRecentPlaces(null)).toEqual([]);
    expect(readRecentPlaces({ places: 'nope' })).toEqual([]);
  });

  it('puts the places used as that end first, without where either end already is', () => {
    const places = readRecentPlaces(answer);
    expect(recentChipsFor(places, 'drop', initial.drop, initial.pickup).map(p => p.place)).toEqual([
      'Guntur',
      'Medchal Yard',
    ]);
    // The drop's spot is not offered as a pickup — a trip cannot start where it ends.
    expect(recentChipsFor(places, 'pickup', initial.pickup, initial.drop).map(p => p.place)).toEqual([
      'Medchal Yard',
      'Guntur',
    ]);
  });

  it('compares spots to four decimals, the server’s test for the same place', () => {
    expect(spotKeyOf(16.50621, 80.64798)).toBe('16.5062,80.6480');
    expect(spotKeyOf(null, 80.648)).toBeNull();
    const near = readRecentPlaces({
      places: [
        // Eleven metres from the drop as it stands, under another name.
        { place: 'Benz Circle', address: 'Vijayawada', lat: 16.50621, lng: 80.64798, uses: 3, kinds: ['drop'] },
        { place: 'Guntur', address: 'Brodipet, Guntur', lat: 16.3067, lng: 80.4365, uses: 1, kinds: ['drop'] },
      ],
    });
    expect(recentChipsFor(near, 'drop', initial.drop, initial.pickup).map(p => p.place)).toEqual([
      'Guntur',
    ]);
  });

  it('offers six at most', () => {
    const many = readRecentPlaces({
      places: Array.from({ length: 12 }, (_, i) => ({
        place: `Place ${i}`,
        address: '',
        lat: 10 + i,
        lng: 70 + i,
        uses: 12 - i,
        kinds: ['drop'],
      })),
    });
    expect(recentChipsFor(many, 'drop', initial.drop, initial.pickup)).toHaveLength(RECENT_CHIPS_MAX);
    expect(RECENT_CHIPS_MAX).toBe(6);
  });

  it('fills a pinned end from a chip', () => {
    const [medchal] = readRecentPlaces(answer);
    const end = endOfRecent(medchal, initial.pickup);
    expect(end).toEqual({ place: 'Medchal Yard', address: 'NH44, Medchal', lat: 17.6299, lng: 78.4815 });
    const plan = planTripLocations({ initial, pickup: end, drop: initial.drop, pickupLocked: false });
    expect(plan.ready).toBe(true);
    expect(plan.pickupProblem).toBeNull();
    expect(usesLabel(9)).toBe('used 9\u00d7');
  });

  it('puts the original back when the chip is the end’s own first spot — not a move', () => {
    const [, vijayawada] = readRecentPlaces(answer);
    const moved = endOfRecent(readRecentPlaces(answer)[2], initial.drop);
    expect(moved.place).toBe('Guntur');
    const back = endOfRecent({ ...vijayawada, place: 'Vijayawada Depot', address: 'Depot road' }, initial.drop);
    expect(back).toBe(initial.drop);
    const plan = planTripLocations({ initial, pickup: initial.pickup, drop: back, pickupLocked: false });
    expect(plan.dropMoved).toBe(false);
  });

  it('finds the booking\u2019s customer', () => {
    expect(customerIdOf({ customerId: 'cu_1', customer: { id: 'cu_2' } })).toBe('cu_1');
    expect(customerIdOf({ customer: { id: 'cu_2' } })).toBe('cu_2');
    expect(customerIdOf({})).toBeNull();
  });

  it('asks the customer\u2019s places route, and answers nothing when it fails', async () => {
    mockApiGet.mockResolvedValueOnce({ data: answer });
    const places = await placesService.recent('cu_1');
    expect(mockApiGet).toHaveBeenCalledWith('/customers/cu_1/places');
    expect(places).toHaveLength(3);

    mockApiGet.mockRejectedValueOnce(new Error('Not Found'));
    await expect(placesService.recent('cu_1')).resolves.toEqual([]);
  });
});
