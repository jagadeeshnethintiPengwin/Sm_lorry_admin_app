/**
 * A notification tap is followed only once the signed-in app is showing.
 *
 * Every screen sits on the root stack from launch, so a tap that cold-started
 * the app pushed the trip over Splash — and Splash's reset to the dashboard a
 * moment later wiped it. The link is now held until `Tabs` is on the stack
 * and followed from the container's state change.
 */
const mockNavigate = jest.fn();
const mockReady = jest.fn(() => true);
const mockRoutes = jest.fn((): Array<{ name: string }> => [{ name: 'Tabs' }]);
jest.mock('@react-navigation/native', () => ({
  createNavigationContainerRef: () => ({
    isReady: () => mockReady(),
    getRootState: () => ({ routes: mockRoutes() }),
    navigate: (...a: unknown[]) => mockNavigate(...a),
  }),
}));

import {
  followPendingNotificationLink,
  openNotificationLink,
} from '../src/navigation/navigationRef';

beforeEach(() => {
  mockNavigate.mockReset();
  mockReady.mockReset();
  mockReady.mockReturnValue(true);
  mockRoutes.mockReset();
  mockRoutes.mockReturnValue([{ name: 'Tabs' }]);
  // Nothing left held from the test before.
  followPendingNotificationLink();
  mockNavigate.mockReset();
});

describe('openNotificationLink', () => {
  it('opens the record at once when the dashboard is up', () => {
    expect(openNotificationLink('/trips/SMT42')).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith('TripDetails', { tripId: 'SMT42' });
  });

  it('holds a cold-start tap while Splash is showing, then opens it on the dashboard', () => {
    mockRoutes.mockReturnValue([{ name: 'Auth' }]);
    expect(openNotificationLink('/bookings/SMB214')).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();

    // Still on Splash / Sign in: nothing yet.
    followPendingNotificationLink();
    expect(mockNavigate).not.toHaveBeenCalled();

    // Splash resets to the dashboard.
    mockRoutes.mockReturnValue([{ name: 'Tabs' }]);
    followPendingNotificationLink();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('BookingReview', { bookingId: 'SMB214' });

    // Followed once, not on every later state change.
    followPendingNotificationLink();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('holds a tap that arrives before the navigator is mounted', () => {
    mockReady.mockReturnValue(false);
    expect(openNotificationLink('/vehicles/v1')).toBe(false);
    mockReady.mockReturnValue(true);
    followPendingNotificationLink();
    expect(mockNavigate).toHaveBeenCalledWith('VehicleDetails', { vehicleId: 'v1' });
  });

  it('holds nothing for a link this app has no screen for', () => {
    mockRoutes.mockReturnValue([{ name: 'Auth' }]);
    expect(openNotificationLink('/documents/SMB214')).toBe(false);
    mockRoutes.mockReturnValue([{ name: 'Tabs' }]);
    followPendingNotificationLink();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps only the latest held tap', () => {
    mockRoutes.mockReturnValue([{ name: 'Auth' }]);
    openNotificationLink('/trips/SMT1');
    openNotificationLink('/trips/SMT2');
    mockRoutes.mockReturnValue([{ name: 'Tabs' }, { name: 'Notifications' }]);
    followPendingNotificationLink();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('TripDetails', { tripId: 'SMT2' });
  });
});
