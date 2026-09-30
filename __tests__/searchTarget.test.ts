/**
 * Global search: each result opens its own record, worked out from the id's
 * kind prefix rather than the list-level web path the server sends.
 */
import {
  groupHits,
  searchTarget,
  type SearchHit,
} from '../src/utils/searchTarget';

const hit = (id: string, group: SearchHit['group']): SearchHit => ({
  id,
  group,
  title: id,
  subtitle: '',
  href: '/somewhere',
});

describe('searchTarget', () => {
  it('routes each kind to its detail screen with the record id', () => {
    expect(searchTarget({ id: 'veh-v1' })).toEqual({
      screen: 'VehicleDetails',
      params: { vehicleId: 'v1' },
    });
    expect(searchTarget({ id: 'drv-d1' })).toEqual({
      screen: 'DriverDetails',
      params: { driverId: 'd1' },
    });
    expect(searchTarget({ id: 'cus-c1' })).toEqual({
      screen: 'CustomerDetails',
      params: { customerId: 'c1' },
    });
    expect(searchTarget({ id: 'trp-t1' })).toEqual({
      screen: 'TripDetails',
      params: { tripId: 't1' },
    });
    expect(searchTarget({ id: 'bkg-b1' })).toEqual({
      screen: 'BookingReview',
      params: { bookingId: 'b1' },
    });
  });

  it('keeps a uuid with hyphens whole', () => {
    expect(
      searchTarget({ id: 'veh-3f2a9c1e-0b7d-4e21-9a55-1c2d3e4f5a6b' }),
    ).toEqual({
      screen: 'VehicleDetails',
      params: { vehicleId: '3f2a9c1e-0b7d-4e21-9a55-1c2d3e4f5a6b' },
    });
  });

  it('opens a document on its own screen', () => {
    expect(searchTarget({ id: 'doc-x1' })).toEqual({
      screen: 'DocumentDetails',
      params: { documentId: 'x1' },
    });
  });

  it('leaves an unknown or malformed id as text', () => {
    expect(searchTarget({ id: 'zzz-1' })).toBeNull();
    expect(searchTarget({ id: 'veh-' })).toBeNull();
    expect(searchTarget({ id: 'nonsense' })).toBeNull();
  });
});

describe('groupHits', () => {
  it('orders groups as the panel does and drops empty ones', () => {
    const grouped = groupHits([
      hit('trp-1', 'Trips'),
      hit('veh-1', 'Vehicles'),
      hit('trp-2', 'Trips'),
    ]);
    expect(grouped.map(g => g.group)).toEqual(['Vehicles', 'Trips']);
    expect(grouped[1].hits.map(h => h.id)).toEqual(['trp-1', 'trp-2']);
  });
});
