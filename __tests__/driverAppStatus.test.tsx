/**
 * The driver app's live status — the web panel's words and colours, led by
 * the driver's duty: "Online · App open" (green), "Online · In background"
 * (green ring), "Online · Phone service tracking" (blue), "Online · No signal
 * since 20:09" (grey), "Offline" / "Offline · App open" (slate), with amber/red
 * chips for what on the phone is against tracking. A `driver-status` push
 * moves the cards at once and beats an older poll; a newer poll beats an older
 * push; an older server (no status at all) shows no line.
 */
const mockLive = jest.fn();
const mockTracking = jest.fn();
const mockRoute = jest.fn();
const mockRoad = jest.fn();
const mockHistoryTrip = jest.fn();
const mockAppStatus = jest.fn();

jest.mock('@services/fleet.service', () => ({
  tripService: {
    live: (...a: unknown[]) => mockLive(...a),
    tracking: (...a: unknown[]) => mockTracking(...a),
    route: (...a: unknown[]) => mockRoute(...a),
  },
  driverService: { appStatus: (...a: unknown[]) => mockAppStatus(...a) },
}));
jest.mock('@services/directions.service', () => ({
  directionsService: { road: (...a: unknown[]) => mockRoad(...a) },
}));
jest.mock('@services/routeHistory.service', () => ({
  routeHistoryService: {
    trip: (...a: unknown[]) => mockHistoryTrip(...a),
    unit: jest.fn(),
  },
}));
jest.mock('../src/screens/tracking/trackingApi', () => ({
  trackingApi: { trackers: jest.fn(), trail: jest.fn(), area: jest.fn().mockResolvedValue(null) },
}));
jest.mock('@hooks/useFocusedInterval', () => ({ useFocusedInterval: () => undefined }));
// The picked lorry's card reads its GPS signals; left pending, the line stays hidden.
jest.mock('@services/signals.service', () => ({
  signalsService: { driver: () => new Promise(() => {}), trip: () => new Promise(() => {}) },
}));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/common/TwoToneRoute', () => ({ RouteLegend: () => null }));
jest.mock('@components/buttons/Button', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
  };
});
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    Icon: () => null,
    BlinkDot: () => null,
    ListState: () => null,
    Card: ({
      children,
      onPress,
      accessibilityLabel,
    }: {
      children?: unknown;
      onPress?: () => void;
      accessibilityLabel?: string;
    }) => h(RN.Pressable, { onPress, accessibilityLabel }, children),
  };
});

