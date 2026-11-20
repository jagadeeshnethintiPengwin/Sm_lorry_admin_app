/**
 * The dashboard's honesty about what it could and could not read:
 *
 *   - RECENT ALERTS that failed to load say so, with Retry — not "Nothing to
 *     report.", an all-clear nobody gave;
 *   - pulling down reads everything again (the failure banner has always
 *     promised the gesture);
 *   - "N bookings awaiting approval" opens Bookings on Pending, and reads
 *     "1 booking" for one;
 *   - THIS WEEK marks today by the India day the server buckets by, so the
 *     first hours after midnight IST do not mark yesterday.
 */
const mockNavigate = jest.fn();
const mockDashboard = jest.fn();
const mockPerDay = jest.fn();
const mockRecent = jest.fn();
const mockLive = jest.fn(() => Promise.resolve([] as unknown[]));
const mockPending = jest.fn(() => Promise.resolve([] as unknown[]));
const mockVehiclesFree = jest.fn(() => Promise.resolve([] as unknown[]));
const mockDriversFree = jest.fn(() => Promise.resolve([] as unknown[]));
const mockApprove = jest.fn();
const mockFollow = jest.fn((..._a: unknown[]) => true);

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate }),
    // Focus once, on mount — what a screen opened in a navigator sees first.
    useFocusEffect: (effect: () => void | (() => void)) => ReactLib.useEffect(effect, [effect]),
  };
});
jest.mock('@hooks/useTopInset', () => ({ useTopInset: () => 0 }));
jest.mock('@store/index', () => ({
  useAppSelector: (pick: (state: unknown) => unknown) => pick({ auth: { profile: { name: 'Raghu Ram' } } }),
}));
jest.mock('@services/auth.service', () => ({
  authService: { getProfile: () => Promise.resolve({ company: { name: 'Simhadri Transport' } }) },
}));
jest.mock('@services/realtime', () => ({ onLiveNotification: () => () => undefined }));
jest.mock('@services/report.service', () => ({
  reportService: {
    dashboard: (...a: unknown[]) => mockDashboard(...a),
    tripsPerDay: (...a: unknown[]) => mockPerDay(...a),
  },
}));
jest.mock('@services/alerts.service', () => ({
  alertsService: {
    recent: (...a: unknown[]) => mockRecent(...a),
    markReadQuietly: jest.fn(),
  },
}));
jest.mock('@services/dashboard.service', () => ({
  dashboardService: { pendingBookings: () => mockPending() },
}));
jest.mock('@services/fleet.service', () => ({
  notificationService: { unreadCount: () => Promise.resolve(0) },
  tripService: { live: () => mockLive() },
  vehicleService: { available: () => mockVehiclesFree() },
  driverService: { available: () => mockDriversFree() },
  bookingService: { approve: (...a: unknown[]) => mockApprove(...a) },
}));
jest.mock('@navigation/navigationRef', () => ({
  followNotificationTarget: (...a: unknown[]) => mockFollow(...a),
}));
/* The approve confirmation, as a stand-in that carries its props. */
jest.mock('@components/bookings/ApproveAssignDialog', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    ApproveAssignDialog: (props: Record<string, unknown>) =>
      props.visible ? ReactLib.createElement(RN.View, { testID: 'approve-dialog', ...props }) : null,
  };
});
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return ({ children, colors, style }: { children?: unknown; colors: string[]; style?: unknown }) =>
    ReactLib.createElement(RN.View, { testID: 'gradient', colors, style }, children);
});
/*
 * The screen draws its gradients through the New-Architecture-safe wrapper,
 * which hands the raw library only an absolute fill — so the wrapper is the
 * element that carries a bar's own style and colours.
 */
jest.mock('@components/common/Gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    Gradient: ({ children, colors, style }: { children?: unknown; colors: string[]; style?: unknown }) =>
      ReactLib.createElement(RN.View, { testID: 'gradient', colors, style }, children),
  };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
/*
 * The containers pass their children through (the scroll view its refresh
 * control too), a card is a pressable, and every decoration draws nothing.
 */
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  const Wrap = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const named: Record<string, unknown> = {
    Screen: Wrap,
    Content: ({ children, refreshControl }: { children?: unknown; refreshControl?: unknown }) =>
      h(RN.View, { testID: 'content', refreshControl }, children),
    Card: ({ children, onPress }: { children?: unknown; onPress?: () => void }) =>
      h(RN.Pressable, { onPress }, children),
    RouteView: () => null,
  };
  return new Proxy(named, {
    get: (target, name: string) => (name in target ? target[name] : () => null),
  });
});

