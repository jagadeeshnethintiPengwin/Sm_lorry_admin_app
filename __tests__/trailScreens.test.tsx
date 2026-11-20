/**
 * The two day maps — a lorry's Day Trail and a trip's Location by day.
 *
 * Day Trail: a trail body without `trips` no longer takes the screen down,
 * and the halts of the trips that ran that day are pinned on the map, as on
 * every SMT map. Location by day: the trip's halts are pinned; a failed read
 * for a newly picked day says so with a way to ask again, instead of leaving
 * the previous day's path drawn under the new day's name.
 */
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack, push: jest.fn() }),
    useRoute: () => ({ params: mockParams }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    useIsFocused: () => true,
  };
});

const mockVehicleTrail = jest.fn();
const mockTracking = jest.fn();
const mockTripGet = jest.fn();
const mockDayTrail = jest.fn();
jest.mock('@services/fleetRecords.service', () => ({
  recordService: { vehicleTrail: (...a: unknown[]) => mockVehicleTrail(...a) },
}));
jest.mock('@services/fleet.service', () => ({
  tripService: {
    tracking: (...a: unknown[]) => mockTracking(...a),
    get: (...a: unknown[]) => mockTripGet(...a),
  },
}));
jest.mock('@services/tripOps.service', () => ({
  tripOpsService: { dayTrail: (...a: unknown[]) => mockDayTrail(...a) },
}));
// Behind the tracking hooks' module — native storage, stood in for.
jest.mock('@services/directions.service', () => ({ directionsService: { road: jest.fn() } }));
jest.mock('../src/screens/tracking/trackingApi', () => ({ trackingApi: { area: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Passthrough = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  return {
    Screen: Passthrough,
    Card: Passthrough,
    Content: Passthrough,
    Icon: () => null,
    AppHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      h(RN.View, null, h(RN.Text, null, title), subtitle ? h(RN.Text, null, subtitle) : null),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
      h(RN.Pressable, { onPress: () => onChange('2026-10-02'), accessibilityLabel: `Day ${value}` }),
    ListState: ({ loading, error, onRetry }: { loading?: boolean; error?: string | null; onRetry?: () => void }) =>
      loading
        ? h(RN.Text, null, 'Loading')
        : error
          ? h(RN.Pressable, { onPress: onRetry, accessibilityLabel: 'Retry' }, h(RN.Text, null, error))
          : null,
  };
});
jest.mock('react-native-maps', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const MapView = ReactLib.forwardRef(
    ({ children, onMapReady }: { children?: unknown; onMapReady?: () => void }, ref: unknown) => {
      ReactLib.useImperativeHandle(ref, () => ({
        animateToRegion: jest.fn(),
        fitToCoordinates: jest.fn(),
      }));
      ReactLib.useEffect(() => onMapReady?.(), [onMapReady]);
      return ReactLib.createElement(RN.View, { testID: 'map' }, children);
    },
  );
  return { __esModule: true, default: MapView, PROVIDER_DEFAULT: undefined, PROVIDER_GOOGLE: 'google' };
});
jest.mock('@components/map', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    PathLines: (props: Record<string, unknown>) => h(RN.View, { testID: 'path', ...props }),
    TrailDot: () => null,
    EndPin: () => null,
    TruckMarker: () => null,
    StopPin: ({ text, ongoing, accessibilityLabel }: { text: string; ongoing?: boolean; accessibilityLabel: string }) =>
      h(RN.View, { testID: 'halt-pin', text, ongoing, accessibilityLabel }),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { TripTrailScreen } from '../src/screens/TripTrailScreen';
import { VehicleTrailScreen } from '../src/screens/VehicleTrailScreen';

/* ---------------------------------------------------------------- helpers */

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const says = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node) === words).length > 0;
const press = (root: ReactTestInstance, label: string) => {
  const node = root.find(
    n => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label,
  );
  // Braced: a handler may answer a promise (`refetch` does), and `act` given
  // one turns async — the press must flush here, synchronously.
  act(() => {
    node.props.onPress();
  });
};
const hosts = (root: ReactTestInstance, testID: string) =>
  root.findAll(node => typeof node.type === 'string' && node.props.testID === testID);
const flush = () => act(async () => {});

const HALT_A = {
  lat: 17.71,
  lng: 83.21,
  startedAt: '2026-10-03T06:00:00.000Z',
  endedAt: '2026-10-03T07:00:00.000Z',
  ongoing: false,
  minutes: 60,
  place: 'Anakapalli',
};
const HALT_B = {
  lat: 17.81,
  lng: 83.31,
  startedAt: '2026-10-03T09:00:00.000Z',
  endedAt: null,
  ongoing: true,
  minutes: 40,
};

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (element: React.ReactElement) => {
  await act(async () => {
    mounted = TestRenderer.create(element);
  });
  await flush();
  return mounted!.root;
};

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  jest.clearAllMocks();
});

/* ================================================================ Day Trail */