import React from 'react';
import { Text, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { DriverAppCard, DriverAppStatusLine } from '../src/components/fleet/DriverAppStatus';
import { driverStatusWanted, publishDriverStatus } from '../src/services/driverStatusBus';
import { useTripsView } from '../src/screens/tracking/TripsView';
import type { TrackingViewModel } from '../src/screens/tracking/viewModel';
import {
  APP_STATUS_COLOURS,
  appStatusView,
  appStatusWarnings,
  batteryPercent,
  freshestStatus,
  LOCATION_ALARM_LABEL,
  WARNING_COLOURS,
  withPushedStatus,
  type DriverAppStatus,
} from '../src/utils/driverStatus';

const ist = (time: string, day: string) =>
  new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();
const NOW = Date.parse(ist('15:30', '2026-10-07'));

const status = (over: Partial<DriverAppStatus>): DriverAppStatus => ({
  driverId: 'd1',
  driverName: 'Ravi',
  connected: false,
  appState: null,
  online: true,
  lastSocketAt: null,
  lastFixAt: null,
  tracking: 'off',
  device: null,
  ...over,
});

/* ---------------------------------------------------------------- the line */

describe('what the line says', () => {
  it('names the five states in the web panel’s words and colours', () => {
    expect(appStatusView(status({ connected: true, appState: 'active', tracking: 'live' }), NOW)).toMatchObject({
      kind: 'open',
      label: 'Online · App open',
      colour: '#16a34a',
      outline: false,
    });
    expect(appStatusView(status({ connected: true, appState: 'background' }), NOW)).toMatchObject({
      kind: 'background',
      label: 'Online · In background',
      colour: '#16a34a',
      outline: true,
    });
    expect(appStatusView(status({ connected: false, tracking: 'live' }), NOW)).toMatchObject({
      kind: 'service',
      label: 'Online · Phone service tracking',
      colour: '#2563eb',
    });
    expect(
      appStatusView(status({ tracking: 'stale', lastFixAt: ist('20:09', '2026-10-06') }), NOW),
    ).toMatchObject({ kind: 'stale', label: 'Online · No signal since yesterday 20:09', colour: '#6b7280' });
    expect(appStatusView(status({ online: false, tracking: 'off' }), NOW)).toMatchObject({
      kind: 'offline',
      label: 'Offline',
      colour: APP_STATUS_COLOURS.offline,
    });
  });

  it('leads with duty: an offline driver reads grey, even with the app open', () => {
    // Offline means untracked, so an open app must not look like tracking.
    expect(
      appStatusView(status({ online: false, connected: true, appState: 'active' }), NOW),
    ).toMatchObject({ kind: 'offline', label: 'Offline · App open', colour: APP_STATUS_COLOURS.offline });
    expect(
      appStatusView(status({ online: false, connected: true, appState: 'background' }), NOW),
    ).toMatchObject({ kind: 'offline', label: 'Offline · In background', outline: false });
    expect(appStatusView(status({ online: false, connected: false, tracking: 'off' }), NOW)?.label).toBe(
      'Offline',
    );
    // An older server's 'stale' for an offline driver with a trip still reads as offline.
    expect(appStatusView(status({ online: false, tracking: 'stale' }), NOW)?.label).toBe('Offline');
    // Online but nothing heard and nothing expected (should not happen): never a green word.
    expect(appStatusView(status({ online: true, tracking: 'off' }), NOW)).toMatchObject({
      kind: 'offline',
      label: 'Online · No signal',
    });
  });

  it('copes with what an older server or app leaves out', () => {
    expect(appStatusView(null)).toBeNull();
    expect(appStatusView(undefined)).toBeNull();
    // Connected with no app state (an older app): it is open.
    expect(appStatusView({ driverId: 'd1', connected: true })?.label).toBe('App open');
    // Nothing but the id: off.
    expect(appStatusView({ driverId: 'd1' })?.label).toBe('Offline');
    // Stale with no time on it.
    expect(appStatusView({ driverId: 'd1', tracking: 'stale' })?.label).toBe('No signal');
    expect(appStatusView({ driverId: 'd1', device: null })?.warnings).toEqual([]);
  });

  it('raises a chip for each thing on the phone against tracking, red first', () => {
    expect(
      appStatusWarnings({
        battery: 12,
        locationPermission: 'whenInUse',
        gpsOn: false,
        powerSave: true,
        batteryOptimized: true,
      }),
    ).toEqual([
      { label: 'GPS off', level: 'red' },
      { label: 'Battery 12%', level: 'red' },
      { label: 'Location: only while using', level: 'amber' },
      { label: 'Battery saver on', level: 'amber' },
      { label: 'Battery optimisation on', level: 'amber' },
    ]);
    expect(appStatusWarnings({ locationPermission: 'denied' })).toEqual([
      { label: 'Location denied', level: 'red' },
    ]);
    expect(appStatusWarnings({ locationPermission: 'always', gpsOn: true, battery: 80 })).toEqual([]);
    expect(appStatusWarnings({ battery: 25 })).toEqual([{ label: 'Battery 25%', level: 'amber' }]);
    expect(appStatusWarnings({ battery: 15 })).toEqual([{ label: 'Battery 15%', level: 'red' }]);
    expect(appStatusWarnings({ battery: 10, charging: true })).toEqual([
      { label: 'Battery 10% · charging', level: 'amber' },
    ]);
    expect(batteryPercent(0.12)).toBe(12);
    expect(batteryPercent(1)).toBe(1);
    expect(batteryPercent(null)).toBeNull();
    expect(batteryPercent(-1)).toBeNull();
  });

  it('says so while the "location off" alarm rings on the phone, in place of GPS off', () => {
    expect(LOCATION_ALARM_LABEL).toBe('Location off · alarm ringing on phone');
    // Ringing with GPS off: the alarm chip leads and GPS off is not said twice.
    expect(appStatusWarnings({ locationAlarm: true, gpsOn: false, battery: 80 })).toEqual([
      { label: 'Location off · alarm ringing on phone', level: 'red' },
    ]);
    // Ringing for a missing permission: the cause stays beside it.
    expect(appStatusWarnings({ locationAlarm: true, locationPermission: 'denied', gpsOn: true })).toEqual([
      { label: 'Location off · alarm ringing on phone', level: 'red' },
      { label: 'Location denied', level: 'red' },
    ]);
    // Ahead of everything else on the phone.
    expect(
      appStatusWarnings({ locationAlarm: true, gpsOn: false, battery: 12, powerSave: true }).map(w => w.label),
    ).toEqual(['Location off · alarm ringing on phone', 'Battery 12%', 'Battery saver on']);
    // Silenced, or an older app that never says: GPS off as before, no alarm chip.
    expect(appStatusWarnings({ locationAlarm: false, gpsOn: false })).toEqual([{ label: 'GPS off', level: 'red' }]);
    expect(appStatusWarnings({ locationAlarm: null, gpsOn: false })).toEqual([{ label: 'GPS off', level: 'red' }]);
    // On the view the screens draw.
    expect(
      appStatusView(status({ connected: true, appState: 'background', device: { locationAlarm: true, gpsOn: false } }), NOW)
        ?.warnings,
    ).toEqual([{ label: 'Location off · alarm ringing on phone', level: 'red' }]);
  });

  it('keeps the app version and the phone for a press', () => {
    expect(
      appStatusView(
        status({
          connected: true,
          appState: 'active',
          lastSocketAt: ist('15:29', '2026-10-07'),
          device: { appVersion: '2.4.1', os: 'Android 14', model: 'Redmi Note 12' },
        }),
        NOW,
      )?.detail,
    ).toBe('SMT Driver 2.4.1 · Android 14 · Redmi Note 12 · last connected 15:29');
    expect(appStatusView(status({}), NOW)?.detail).toBeNull();
  });
});

describe('a push against a poll', () => {
  const polled = status({ connected: true, appState: 'active' });
  const pushed = status({ connected: true, appState: 'background' });

  it('takes whichever is newer', () => {
    const live = withPushedStatus({}, pushed, 2000);
    expect(freshestStatus(polled, 1000, live)?.appState).toBe('background');
    expect(freshestStatus(polled, 3000, live)?.appState).toBe('active');
    expect(freshestStatus(polled, 1000, {})?.appState).toBe('active');
    expect(freshestStatus(null, 0, {})).toBeNull();
  });

  it('finds a push for a row with no status by its trip or its plate', () => {
    const live = withPushedStatus(
      {},
      { ...pushed, driverId: 'd9', tripId: 't9', vehicleRegistration: 'AP 31 TE 6165' },
      5,
    );
    expect(freshestStatus(null, 0, live, { tripId: 't9' })?.driverId).toBe('d9');
    expect(freshestStatus(null, 0, live, { registration: 'AP31TE6165' })?.driverId).toBe('d9');
    expect(freshestStatus(null, 0, live, { tripId: 'other', registration: 'X' })).toBeNull();
  });

  it('ignores a push it cannot key', () => {
    const live = {};
    expect(withPushedStatus(live, null)).toBe(live);
    expect(withPushedStatus(live, { connected: true })).toBe(live);
    expect(withPushedStatus(live, 'nonsense')).toBe(live);
  });
});

/* ---------------------------------------------------------------- rendered */

const textOf = (node: ReactTestInstance): string =>
  ([] as unknown[])
    .concat(node.props.children)
    .map(child =>
      typeof child === 'string' || typeof child === 'number'
        ? String(child)
        : child && typeof child === 'object' && 'props' in (child as object)
          ? textOf({ props: (child as { props: unknown }).props } as ReactTestInstance)
          : '',
    )
    .join('');
const texts = (root: ReactTestInstance) => root.findAll(n => n.type === Text).map(textOf);
const says = (root: ReactTestInstance, words: string) => texts(root).some(t => t.includes(words));
const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
};
/** A `driver-status` push, as the socket hands it to the screens. */
const push = async (payload: DriverAppStatus) => {
  await act(async () => {
    publishDriverStatus(payload);
  });
  await flush();
};

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (element: React.ReactElement) => {
  await act(async () => {
    mounted = TestRenderer.create(element);
  });
  await flush();
  return mounted!.root;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTracking.mockResolvedValue({ halts: [] });
  mockRoute.mockResolvedValue(null);
  mockRoad.mockResolvedValue(null);
  mockHistoryTrip.mockResolvedValue(null);
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

describe('DriverAppStatusLine', () => {
  it('draws the dot, the words and the chips — or only the chips', async () => {
    const quiet = status({
      tracking: 'stale',
      lastFixAt: ist('20:09', '2026-10-06'),
      device: { battery: 9, powerSave: true },
    });
    let root = await render(<DriverAppStatusLine status={quiet} />);
    expect(texts(root)[0]).toMatch(/^Online · No signal since /);
    expect(texts(root).slice(1)).toEqual(['Battery 9%', 'Battery saver on']);

    act(() => mounted?.unmount());
    root = await render(<DriverAppStatusLine status={quiet} hideLabel />);
    expect(texts(root)).toEqual(['Battery 9%', 'Battery saver on']);

    act(() => mounted?.unmount());
    root = await render(<DriverAppStatusLine status={null} />);
    expect(texts(root)).toEqual([]);
  });

  it('draws the ringing alarm as a red chip, and no GPS off chip', async () => {
    const root = await render(
      <DriverAppStatusLine
        status={status({ connected: false, tracking: 'stale', device: { locationAlarm: true, gpsOn: false } })}
        hideLabel
      />,
    );
    expect(texts(root)).toEqual(['Location off · alarm ringing on phone']);
    const chip = root.findAll(n => n.type === Text).find(n => textOf(n) === LOCATION_ALARM_LABEL)!;
    expect(chip.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: WARNING_COLOURS.red.fg })]));
  });
});

