/**
 * Live Tracking holding up on the phone — the UI audit's fixes:
 *
 *   - a first read that fails turns the top bar's chip OFFLINE (it sat on
 *     LOADING for good), and "Try again" goes back to the spinner while it
 *     asks, on "Trips on the road" and "GPS units" alike;
 *   - an answer missing a list (the units' `untracked`, a day's `stops`, a
 *     replay unit's `points`) is read as an empty one, not a crash;
 *   - an area is never looked up for a point without real coordinates;
 *   - the legend stays on screen when the map buttons wrap across it;
 *   - the replay's lorry search is kept clear of the keyboard.
 */
const mockTrackers = jest.fn();
const mockTrail = jest.fn();
const mockTrails = jest.fn();
const mockArea = jest.fn();
const mockLive = jest.fn();
const mockListState: Array<Record<string, any>> = [];

jest.mock('../src/screens/tracking/trackingApi', () => ({
  trackingApi: {
    trackers: (...a: unknown[]) => mockTrackers(...a),
    trail: (...a: unknown[]) => mockTrail(...a),
    trails: (...a: unknown[]) => mockTrails(...a),
    area: (...a: unknown[]) => mockArea(...a),
  },
}));
jest.mock('@services/routeHistory.service', () => ({
  routeHistoryService: {
    trip: () => new Promise(() => {}),
    unit: () => new Promise(() => {}),
    phone: () => new Promise(() => {}),
    driver: () => new Promise(() => {}),
  },
}));
jest.mock('@services/fleet.service', () => ({
  tripService: {
    live: (...a: unknown[]) => mockLive(...a),
    tracking: () => new Promise(() => {}),
    route: () => Promise.resolve(null),
  },
}));
jest.mock('@services/directions.service', () => ({
  directionsService: { road: () => Promise.resolve(null) },
}));
jest.mock('../src/screens/tracking/replayExport', () => ({
  shareReplayExcel: jest.fn(),
  shareReplayCsv: jest.fn(),
}));
jest.mock('@hooks/useFocusedInterval', () => ({ useFocusedInterval: () => undefined }));
jest.mock('@services/signals.service', () => ({
  signalsService: { driver: () => new Promise(() => {}), trip: () => new Promise(() => {}) },
}));
jest.mock('@react-native-community/datetimepicker', () => () => null);
// `s(x)` is `x` here: one mock px to a point, so layouts read as the mock.
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => (parseFloat(value) * 310) / 100,
  heightPercentageToDP: (value: string) => (parseFloat(value) * 640) / 100,
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/common/IconWell', () => ({ IconWell: () => null }));
jest.mock('@components/common/TwoToneRoute', () => ({ RouteLegend: () => null }));
jest.mock('@components/map', () => ({ LegendTruck: () => null }));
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
    ListState: (props: Record<string, any>) => {
      mockListState.push(props);
      return null;
    },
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
// A phone of the mock's own width, so the legend's room is the mock's.
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 310, height: 640, scale: 1, fontScale: 1 }),
}));
// metrics.ts reads Dimensions.get() (not useWindowDimensions) to decide phone vs
// tablet; pin it to the same 310-wide phone so `s(x)` stays the identity the
// responsive-screen mock below assumes, rather than jest's tablet-sized default.
jest.mock('react-native/Libraries/Utilities/Dimensions', () => ({
  __esModule: true,
  default: {
    get: () => ({ width: 310, height: 640, scale: 1, fontScale: 1 }),
    addEventListener: () => ({ remove: () => {} }),
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  initialWindowMetrics: null,
}));

import React from 'react';
import { KeyboardAvoidingView, ScrollView, Text, TextInput, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { useAreaName, useAreaNames } from '../src/screens/tracking/areaNames';
import { MapControls, type MapControl } from '../src/screens/tracking/MapControls';
import { LEGENDS } from '../src/screens/tracking/legend';
import { ReplayLorrySheet } from '../src/screens/tracking/ReplaySheets';
import { useReplayView } from '../src/screens/tracking/ReplayView';
import { useTripsView } from '../src/screens/tracking/TripsView';
import type { TrackerDevice } from '../src/screens/tracking/types';
import { useUnitsView } from '../src/screens/tracking/UnitsView';
import type { TrackingViewModel } from '../src/screens/tracking/viewModel';

/* ---------------------------------------------------------------- harness */

let vm: TrackingViewModel;
const mapRef = { current: { fitTo: jest.fn(), focusOn: jest.fn(), zoomBy: jest.fn() } };
const setSnap = jest.fn();
const navigation = { navigate: jest.fn(), push: jest.fn() };
const ctx = { active: true, mapRef, setSnap, navigation: navigation as never };

const Probe: React.FC<{ use: (c: typeof ctx) => TrackingViewModel }> = ({ use }) => {
  vm = use(ctx);
  return (
    <View>
      {vm.topExtras}
      {vm.sheetHeader}
      {vm.sheetBody}
      {vm.card}
    </View>
  );
};

const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
};

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (element: React.ReactElement) => {
  await act(async () => {
    mounted = TestRenderer.create(element);
  });
  await flush();
  return mounted!.root;
};
const lastListState = () => mockListState[mockListState.length - 1];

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
const says = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node).includes(words)).length > 0;

