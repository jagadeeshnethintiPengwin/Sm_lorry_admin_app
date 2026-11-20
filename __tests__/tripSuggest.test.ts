/**
 * The Trips search's suggestion rules, as the web panel's `lib/trip-suggest`:
 *
 *   - the suggest answer is read safely, five a group at most, and its trips
 *     are left out (the list itself shows trips — the panel only narrows);
 *   - groups come in order (Customers, Drivers, Vehicles) with each row's
 *     main line, second line and count chip ("12 trips · 2 live", dimmed
 *     "No trips yet");
 *   - a picked entity becomes one filter param, a chip label and a header
 *     line that agrees with the chip's live count;
 *   - the order goes out as `sort` only when it is not the server's default,
 *     and an older API's refusal of the new fields is recognised;
 *   - the service sends the filter and the order, and asks `trips/suggest`.
 */
const mockGet = jest.fn();
jest.mock('../src/services/api.client', () => ({
  apiClient: { get: (...a: unknown[]) => mockGet(...a) },
  API_ORIGIN: 'http://test',
  ApiError: class ApiError extends Error {},
}));

import { tripOpsService } from '../src/services/tripOps.service';
import { listQuery } from '../src/utils/listPaging';
import {
  defaultSort,
  entityChipLabel,
  entityFilterParams,
  entityHeadline,
  entityKey,
  flatSuggestions,
  readSuggestions,
  readTripEntity,
  refusalOf,
  refusedParams,
  sortParam,
  sortTripsLocally,
  suggestionGroups,
  tripCountLabel,
} from '../src/utils/tripSuggest';

const RAW = {
  customers: [
    {
      id: 'c1',
      company: 'Brandix Apparel India Pvt Ltd',
      contactName: 'Brandix',
      mobile: '+919121589962',
      tripCount: 13,
      liveTripCount: 11,
    },
    { id: 'c2', company: '', contactName: 'Ravi', mobile: '', tripCount: 0, liveTripCount: 0 },
  ],
  drivers: [
    {
      id: 'd1',
      name: 'Manoj Kumar',
      mobile: '+918765144322',
      registration: 'AP31TE6165',
      tripCount: 1,
      liveTripCount: 1,
    },
  ],
  vehicles: [
    {
      id: 'v1',
      registration: 'AP31TE6165',
      type: 'Bolero Pickup',
      driverName: 'Manoj Kumar',
      tripCount: 4,
      liveTripCount: 1,
    },
  ],
  trips: [{ id: 't1', reference: 'SMT128', status: 'SCHEDULED', live: true }],
};

beforeEach(() => mockGet.mockReset());

describe('reading the suggestions', () => {
  it('keeps customers, drivers and vehicles and leaves the trips out', () => {
    const read = readSuggestions(RAW);
    expect(Object.keys(read)).toEqual(['customers', 'drivers', 'vehicles']);
    expect(read.vehicles[0]).toEqual(RAW.vehicles[0]);
  });

  it('survives a missing or odd answer, and caps each group at five', () => {
    expect(readSuggestions(null)).toEqual({ customers: [], drivers: [], vehicles: [] });
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `v${i}`, registration: `X${i}` }));
    const read = readSuggestions({ vehicles: [...many, { registration: 'no id' }, null] });
    expect(read.vehicles).toHaveLength(5);
    expect(read.vehicles[0]).toMatchObject({ tripCount: 0, liveTripCount: 0, type: '' });
  });
});

describe('the groups', () => {
  const groups = suggestionGroups(readSuggestions(RAW));

  it('come in order, with no Trips group, empty ones left out', () => {
    expect(groups.map(g => g.title)).toEqual(['Customers', 'Drivers', 'Vehicles']);
    expect(suggestionGroups(readSuggestions({ vehicles: RAW.vehicles })).map(g => g.title)).toEqual([
      'Vehicles',
    ]);
    expect(flatSuggestions(groups).map(r => r.key)).toEqual([
      'customer-c1',
      'customer-c2',
      'driver-d1',
      'vehicle-v1',
    ]);
  });

  it('give each row its main line, second line and count', () => {
    const [brandix, ravi] = groups[0].rows;
    expect(brandix).toMatchObject({
      title: 'Brandix Apparel India Pvt Ltd',
      subtitle: 'Brandix · +919121589962',
      countLabel: '13 trips · 11 live',
      noTrips: false,
    });
    // No firm: the contact is the name, and the chip is dimmed.
    expect(ravi).toMatchObject({ title: 'Ravi', subtitle: '', countLabel: 'No trips yet', noTrips: true });
    expect(groups[1].rows[0]).toMatchObject({
      title: 'Manoj Kumar',
      subtitle: '+918765144322 · AP31TE6165',
      countLabel: '1 trip · 1 live',
    });
    expect(groups[2].rows[0]).toMatchObject({
      title: 'AP31TE6165',
      subtitle: 'Bolero Pickup · Manoj Kumar',
      countLabel: '4 trips · 1 live',
      entity: { kind: 'vehicle', id: 'v1', label: 'AP31TE6165', tripCount: 4, liveTripCount: 1 },
    });
  });

  it('count trips the way the chip reads them', () => {
    expect(tripCountLabel(12, 2)).toBe('12 trips · 2 live');
    expect(tripCountLabel(1, 0)).toBe('1 trip');
    expect(tripCountLabel(3, 9)).toBe('3 trips · 3 live');
    expect(tripCountLabel(0, 0)).toBe('No trips yet');
  });
});