let vm: TrackingViewModel;
const TripsProbe: React.FC = () => {
  vm = useTripsView({
    active: true,
    mapRef: { current: { fitTo: jest.fn(), focusOn: jest.fn(), zoomBy: jest.fn() } } as never,
    setSnap: jest.fn(),
    navigation: { navigate: jest.fn(), push: jest.fn() } as never,
  });
  return (
    <View>
      {vm.sheetBody}
      {vm.card}
    </View>
  );
};

const ROW = {
  tripId: 't1',
  reference: 'SMT181',
  status: 'IN_TRANSIT',
  registration: 'KA01AU4799',
  driver: 'Ravi',
  location: { lat: 14.71, lng: 79.99 },
  lastPingAt: new Date().toISOString(),
  lastSeenAt: new Date().toISOString(),
  stale: false,
  source: 'app',
  appStatus: status({
    connected: true,
    appState: 'active',
    tracking: 'live',
    device: { locationPermission: 'whenInUse', battery: 12, appVersion: '2.4.1' },
  }),
};

describe('Live Fleet Map trip cards', () => {
  it('show the polled status, then move at once on a push for that driver', async () => {
    mockLive.mockResolvedValue([ROW, { ...ROW, tripId: 't2', reference: 'SMT182', driver: 'Suresh', appStatus: undefined }]);
    const root = await render(<TripsProbe />);
    expect(says(root, 'App open')).toBe(true);
    expect(says(root, 'Location: only while using')).toBe(true);
    expect(says(root, 'Battery 12%')).toBe(true);
    // The older-server row shows no line at all.
    expect(root.findAll(n => typeof n.type === 'string' && n.props.testID === 'app-status-open')).toHaveLength(1);

    // The driver puts the app away and the phone service takes over.
    await push(status({ connected: false, tracking: 'live' }));
    expect(says(root, 'App open')).toBe(false);
    expect(says(root, 'Phone service tracking')).toBe(true);
    // Back to the foreground.
    await push(status({ connected: true, appState: 'background', tracking: 'live' }));
    expect(says(root, 'In background')).toBe(true);
    // A push for somebody else leaves this card alone.
    await push(status({ driverId: 'someone-else', tracking: 'off' }));
    expect(says(root, 'In background')).toBe(true);
    expect(says(root, 'Offline')).toBe(false);
  });

  it('a push from a phone whose alarm starts ringing puts the alarm chip on the card', async () => {
    mockLive.mockResolvedValue([ROW]);
    const root = await render(<TripsProbe />);
    expect(says(root, LOCATION_ALARM_LABEL)).toBe(false);
    await push(status({ connected: true, appState: 'active', tracking: 'stale', device: { locationAlarm: true, gpsOn: false } }));
    expect(says(root, LOCATION_ALARM_LABEL)).toBe(true);
    expect(says(root, 'GPS off')).toBe(false);
    // Location back on: the alarm stops and the chip goes.
    await push(status({ connected: true, appState: 'active', tracking: 'live', device: { locationAlarm: false, gpsOn: true } }));
    expect(says(root, LOCATION_ALARM_LABEL)).toBe(false);
  });

  it('a push reaches a row the server sent no status for, by its trip', async () => {
    mockLive.mockResolvedValue([{ ...ROW, appStatus: undefined }]);
    const root = await render(<TripsProbe />);
    expect(says(root, 'App open')).toBe(false);
    await push(status({ driverId: 'd7', tripId: 't1', connected: true, appState: 'active' }));
    expect(says(root, 'App open')).toBe(true);
  });

  it('the picked card carries the line too', async () => {
    mockLive.mockResolvedValue([ROW]);
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t1'));
    await flush();
    expect(texts(root).filter(t => t === 'Online · App open').length).toBeGreaterThanOrEqual(1);
  });
});