const now = new Date().toISOString();
const BOX = (registration: string, over: Partial<TrackerDevice> = {}): TrackerDevice => ({
  kind: 'tracker',
  unitId: `tracker:${registration}`,
  provider: 'WHEELSEYE',
  registration,
  deviceNumber: '1',
  location: { lat: 17.7, lng: 83.2 },
  speedKmph: 40,
  motion: 'moving',
  stale: false,
  ageSec: 30,
  heading: 90,
  ignition: true,
  accurate: true,
  reportedAt: now,
  lastSeenAt: now,
  firstSeenAt: now,
  todayKm: 12,
  vehicleId: 'v1',
  matched: true,
  trip: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockListState.length = 0;
  mockArea.mockResolvedValue('Gajuwaka, Visakhapatnam');
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

/* ================================================================ first read fails */

describe('a first read that fails', () => {
  it('Trips on the road: OFFLINE, not LOADING, and Try again shows the spinner', async () => {
    mockLive.mockRejectedValue(new Error('Network Error'));
    await render(<Probe use={useTripsView} />);

    expect(vm.live).toBe('offline');
    expect(lastListState()).toMatchObject({ loading: false, error: 'Network Error' });

    // Asking again: the spinner while it asks, then the board once it answers.
    let answer: (rows: unknown[]) => void = () => undefined;
    mockLive.mockImplementation(() => new Promise(resolve => (answer = resolve)));
    await act(async () => lastListState().onRetry());
    expect(lastListState().loading).toBe(true);

    await act(async () => answer([]));
    await flush();
    expect(vm.live).toBe('live');
    expect(lastListState()).toMatchObject({ loading: false, error: null, empty: true });
  });

  it('GPS units: OFFLINE, not LOADING, and Try again shows the spinner', async () => {
    mockTrackers.mockRejectedValue(new Error('Network Error'));
    await render(<Probe use={useUnitsView} />);

    expect(vm.live).toBe('offline');
    expect(lastListState()).toMatchObject({ loading: false, error: 'Network Error' });

    mockTrackers.mockImplementation(() => new Promise(() => {}));
    await act(async () => lastListState().onRetry());
    expect(lastListState()).toMatchObject({ loading: true, error: null });
  });

  it('a read that gets through reads LIVE', async () => {
    mockTrackers.mockResolvedValue({
      configured: true,
      history: true,
      summary: { total: 1, moving: 1, idling: 0, parked: 0, notReporting: 0 },
      devices: [BOX('AP31TE6165')],
      unmatched: [],
      untracked: [],
    });
    await render(<Probe use={useUnitsView} />);
    expect(vm.live).toBe('live');
  });
});

/* ================================================================ missing lists */

describe('an answer missing a list', () => {
  it('GPS units: no `untracked`, and a day with no `stops`, render as empty', async () => {
    mockTrackers.mockResolvedValue({
      configured: true,
      history: true,
      summary: { total: 1, moving: 1, idling: 0, parked: 0, notReporting: 0 },
      devices: [BOX('AP31TE6165')],
      unmatched: [],
      // `untracked` left out by an older server.
    });
    mockTrail.mockResolvedValue({
      registration: 'AP31TE6165',
      points: [
        { lat: 17.6, lng: 83.1, at: now, speedKmph: 30, motion: 'moving' },
        { lat: 17.7, lng: 83.2, at: now, speedKmph: 30, motion: 'moving' },
      ],
      // `stops` left out.
      distanceKm: 4,
      movingMinutes: 12,
      maxSpeedKmph: null,
    });
    const root = await render(<Probe use={useUnitsView} />);
    expect(says(root, 'NO WHEELSEYE UNIT')).toBe(false);

    await act(async () => vm.onSelectMarker('tracker:AP31TE6165'));
    await flush();
    // History closed: the day's trail block and its stop count.
    const toggle = root.findAll(
      n => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'Hide history',
    )[0];
    await act(async () => toggle.props.onPress());
    await flush();
    expect(says(root, 'No stops recorded for this day.')).toBe(true);
    expect(says(root, '0 stops')).toBe(true);
  });

  it('Replay: a unit sent without its readings is listed but never drawn', async () => {
    const t0 = Date.now() - 60 * 60_000;
    mockTrackers.mockResolvedValue({ devices: undefined });
    mockTrails.mockResolvedValue({
      from: new Date(t0).toISOString(),
      to: new Date().toISOString(),
      minutes: 60,
      vehicles: [
        {
          kind: 'tracker',
          unitId: 'tracker:AP31TE6165',
          registration: 'AP31TE6165',
          points: [
            { lat: 17.6, lng: 83.1, at: new Date(t0).toISOString(), speedKmph: 30, motion: 'moving' },
            { lat: 17.7, lng: 83.2, at: new Date().toISOString(), speedKmph: 30, motion: 'moving' },
          ],
          distanceKm: 4,
          movingMinutes: 12,
          maxSpeedKmph: 40,
          stops: [],
        },
        {
          kind: 'tracker',
          unitId: 'tracker:TS09UB8801',
          registration: 'TS09UB8801',
          // `points` left out.
          distanceKm: 0,
          movingMinutes: 0,
          maxSpeedKmph: 0,
          stops: [],
        },
      ],
    });
    await render(<Probe use={c => useReplayView(c)} />);

    expect(vm.markers.map(m => m.id)).toEqual(['tracker:AP31TE6165']);
    expect(vm.paths?.map(p => p.id.split(':').slice(0, 2).join(':'))).toEqual([
      'tracker:AP31TE6165',
    ]);
  });
});

/* ================================================================ area names */

describe('area names', () => {
  const Names: React.FC<{ point: { lat: number; lng: number } | null }> = ({ point }) => {
    const one = useAreaName(point);
    const many = useAreaNames(point ? [point] : []);
    return <Text>{`${String(one)}|${Object.keys(many).length}`}</Text>;
  };

  it('looks nothing up for a point without real coordinates', async () => {
    const root = await render(<Names point={{ lat: null as unknown as number, lng: 83.2 }} />);
    expect(textOf(root.findByType(Text))).toBe('null|0');
    expect(mockArea).not.toHaveBeenCalled();
  });
});

/* ================================================================ legend */

describe('the map legend', () => {
  const controls: MapControl[] = ['fit', 'me', 'zoom-in', 'zoom-out', 'legend', 'traffic'].map(
    key => ({ key, icon: 'plus', label: key, onPress: jest.fn() }),
  );
  const legendOf = (root: ReactTestInstance) =>
    root.find(n => n.type === View && n.props.accessibilityLabel === 'Map legend');
  const placeOf = (root: ReactTestInstance) =>
    Object.assign({}, ...([] as object[]).concat(...legendOf(root).props.style));

  it('opens beside the button column when there is room', async () => {
    // Room for every button in one column.
    const root = await render(
      <MapControls top={100} available={400} controls={controls} legendOpen legend={LEGENDS.units} />,
    );
    expect(placeOf(root)).toMatchObject({ top: 100, right: 12 + 40 + 8 });
  });

  it('drops under the buttons when they wrap most of the way across', async () => {
    // Room for one row: six columns, 280 wide — "left of them" is off screen.
    const root = await render(
      <MapControls top={100} available={40} controls={controls} legendOpen legend={LEGENDS.units} />,
    );
    const place = placeOf(root);
    expect(place).toMatchObject({ top: 100 + 40 + 8, right: 12 });
    expect(place.right + 176).toBeLessThanOrEqual(310);
  });

  it('scrolls a long key rather than cutting it off', async () => {
    const root = await render(
      <MapControls top={100} available={40} controls={controls} legendOpen legend={LEGENDS.units} />,
    );
    expect(legendOf(root).findAllByType(ScrollView)).toHaveLength(1);
  });
});

/* ================================================================ lorry search */

describe('the replay lorry search', () => {
  it('sits inside a keyboard-avoiding frame', async () => {
    const root = await render(
      <ReplayLorrySheet units={[]} selected={null} onClose={jest.fn()} onPick={jest.fn()} />,
    );
    const avoid = root.findByType(KeyboardAvoidingView);
    expect(avoid.props.behavior).toBe('padding');
    expect(avoid.findAllByType(TextInput)).toHaveLength(1);
  });
});