describe('a picked entity', () => {
  const vehicle = { kind: 'vehicle' as const, id: 'v1', label: 'AP31TE6165' };

  it('is one filter, one chip and one key', () => {
    expect(entityFilterParams(vehicle)).toEqual({ vehicleId: 'v1' });
    expect(entityFilterParams({ kind: 'customer', id: 'c1' })).toEqual({ customerId: 'c1' });
    expect(entityFilterParams(null)).toEqual({});
    expect(entityChipLabel(vehicle)).toBe('Vehicle: AP31TE6165');
    expect(entityChipLabel({ kind: 'driver', label: 'Manoj Kumar' })).toBe('Driver: Manoj Kumar');
    expect(entityKey(vehicle)).toBe('vehicle:v1');
    expect(entityKey(null)).toBe('');
  });

  it('reads back from a route param, and nothing else', () => {
    expect(readTripEntity({ ...vehicle, tripCount: 4 })).toEqual({ ...vehicle, tripCount: 4 });
    expect(readTripEntity({ kind: 'fleet', id: 'x' })).toBeNull();
    expect(readTripEntity({ kind: 'vehicle', id: ' ' })).toBeNull();
    expect(readTripEntity(undefined)).toBeNull();
  });

  it('heads the list with its total and a live count that agrees with the chip', () => {
    const counts = { all: 4, scheduled: 1, inTransit: 0, delivered: 3, cancelled: 0 };
    expect(entityHeadline(vehicle, counts)).toBe('4 trips for AP31TE6165 · 1 live');
    // A handed-over trip is in transit but not live — the chip's figure wins while it matches.
    const brandix = { label: 'Brandix', tripCount: 13, liveTripCount: 11 };
    const brandixCounts = { all: 13, scheduled: 3, inTransit: 9, delivered: 0, cancelled: 1 };
    expect(entityHeadline(brandix, brandixCounts)).toBe('13 trips for Brandix · 11 live');
    expect(entityHeadline(brandix, { ...brandixCounts, all: 14 })).toBe('14 trips for Brandix · 12 live');
    expect(entityHeadline(brandix, { ...brandixCounts, live: 10 })).toBe('13 trips for Brandix · 10 live');
    expect(entityHeadline({ label: 'Ravi' }, { all: 1, delivered: 1 })).toBe('1 trip for Ravi');
    expect(entityHeadline({ label: 'Ravi' }, {})).toBe('No trips for Ravi yet');
  });
});

describe('the order', () => {
  it('defaults to live first for an entity, newest first otherwise, and is sent only when changed', () => {
    expect(defaultSort(true)).toBe('live');
    expect(defaultSort(false)).toBe('newest');
    expect(sortParam('live', true)).toBeNull();
    expect(sortParam('newest', false)).toBeNull();
    expect(sortParam('newest', true)).toBe('newest');
    expect(sortParam('live', false)).toBe('live');
    expect(sortParam('oldest', true)).toBe('oldest');
  });

  it('can be put right on the phone for an API without sort', () => {
    const rows = [
      { id: 'a', status: 'DELIVERED', createdAt: '2026-09-03', booking: { pickupAt: '2026-09-05' } },
      { id: 'b', status: 'IN_TRANSIT', createdAt: '2026-09-01', deliveredAt: '2026-09-02', booking: {} },
      { id: 'c', status: 'SCHEDULED', createdAt: '2026-09-02', booking: { pickupAt: '2026-09-04' } },
    ];
    const ids = (sort: Parameters<typeof sortTripsLocally>[1]) =>
      sortTripsLocally(rows, sort).map(r => r.id);
    expect(ids('newest')).toEqual(['a', 'c', 'b']);
    expect(ids('oldest')).toEqual(['b', 'c', 'a']);
    // Handed over is not live; then the newest.
    expect(ids('live')).toEqual(['c', 'a', 'b']);
    // Soonest pickup first, none last.
    expect(ids('pickup')).toEqual(['c', 'a', 'b']);
  });

  it('knows an older API refusing the new fields', () => {
    expect(refusedParams(['property vehicleId should not exist'])).toEqual(['entity']);
    expect(refusedParams('property sort should not exist')).toEqual(['sort']);
    expect(
      refusedParams(['property customerId should not exist', 'property sort should not exist']),
    ).toEqual(['entity', 'sort']);
    expect(refusedParams('Trip not found')).toEqual([]);
    expect(
      refusalOf({ status: 400, payload: { message: ['property driverId should not exist'] } }),
    ).toEqual(['entity']);
    expect(refusalOf({ status: 500, message: 'property sort should not exist' })).toEqual([]);
    expect(refusalOf(new Error('offline'))).toEqual([]);
  });
});

describe('the requests', () => {
  it('sends the entity filter and the order with the other filters', async () => {
    expect(
      listQuery({ page: 1, limit: 20, status: null, search: '', vehicleId: 'v1', sort: 'oldest' }),
    ).toEqual({ page: 1, limit: 20, vehicleId: 'v1', sort: 'oldest' });
    mockGet.mockResolvedValue({ data: { items: [], meta: { total: 0 } } });
    await tripOpsService.page({ page: 1, limit: 20, customerId: 'c1', search: 'SMT', sort: null });
    expect(mockGet).toHaveBeenCalledWith('/trips', {
      params: { page: 1, limit: 20, customerId: 'c1', search: 'SMT' },
    });
  });

  it('asks trips/suggest for what was typed and reads the answer', async () => {
    mockGet.mockResolvedValue({ data: RAW });
    const answer = await tripOpsService.suggest('6165');
    expect(mockGet).toHaveBeenCalledWith('/trips/suggest', { params: { q: '6165' } });
    expect(answer.vehicles[0].registration).toBe('AP31TE6165');
    expect('trips' in answer).toBe(false);
  });
});