describe('the fleet room', () => {
  it('is wanted only while a screen listens', async () => {
    mockLive.mockResolvedValue([]);
    expect(driverStatusWanted()).toBe(false);
    await render(<TripsProbe />);
    expect(driverStatusWanted()).toBe(true);
    act(() => mounted?.unmount());
    mounted = null;
    expect(driverStatusWanted()).toBe(false);
  });
});

describe('DriverAppCard on a detail screen', () => {
  it('reads drivers/:id/status, then follows the pushes', async () => {
    mockAppStatus.mockResolvedValue(status({ driverId: 'd1', connected: false, tracking: 'live' }));
    const root = await render(<DriverAppCard driverId="d1" />);
    expect(mockAppStatus).toHaveBeenCalledWith('d1');
    expect(says(root, 'DRIVER APP')).toBe(true);
    expect(says(root, 'Phone service tracking')).toBe(true);

    await push(status({ driverId: 'd1', connected: true, appState: 'active', device: { gpsOn: false } }));
    expect(says(root, 'App open')).toBe(true);
    expect(says(root, 'GPS off')).toBe(true);
  });

  it('shows nothing on a server that knows nothing of it', async () => {
    mockAppStatus.mockRejectedValue(new Error('404'));
    const root = await render(<DriverAppCard driverId="d1" />);
    expect(root.findAll(n => n.props.testID === 'driver-app-card')).toHaveLength(0);
  });

  it('starts from the record’s own status before the first read lands', async () => {
    mockAppStatus.mockReturnValue(new Promise(() => {}));
    const root = await render(
      <DriverAppCard driverId="d1" initial={status({ tracking: 'stale', lastFixAt: ist('09:00', '2026-10-05') })} />,
    );
    expect(says(root, 'No signal since')).toBe(true);
  });
});
