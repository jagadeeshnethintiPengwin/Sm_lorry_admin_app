/**
 * The trip replay's states around a failed load: "Try again" keeps the
 * loading notice up while the second read is out (it used to empty the
 * screen — the retry is a refresh, which never set `loading`), the top bar
 * does not say "Loading…" over the failure, and the trip's halts are pinned
 * (H) once the replay is in.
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

const mockReplay = jest.fn();
jest.mock('@services/fleet.service', () => ({
  tripService: { replay: (...a: unknown[]) => mockReplay(...a) },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    Screen: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Icon: () => null,
    BlinkDot: () => null,
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
  };
});
jest.mock('react-native-maps', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const MapView = ReactLib.forwardRef(
    ({ children, onMapReady }: { children?: unknown; onMapReady?: () => void }, ref: unknown) => {
      ReactLib.useImperativeHandle(ref, () => ({
        animateToRegion: jest.fn(),
        animateCamera: jest.fn(),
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
    PathLines: () => null,
    EndPin: () => null,
    TruckMarker: () => null,
    StopPin: ({ text, accessibilityLabel }: { text: string; accessibilityLabel: string }) =>
      h(RN.View, { testID: 'stop-pin', text, accessibilityLabel }),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { TripReplayScreen } from '../src/screens/TripReplayScreen';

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
const flush = () => act(async () => {});
const LOADING = 'Loading the trip’s recorded track…';

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async () => {
  await act(async () => {
    mounted = TestRenderer.create(<TripReplayScreen />);
  });
  await flush();
  return mounted!.root;
};

beforeEach(() => {
  mockParams = { tripId: 't1' };
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  jest.clearAllMocks();
});

const at = (minute: number) => `2026-10-03T05:${String(minute).padStart(2, '0')}:00.000Z`;
const REPLAY = {
  trip: {
    id: 't1',
    reference: 'SMT-101',
    status: 'DELIVERED',
    vehicle: 'AP31TE6165',
    startedAt: at(0),
    deliveredAt: at(30),
  },
  window: { from: at(0), to: at(30) },
  points: [
    { lat: 17.7, lng: 83.2, t: at(0), src: 'gps' },
    { lat: 17.71, lng: 83.21, t: at(10), src: 'gps' },
    { lat: 17.72, lng: 83.22, t: at(30), src: 'gps' },
  ],
  halts: [{ lat: 17.71, lng: 83.21, startedAt: at(10), endedAt: at(25), minutes: 15 }],
  stops: [],
};

it('keeps the loading notice up while "Try again" is out, then shows the replay', async () => {
  mockReplay.mockRejectedValueOnce(new Error('Network Error'));
  const root = await render();
  expect(says(root, 'Could not load the replay')).toBe(true);
  expect(says(root, 'Network Error')).toBe(true);
  // The bar does not claim to be loading under the failure.
  expect(says(root, 'Loading…')).toBe(false);

  let answer: (value: unknown) => void = () => undefined;
  mockReplay.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
  press(root, 'Try again');
  expect(says(root, LOADING)).toBe(true);
  expect(says(root, 'Could not load the replay')).toBe(false);

  await act(async () => answer(REPLAY));
  expect(says(root, LOADING)).toBe(false);
  expect(says(root, '#SMT-101 · AP31TE6165')).toBe(true);
  // The halt is pinned on the replay map as an H.
  const pins = root.findAll(n => typeof n.type === 'string' && n.props.testID === 'stop-pin');
  expect(pins.map(p => p.props.text)).toEqual(['H']);
});

it('says a trip that has not started has nothing to replay', async () => {
  mockReplay.mockResolvedValueOnce({ ...REPLAY, trip: { ...REPLAY.trip, startedAt: null }, points: [] });
  const root = await render();
  expect(says(root, 'No positions recorded for this trip')).toBe(true);
  expect(says(root, 'The trip has not started, so there is no journey to replay yet.')).toBe(true);
});