import React from 'react';
import { StyleSheet, Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { DashboardScreen } from '../src/screens/DashboardScreen';
import { gradients } from '../src/theme/colors';

const SUMMARY = {
  totalVehicles: 10,
  totalDrivers: 8,
  totalCustomers: 30,
  activeTrips: 2,
  completedTrips: 120,
  pendingBookings: 1,
  fleet: { inTrip: 2, available: 7, maintenance: 1 },
  drivers: { online: 5, onTrip: 2, offline: 1 },
};

/** The last seven India days, oldest first, ending on 10 Oct 2026 (a Saturday). */
const WEEK = ['04', '05', '06', '07', '08', '09', '10'].map(day => ({
  date: `2026-10-${day}`,
  completed: 1,
  active: 0,
}));

const ALERT = {
  id: 'n1',
  category: 'TRIPS',
  title: 'Trip SMT181 delivered',
  detail: 'Kompally → Vijayawada',
  link: null,
  readAt: null,
  createdAt: '2026-10-09T19:30:00.000Z',
};

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const texts = (root: ReactTestInstance) => root.findAll(node => node.type === Text).map(textOf);

let renderer: TestRenderer.ReactTestRenderer | null = null;

const render = async () => {
  await act(async () => {
    renderer = TestRenderer.create(<DashboardScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

beforeEach(() => {
  jest.useFakeTimers();
  // 01:30 on 10 Oct in India — still 9 Oct in UTC.
  jest.setSystemTime(new Date('2026-10-09T20:00:00.000Z'));
  mockNavigate.mockReset();
  mockDashboard.mockReset().mockResolvedValue(SUMMARY);
  mockPerDay.mockReset().mockResolvedValue(WEEK);
  mockRecent.mockReset().mockResolvedValue([ALERT]);
  mockLive.mockReset().mockResolvedValue([]);
  mockPending.mockReset().mockResolvedValue([]);
  mockVehiclesFree.mockReset().mockResolvedValue([]);
  mockDriversFree.mockReset().mockResolvedValue([]);
  mockApprove.mockReset();
  mockFollow.mockReset().mockReturnValue(true);
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
  jest.useRealTimers();
});

describe('DashboardScreen', () => {
  it('says the recent alerts could not be read, and retries them', async () => {
    mockRecent.mockRejectedValueOnce(new Error('Network down'));
    const root = await render();
    expect(texts(root)).toContain('Network down');
    expect(texts(root)).not.toContain('Nothing to report.');

    const retry = root.find(
      node =>
        node.props.accessibilityLabel === 'Retry loading the recent alerts' &&
        typeof node.props.onPress === 'function',
    );
    await act(async () => {
      retry.props.onPress();
    });
    expect(texts(root)).toContain('Trip SMT181 delivered');
    expect(texts(root)).not.toContain('Network down');
  });

  it('reads everything again on a pull', async () => {
    const root = await render();
    expect(mockDashboard).toHaveBeenCalledTimes(1);
    const control = root.findByProps({ testID: 'content' }).props.refreshControl;
    expect(control).toBeTruthy();
    await act(async () => {
      control.props.onRefresh();
    });
    expect(mockDashboard).toHaveBeenCalledTimes(2);
    expect(mockRecent).toHaveBeenCalledTimes(2);
  });

  it('opens Bookings on Pending, and says "1 booking"', async () => {
    const root = await render();
    expect(texts(root)).toContain('booking awaiting approval');
    const cta = root.find(
      node =>
        node.props.accessibilityLabel === '1 booking awaiting approval' &&
        typeof node.props.onPress === 'function',
    );
    await act(async () => {
      cta.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith('Tabs', {
      screen: 'Bookings',
      params: { tab: 'pending' },
    });
  });

  it("marks today's bar by the India day, not the UTC one", async () => {
    const root = await render();
    const bars = root
      // The host views only — each mock gradient is also matched as its own element.
      .findAll(node => typeof node.type === 'string' && node.props.testID === 'gradient')
      .filter(node => {
        const style = StyleSheet.flatten(node.props.style) ?? {};
        return typeof style.height === 'string' && style.height.endsWith('%') && style.flex === 1;
      });
    expect(bars).toHaveLength(7);
    const todays = bars.map(bar => bar.props.colors === gradients.navyHero);
    expect(todays).toEqual([false, false, false, false, false, false, true]);
    // 10 Oct 2026 is a Saturday, whatever the phone's own time zone.
    const axis = texts(root).filter(t => /^[SMTWF]$/.test(t));
    expect(axis[axis.length - 1]).toBe('S');
  });
});

const pressLabel = async (root: ReactTestInstance, label: string) => {
  const node = root.find(
    n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function',
  );
  await act(async () => {
    node.props.onPress();
  });
};

const PENDING_ROW = {
  id: 'bk_4',
  reference: 'SMB4',
  status: 'PENDING',
  pickupPlace: 'Guntur',
  dropPlace: 'Ongole',
  vehicleType: '17 Feet Truck',
  pickupAt: '2026-10-11T04:30:00.000Z',
  customer: { company: 'Deccan Cement Distributors' },
};

describe('DashboardScreen — live tracking and Accept', () => {
  it('counts a GPS unit gone quiet at its last fix as not reporting', async () => {
    mockLive.mockResolvedValue([
      // Reporting.
      { tripId: 't1', status: 'IN_TRANSIT', location: { lat: 17.1, lng: 81.8 }, stale: false, motion: 'moving', lastSeenAt: '2026-10-09T19:59:00.000Z' },
      // Went quiet but kept its last position — the case the app missed.
      { tripId: 't2', status: 'IN_TRANSIT', location: { lat: 16.5, lng: 80.6 }, stale: true, lastSeenAt: '2026-10-09T18:00:00.000Z' },
      // Never placed.
      { tripId: 't3', status: 'SCHEDULED', location: null, lastSeenAt: null },
    ]);
    const root = await render();
    expect(texts(root)).toContain('Fleet on the road · 2 active');
    expect(texts(root)).toContain('2 not reporting');
    expect(texts(root)).toContain('On route · 1');
    expect(texts(root)).toContain('No signal · 2');

    await pressLabel(root, 'Open the live map');
    expect(mockNavigate).toHaveBeenCalledWith('LiveFleetMap');
  });

  it('accepts on one tap — the picked pair confirmed first, then approved', async () => {
    mockPending.mockResolvedValue([PENDING_ROW]);
    mockVehiclesFree.mockResolvedValue([
      { id: 'v1', registration: 'TS08UC7310', type: '17 Ft Truck', status: 'AVAILABLE', documents: [], driver: { id: 'd2' } },
    ]);
    mockDriversFree.mockResolvedValue([
      { id: 'd2', status: 'ONLINE', documents: [], user: { name: 'Srinivas Goud', mobile: '9000000102' } },
    ]);
    mockApprove.mockResolvedValue({ trip: { id: 't9' } });
    const root = await render();
    await pressLabel(root, 'Accept booking SMB4');
    expect(mockApprove).not.toHaveBeenCalled();
    const dialog = root.findByProps({ testID: 'approve-dialog' });
    expect(dialog.props.picked).toBe(true);
    expect(dialog.props.vehicle).toEqual({ registration: 'TS08UC7310', type: '17 Ft Truck' });
    expect(dialog.props.driver).toEqual({ name: 'Srinivas Goud', mobile: '9000000102' });

    await act(async () => {
      await dialog.props.onConfirm();
    });
    // Only the pair, as the web sends it.
    expect(mockApprove).toHaveBeenCalledWith('bk_4', { vehicleId: 'v1', driverId: 'd2' });
    const done = root.findByProps({ testID: 'approve-dialog' });
    expect(String(done.props.done)).toContain('TS08UC7310');

    const before = mockDashboard.mock.calls.length;
    await act(async () => {
      done.props.onDone();
    });
    expect(root.findAllByProps({ testID: 'approve-dialog' })).toHaveLength(0);
    expect(mockDashboard.mock.calls.length).toBeGreaterThan(before);
  });

  it('opens Review & Assign when no free lorry of the type has its own driver', async () => {
    mockPending.mockResolvedValue([PENDING_ROW]);
    // All drivers are off duty: the server's free list is empty.
    mockVehiclesFree.mockResolvedValue([
      { id: 'v1', registration: 'TS08UC7310', type: '17 Ft Truck', status: 'AVAILABLE', documents: [], driver: { id: 'd2' } },
    ]);
    const root = await render();
    await pressLabel(root, 'Accept booking SMB4');
    expect(mockNavigate).toHaveBeenCalledWith('BookingReview', { bookingId: 'bk_4' });
    expect(root.findAllByProps({ testID: 'approve-dialog' })).toHaveLength(0);
  });

  it('opens an alert through the shared resolver, the feed when it cannot', async () => {
    mockRecent.mockResolvedValue([{ ...ALERT, link: '/drivers' }]);
    const root = await render();
    await pressLabel(root, 'Trip SMT181 delivered. Kompally → Vijayawada');
    expect(mockFollow).toHaveBeenCalledWith({ screen: 'Tabs', params: { screen: 'Drivers' } });

    mockFollow.mockReturnValue(false);
    await pressLabel(root, 'Trip SMT181 delivered. Kompally → Vijayawada');
    expect(mockNavigate).toHaveBeenCalledWith('Notifications');
  });
});
