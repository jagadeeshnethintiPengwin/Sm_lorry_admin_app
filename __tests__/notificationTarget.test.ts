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

  it('leaves other bare paths, and nothing at all, as text', () => {
    expect(notificationTarget('/drivers')).toBeNull();
    expect(notificationTarget('/')).toBeNull();
    expect(notificationTarget('')).toBeNull();
    expect(notificationTarget(undefined)).toBeNull();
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

  it('waits for the navigator rather than navigating blind', () => {
    mockReady.mockReturnValue(false);
    expect(openNotificationLink('/trips')).toBe(false);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
