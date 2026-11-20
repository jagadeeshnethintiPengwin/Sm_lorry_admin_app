/**
 * Track Live, around bad or missing reads: a failed 30-second re-read of the
 * trip no longer drops "Could not load trip" over the trip already drawn
 * (the failure still shows, with its retry, while there is no trip yet); a
 * board position that is not a number places no lorry rather than one at
 * "NaN, NaN"; a halt row with no plottable spot is not pinned; and the top
 * bar says "Loading…" rather than "#— · —" before the trip is in.
 */
let mockParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
    useRoute: () => ({ params: mockParams }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    useIsFocused: () => true,
  };
});

const mockGet = jest.fn();
const mockTracking = jest.fn();
const mockLive = jest.fn();
jest.mock('@services/fleet.service', () => ({
  tripService: {
    get: (...a: unknown[]) => mockGet(...a),
    tracking: (...a: unknown[]) => mockTracking(...a),
    live: (...a: unknown[]) => mockLive(...a),
  },
}));
jest.mock('@services/tripOps.service', () => ({ tripOpsService: { setDeviation: jest.fn() } }));
jest.mock('@services/directions.service', () => ({ directionsService: { road: jest.fn(() => new Promise(() => undefined)) } }));
jest.mock('../src/screens/tracking/trackingApi', () => ({
  trackingApi: { area: jest.fn(() => new Promise(() => undefined)) },
}));
jest.mock('@hooks/useTripRoute', () => ({ useRouteSplit: () => ({ split: null }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/TwoToneRoute', () => ({ RouteLegend: () => null }));
jest.mock('@components/trips/TripWatch', () => ({ RouteWatchCard: () => null }));
jest.mock('@components/fleet/LiveSignalLine', () => ({ LiveSignalLine: () => null }));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Passthrough = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  return {
    Screen: Passthrough,
    Card: Passthrough,
    Icon: () => null,
    IconWell: () => null,
    HaltUpdates: () => null,
    FleetMap: (props: Record<string, unknown>) => h(RN.View, { testID: 'fleet-map', ...props }),
    ListState: ({ loading, error, onRetry }: { loading?: boolean; error?: string | null; onRetry?: () => void }) =>
      loading
        ? h(RN.Text, null, 'Loading trip')
        : error
          ? h(RN.Pressable, { onPress: onRetry, accessibilityLabel: 'Retry' }, h(RN.Text, null, 'Could not load trip'))
          : null,
  };
});
jest.mock('../src/screens/tracking/BottomSheet', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    SHEET_HANDLE: 20,
    BottomSheet: ({ header, children }: { header?: unknown; children?: unknown }) =>
      ReactLib.createElement(RN.View, null, header, children),
  };
});
jest.mock('../src/screens/tracking/MapControls', () => ({ MapControls: () => null, TRIP_LEGEND: [] }));
jest.mock('../src/screens/tracking/TopBar', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    TopBar: ({ subtitle }: { subtitle: string }) =>
      ReactLib.createElement(RN.Text, { testID: 'top-subtitle' }, subtitle),
  };
});
jest.mock('../src/screens/tracking/ui', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    CardAction: ({ label, onPress }: { label: string; onPress: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }),
    ProgressTrack: () => null,
    QuietNotice: () => null,
    SeparationBanner: () => null,
    StatusPill: ({ label }: { label: string }) => h(RN.Text, null, label),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { LiveTripTrackScreen } from '../src/screens/LiveTripTrackScreen';

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const says = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node) === words).length > 0;
const subtitle = (root: ReactTestInstance) =>
  textOf(root.find(n => n.type === Text && n.props.testID === 'top-subtitle'));
const map = (root: ReactTestInstance) =>
  root.find(n => typeof n.type === 'string' && n.props.testID === 'fleet-map');
const flush = () => act(async () => {});

const TRIP = {
  id: 't1',
  reference: 'SMT-101',
  status: 'IN_TRANSIT',
  startedAt: '2026-10-10T04:00:00.000Z',
  vehicle: { id: 'v1', registration: 'AP31TE6165' },
  driver: { id: 'd1', user: { name: 'Ravi Kumar', mobile: '9000000000' } },
  booking: { pickupPlace: 'Vizag', dropPlace: 'Hyderabad' },
};

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async () => {
  await act(async () => {
    mounted = TestRenderer.create(<LiveTripTrackScreen />);
  });
  await flush();
  return mounted!.root;
};

beforeEach(() => {
  jest.useFakeTimers();
  mockParams = { tripId: 't1' };
  mockTracking.mockResolvedValue({ reference: 'SMT-101', status: 'IN_TRANSIT', halts: [] });
  mockLive.mockResolvedValue([]);
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  jest.clearAllMocks();
  jest.useRealTimers();
});

it('says "Loading…" in the bar, not "#— · —", before the trip is in', async () => {
  mockGet.mockReturnValue(new Promise(() => undefined));
  mockTracking.mockReturnValue(new Promise(() => undefined));
  mockLive.mockReturnValue(new Promise(() => undefined));
  const root = await render();
  expect(subtitle(root)).toBe('Loading…');
  expect(says(root, 'Loading trip')).toBe(true);
});

it("keeps the trip on screen when a 30-second re-read of it fails", async () => {
  mockGet.mockResolvedValueOnce(TRIP);
  const root = await render();
  expect(subtitle(root)).toBe('#SMT-101 · AP31TE6165');
  expect(says(root, 'Ravi Kumar')).toBe(true);

  mockGet.mockRejectedValue(new Error('Network Error'));
  await act(async () => {
    jest.advanceTimersByTime(30_000);
  });
  await flush();
  expect(mockGet).toHaveBeenCalledTimes(2);
  expect(says(root, 'Could not load trip')).toBe(false);
  expect(says(root, 'Ravi Kumar')).toBe(true);
});

it('shows the failure, with its retry, while there is no trip yet', async () => {
  mockGet.mockRejectedValueOnce(new Error('Network Error'));
  const root = await render();
  expect(says(root, 'Could not load trip')).toBe(true);
});

it('places no lorry from a board position that is not a number, and pins only plottable halts', async () => {
  mockGet.mockResolvedValueOnce(TRIP);
  mockLive.mockResolvedValue([
    { tripId: 't1', registration: 'AP31TE6165', location: { lat: NaN, lng: NaN } },
  ]);
  mockTracking.mockResolvedValue({
    reference: 'SMT-101',
    status: 'IN_TRANSIT',
    halts: [
      { lat: 17.7, lng: 83.2, startedAt: '2026-10-10T05:00:00.000Z', endedAt: null, ongoing: true, minutes: 45 },
      { lat: null, lng: null, startedAt: '2026-10-10T06:00:00.000Z', endedAt: null, ongoing: false, minutes: 31 },
    ],
  });
  const root = await render();
  expect(map(root).props.vehicles).toEqual([]);
  expect(says(root, 'The lorry has not reported a position yet')).toBe(true);
  const haltPins = (map(root).props.pins as Array<{ id: string }>).filter(p => p.id.startsWith('halt:'));
  expect(haltPins.map(p => p.id)).toEqual(['halt:2026-10-10T05:00:00.000Z']);
});
