/**
 * Where a notification leads — the web panel's `resolveNotificationHref`, on
 * the phone. The server writes bare `/trips` (a trip emergency, a halt logged,
 * a replacement lorry) and `/admins` (another admin asked for a sign-in code);
 * the web opens the trips list and Admins & access for them, and so does this.
 */
const mockNavigate = jest.fn();
const mockReady = jest.fn(() => true);
jest.mock('@react-navigation/native', () => ({
  createNavigationContainerRef: () => ({
    isReady: () => mockReady(),
    // Signed in: links are followed only once the dashboard is on the stack.
    getRootState: () => ({ routes: [{ name: 'Tabs' }] }),
    navigate: (...a: unknown[]) => mockNavigate(...a),
  }),
}));

import { openNotificationLink } from '../src/navigation/navigationRef';
import { notificationTarget } from '../src/utils/notificationTarget';

beforeEach(() => {
  mockNavigate.mockReset();
  mockReady.mockReset();
  mockReady.mockReturnValue(true);
});

describe('notificationTarget — bare list links', () => {
  it('opens the trips list for a bare /trips', () => {
    expect(notificationTarget('/trips')).toEqual({ screen: 'Trips', params: undefined });
    expect(notificationTarget('/trips/')).toEqual({ screen: 'Trips', params: undefined });
    expect(notificationTarget('https://admin.example.com/trips')).toEqual({
      screen: 'Trips',
      params: undefined,
    });
  });

  it('opens Admins & access for /admins', () => {
    expect(notificationTarget('/admins')).toEqual({ screen: 'Staff', params: undefined });
  });

  it('still opens one trip when the link names it', () => {
    expect(notificationTarget('/trips/SMT42')).toEqual({
      screen: 'TripDetails',
      params: { tripId: 'SMT42' },
    });
  });

  it('opens the bare lists the web opens — tabs and stack screens alike', () => {
    expect(notificationTarget('/bookings')).toEqual({ screen: 'Tabs', params: { screen: 'Bookings' } });
    expect(notificationTarget('/drivers')).toEqual({ screen: 'Tabs', params: { screen: 'Drivers' } });
    expect(notificationTarget('/vehicles/')).toEqual({ screen: 'Tabs', params: { screen: 'Vehicles' } });
    expect(notificationTarget('/dashboard')).toEqual({ screen: 'Tabs', params: { screen: 'Home' } });
    expect(notificationTarget('/customers')).toEqual({ screen: 'Customers', params: undefined });
    expect(notificationTarget('/vehicle-requests')).toEqual({ screen: 'VehicleRequests', params: undefined });
    expect(notificationTarget('/live-tracking')).toEqual({ screen: 'LiveFleetMap', params: undefined });
    expect(notificationTarget('/notifications')).toEqual({ screen: 'Notifications', params: undefined });
  });

  it('leaves unknown bare paths, and nothing at all, as text', () => {
    expect(notificationTarget('/settings')).toBeNull();
    expect(notificationTarget('/nowhere')).toBeNull();
    expect(notificationTarget('/')).toBeNull();
    expect(notificationTarget('')).toBeNull();
    expect(notificationTarget(undefined)).toBeNull();
  });
});

describe('notificationTarget — the web resolver’s other rules', () => {
  it('reads a panel route with a query, as the web trusts it', () => {
    expect(notificationTarget('/bookings/review/?id=SMB214')).toEqual({
      screen: 'BookingReview',
      params: { bookingId: 'SMB214' },
    });
    expect(notificationTarget('/trips/view/?id=SMT42')).toEqual({
      screen: 'TripDetails',
      params: { tripId: 'SMT42' },
    });
    expect(notificationTarget('/drivers/view/?id=d1')).toEqual({
      screen: 'DriverDetails',
      params: { driverId: 'd1' },
    });
    expect(notificationTarget('/vehicle-requests/view/?id=vr1')).toEqual({
      screen: 'VehicleRequestDetails',
      params: { requestId: 'vr1' },
    });
  });

  it('carries the trip page’s own switches over', () => {
    expect(notificationTarget('/trips/view/?id=SMT42&deviation=1')).toEqual({
      screen: 'TripDetails',
      params: { tripId: 'SMT42', focus: 'deviation' },
    });
    expect(notificationTarget('/trips/view/?id=SMT42&reassign=1')).toEqual({
      screen: 'TripDetails',
      params: { tripId: 'SMT42', focus: 'reassign' },
    });
    expect(notificationTarget('/trips/view/?id=SMT42&tab=tracking')).toEqual({
      screen: 'LiveTripTrack',
      params: { tripId: 'SMT42' },
    });
    expect(notificationTarget('/live-tracking/?trip=t9')).toEqual({
      screen: 'LiveTripTrack',
      params: { tripId: 't9' },
    });
    expect(notificationTarget('/settings/?tab=users')).toEqual({ screen: 'Staff', params: undefined });
    expect(notificationTarget('/bookings/?tab=pending')).toEqual({
      screen: 'Tabs',
      params: { screen: 'Bookings' },
    });
  });

  it('drops a #fragment', () => {
    expect(notificationTarget('/trips/SMT42#halts')).toEqual({
      screen: 'TripDetails',
      params: { tripId: 'SMT42' },
    });
    expect(notificationTarget('/bookings#top')).toEqual({ screen: 'Tabs', params: { screen: 'Bookings' } });
  });

  it('URI-decodes the id, and keeps a malformed one as written', () => {
    expect(notificationTarget('/bookings/ST%202026%2F88')).toEqual({
      screen: 'BookingReview',
      params: { bookingId: 'ST 2026/88' },
    });
    expect(notificationTarget('/trips/view/?id=SMT%2042')).toEqual({
      screen: 'TripDetails',
      params: { tripId: 'SMT 42' },
    });
    expect(notificationTarget('/trips/50%')).toEqual({ screen: 'TripDetails', params: { tripId: '50%' } });
  });
});

describe('openNotificationLink — a push tap', () => {
  it('follows /trips to the trips list', () => {
    expect(openNotificationLink('/trips')).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith('Trips');
  });

  it('follows /admins to Admins & access', () => {
    expect(openNotificationLink('/admins')).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith('Staff');
  });

  it('follows a bare list to its tab', () => {
    expect(openNotificationLink('/drivers')).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith('Tabs', { screen: 'Drivers' });
  });

  it('waits for the navigator rather than navigating blind', () => {
    mockReady.mockReturnValue(false);
    expect(openNotificationLink('/trips')).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