describe('VehicleTrailScreen', () => {
  beforeEach(() => {
    mockParams = { vehicleId: 'v1', registration: 'AP31TE6165' };
  });

  it('survives a trail body that carries no trips', async () => {
    mockVehicleTrail.mockResolvedValue({
      date: '2026-10-03',
      positions: [
        { lat: 17.7, lng: 83.2, recordedAt: '2026-10-03T05:00:00.000Z' },
        { lat: 17.72, lng: 83.22, recordedAt: '2026-10-03T05:10:00.000Z' },
      ],
    });
    const root = await render(<VehicleTrailScreen />);
    expect(says(root, 'Trips')).toBe(true);
    expect(says(root, '0')).toBe(true);
    expect(says(root, 'TRIPS THAT DAY')).toBe(false);
    expect(hosts(root, 'path')).toHaveLength(1);
    expect(mockTracking).not.toHaveBeenCalled();
  });

  it("pins the halts of the day's trips, numbered oldest first", async () => {
    mockVehicleTrail.mockResolvedValue({
      date: '2026-10-03',
      positions: [],
      trips: [
        { id: 't1', reference: 'SMT-101', status: 'DELIVERED' },
        { id: 't2', reference: 'SMT-102', status: 'IN_TRANSIT' },
      ],
    });
    mockTracking.mockImplementation((id: string) =>
      id === 't1'
        ? Promise.resolve({ halts: [HALT_B] })
        : Promise.resolve({ halts: [HALT_A, { lat: NaN, lng: 1, startedAt: 'x' }] }),
    );
    const root = await render(<VehicleTrailScreen />);
    expect(mockTracking.mock.calls.map(c => c[0])).toEqual(['t1', 't2']);
    const pins = hosts(root, 'halt-pin');
    // The unplottable one is dropped; A (earlier) is 1, B (later, ongoing) is 2.
    expect(pins.map(p => p.props.accessibilityLabel)).toEqual([
      'Halt 2, 40 min · now',
      'Halt 1, Anakapalli',
    ]);
    expect(pins[0].props.ongoing).toBe(true);
  });

  it("keeps pinning a trip's halts when another trip's tracking read fails", async () => {
    mockVehicleTrail.mockResolvedValue({
      date: '2026-10-03',
      positions: [],
      trips: [
        { id: 't1', reference: 'SMT-101', status: 'DELIVERED' },
        { id: 't2', reference: 'SMT-102', status: 'DELIVERED' },
      ],
    });
    mockTracking.mockImplementation((id: string) =>
      id === 't1' ? Promise.reject(new Error('Network Error')) : Promise.resolve({ halts: [HALT_A] }),
    );
    const root = await render(<VehicleTrailScreen />);
    expect(hosts(root, 'halt-pin')).toHaveLength(1);
    expect(says(root, 'TRIPS THAT DAY')).toBe(true);
  });
});

/* ================================================================ Location by day */

describe('TripTrailScreen', () => {
  const TRIP = {
    id: 't1',
    reference: 'SMT-101',
    status: 'DELIVERED',
    startedAt: '2026-10-02T04:00:00.000Z',
    deliveredAt: '2026-10-03T10:00:00.000Z',
    booking: { pickupLat: 17.6, pickupLng: 83.1, dropLat: 17.9, dropLng: 83.4 },
  };
  const DAY = {
    date: '2026-10-03',
    fixes: [
      { latitude: 17.7, longitude: 83.2, at: '2026-10-03T05:00:00.000Z', speedKph: 40 },
      { latitude: 17.72, longitude: 83.22, at: '2026-10-03T05:10:00.000Z', speedKph: 42 },
    ],
    trips: ['SMT-101'],
  };

  beforeEach(() => {
    mockParams = { tripId: 't1', reference: 'SMT-101' };
    mockTripGet.mockResolvedValue(TRIP);
    mockTracking.mockResolvedValue({ halts: [HALT_A, HALT_B] });
  });

  it("pins the trip's halts on the day's map", async () => {
    mockDayTrail.mockResolvedValue(DAY);
    const root = await render(<TripTrailScreen />);
    expect(mockDayTrail).toHaveBeenCalledWith('t1', '2026-10-03');
    expect(hosts(root, 'path')[0].props.points).toHaveLength(2);
    expect(hosts(root, 'halt-pin').map(p => p.props.text)).toEqual(['1', '2']);
    expect(says(root, 'Trips: #SMT-101')).toBe(true);
  });

  it("drops the last day's path when the next day's read fails, and asks again", async () => {
    mockDayTrail.mockResolvedValueOnce(DAY);
    const root = await render(<TripTrailScreen />);
    expect(hosts(root, 'path')[0].props.points).toHaveLength(2);

    mockDayTrail.mockRejectedValueOnce(new Error('Network Error'));
    press(root, 'Day ');
    await flush();
    expect(mockDayTrail).toHaveBeenLastCalledWith('t1', '2026-10-02');
    // The failure is said, the 3 Oct path is gone, and nothing claims "no fixes".
    expect(says(root, 'Network Error')).toBe(true);
    expect(hosts(root, 'path')[0].props.points).toHaveLength(0);
    expect(root.findAll(n => n.type === Text && textOf(n).startsWith('No GPS fixes on'))).toHaveLength(0);

    mockDayTrail.mockResolvedValueOnce({ ...DAY, date: '2026-10-02', fixes: [DAY.fixes[0]] });
    press(root, 'Try again');
    await flush();
    expect(mockDayTrail).toHaveBeenLastCalledWith('t1', '2026-10-02');
    expect(says(root, 'Network Error')).toBe(false);
    expect(hosts(root, 'path')[0].props.points).toHaveLength(1);
  });
});
