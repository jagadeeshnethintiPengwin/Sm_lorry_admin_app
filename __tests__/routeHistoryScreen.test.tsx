/**
 * The Route History screen: the totals and the newest-first timeline, the
 * Stops tab (longest / newest first), a stop picked from a row or a pin
 * flying the map there with its card — Prev / Next, and a re-tap flying back
 * rather than closing — the calm "coming soon" for an older server's 404,
 * the error with its retry, the empty day, the once-a-minute re-read while
 * live (keeping the picked stop), and "Play route". The line: one clean
 * "Completed" path (no holes, dashes or arrows) and, for a running trip, its
 * planned road on to the drop "To complete". The GPS points: an optional
 * diagnostic, off by default — a dot per fix when switched on, never a gap
 * line or a legend key — a tapped dot's card (one card at a time with the
 * stops) — and a driver's day.
 */
const mockTrip = jest.fn();
const mockUnit = jest.fn();
const mockDriverHistory = jest.fn();
const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockGoBack = jest.fn();
const mockAnimate = jest.fn();
const mockFit = jest.fn();
const mockScrollTo = jest.fn();
let mockParams: Record<string, unknown> = {};
const mockPoll: { task: (() => void) | null; ms: number | null } = { task: null, ms: null };

jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, push: mockPush, goBack: mockGoBack }),
    useRoute: () => ({ params: mockParams }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('@hooks/useFocusedInterval', () => ({
  useFocusedInterval: (task: () => void, ms: number) => {
    mockPoll.task = task;
    mockPoll.ms = ms;
  },
}));
jest.mock('@services/routeHistory.service', () => ({
  routeHistoryService: {
    trip: (...a: unknown[]) => mockTrip(...a),
    unit: (...a: unknown[]) => mockUnit(...a),
    driver: (...a: unknown[]) => mockDriverHistory(...a),
  },
}));
/*
 * The screen also reads a trip's planned road and halts (for the faded road
 * and the drivers' notes), and the stop card names a place it was sent
 * without — the services behind them load native storage, so they are stood
 * in for here.
 */
const mockTracking = jest.fn();
const mockRoute = jest.fn();
const mockArea = jest.fn();
jest.mock('@services/fleet.service', () => ({
  tripService: {
    tracking: (...a: unknown[]) => mockTracking(...a),
    route: (...a: unknown[]) => mockRoute(...a),
  },
}));
jest.mock('@services/directions.service', () => ({ directionsService: { road: jest.fn() } }));
jest.mock('../src/screens/tracking/trackingApi', () => ({
  trackingApi: { area: (...a: unknown[]) => mockArea(...a) },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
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
    Screen: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    AppHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      h(RN.View, null, h(RN.Text, null, title), subtitle ? h(RN.Text, null, subtitle) : null),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    Content: ReactLib.forwardRef(({ children }: { children?: unknown }, ref: unknown) => {
      ReactLib.useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
      return h(RN.View, null, children);
    }),
    DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
      h(RN.Pressable, { onPress: () => onChange('2099-01-01'), accessibilityLabel: `Day ${value}` }),
  };
});
// The map itself is native; what the screen puts on it is what is tested.
jest.mock('react-native-maps', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const MapView = ReactLib.forwardRef(
    (
      { children, onMapReady, onPress }: { children?: unknown; onMapReady?: () => void; onPress?: unknown },
      ref: unknown,
    ) => {
      ReactLib.useImperativeHandle(ref, () => ({
        animateToRegion: mockAnimate,
        fitToCoordinates: mockFit,
      }));
      ReactLib.useEffect(() => onMapReady?.(), [onMapReady]);
      return ReactLib.createElement(RN.View, { testID: 'map', onMapPress: onPress }, children);
    },
  );
  const Polyline = (props: Record<string, unknown>) =>
    ReactLib.createElement(RN.View, { testID: 'planned-road', ...props });
  const Circle = (props: Record<string, unknown>) =>
    ReactLib.createElement(RN.View, { testID: 'circle', ...props });
  const Marker = ({ children, ...props }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, { testID: 'marker', ...props }, children);
  return {
    __esModule: true,
    default: MapView,
    Polyline,
    Circle,
    Marker,
    PROVIDER_DEFAULT: undefined,
    PROVIDER_GOOGLE: 'google',
  };
});
jest.mock('@components/map', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    MapTypeToggle: () => null,
    PathLines: (props: Record<string, unknown>) => h(RN.View, { testID: 'path', ...props }),
    LineSticker: (props: Record<string, unknown>) => h(RN.View, { testID: 'to-complete', ...props }),
    TruckMarker: (props: Record<string, unknown>) => h(RN.View, { testID: 'truck', ...props }),
    StopPin: ({ text, onPress, ongoing, label }: { text: string; onPress?: () => void; ongoing?: boolean; label?: string | null }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: `Pin ${text}`, testID: `pin-${text}`, ongoing, label }),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { RouteHistoryScreen } from '../src/screens/RouteHistoryScreen';
import { setShowGpsPoints } from '../src/hooks/useShowGpsPoints';

/* ---------------------------------------------------------------- data */

const ist = (time: string, day = '2026-10-04') =>
  new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();

const stop = (n: number, start: string, end: string, minutes: number, extra = {}) => ({
  kind: 'stop',
  number: n,
  startedAt: ist(start),
  endedAt: ist(end),
  minutes,
  lat: 17.7 + n / 100,
  lng: 83.2 + n / 100,
  place: `Place ${n}`,
  ongoing: false,
  ...extra,
});
const drive = (start: string, end: string, minutes: number, km: number, extra = {}) => ({
  kind: 'drive',
  startedAt: ist(start),
  endedAt: ist(end),
  minutes,
  km,
  ongoing: false,
  ...extra,
});

const STOPS = [
  stop(1, '08:30', '11:02', 152),
  stop(2, '12:00', '12:20', 20),
  stop(3, '13:00', '13:05', 5),
];
const HISTORY = {
  tripId: 't1',
  reference: 'SMT-101',
  registration: 'AP31TE6165',
  live: false,
  from: ist('08:00'),
  to: ist('14:00'),
  summary: { km: 41.55, runningMinutes: 105, stops: 3, stoppedMinutes: 861 },
  segments: [
    drive('13:05', '14:00', 55, 9.2),
    STOPS[2],
    drive('12:20', '13:00', 40, 12.4),
    STOPS[1],
    drive('11:02', '12:00', 58, 15),
    STOPS[0],
    drive('08:00', '08:30', 30, 4.95),
  ],
  stops: STOPS,
  path: [
    { lat: 17.7, lng: 83.2 },
    { lat: 17.71, lng: 83.21, est: true },
    { lat: 17.72, lng: 83.22 },
  ],
  breaks: [2],
};

/* ---------------------------------------------------------------- helpers */

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const says = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node) === words).length > 0;
const saysPart = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node).includes(words)).length > 0;
const press = (root: ReactTestInstance, label: string | RegExp) => {
  const nodes = root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      typeof node.props.accessibilityLabel === 'string' &&
      (typeof label === 'string'
        ? node.props.accessibilityLabel === label
        : label.test(node.props.accessibilityLabel)),
  );
  if (!nodes.length) {
    throw new Error(`Nothing to press: ${label}`);
  }
  act(() => nodes[0].props.onPress());
};
/** Press a timeline / stops row (not its pin on the map) by how its label starts. */
const pressRow = (root: ReactTestInstance, start: string) =>
  press(root, new RegExp(`^${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, .*Show on the map$`));
/** The timeline / stops rows, top to bottom, by the start of their label. */
const stopRows = (root: ReactTestInstance) =>
  root
    .findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        typeof node.props.accessibilityLabel === 'string' &&
        node.props.accessibilityLabel.endsWith('Show on the map'),
    )
    .map(node => (node.props.accessibilityLabel as string).split(',')[0])
    .filter((label, index, all) => all.indexOf(label) === index);
/** Host views only — a composite and its host both carry a `testID`. */
const hosts = (root: ReactTestInstance, testID: string) =>
  root.findAll(node => typeof node.type === 'string' && node.props.testID === testID);
const card = (root: ReactTestInstance) => hosts(root, 'stop-detail-card');

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async () => {
  await act(async () => {
    mounted = TestRenderer.create(<RouteHistoryScreen />);
  });
  return mounted!.root;
};

afterEach(() => {
  // Unmounting clears the map's pending fit.
  act(() => mounted?.unmount());
  mounted = null;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPoll.task = null;
  mockParams = { tripId: 't1', reference: 'SMT-101' };
  mockTrip.mockResolvedValue(HISTORY);
  mockTracking.mockResolvedValue({ halts: [] });
  mockRoute.mockResolvedValue(null);
  mockArea.mockResolvedValue('Looked-up place');
});

/* ---------------------------------------------------------------- tests */

describe('Route history — a trip', () => {
  it('shows the totals and every stretch newest first', async () => {
    const root = await render();
    expect(mockTrip).toHaveBeenCalledWith('t1');
    expect(says(root, '41.55 km')).toBe(true);
    expect(says(root, 'Running (1 hr 45 min)')).toBe(true);
    expect(says(root, '3 stops')).toBe(true);
    expect(says(root, 'Stopped (14 hrs 21 min)')).toBe(true);
    expect(says(root, 'Covered 9.20 KMS')).toBe(true);
    expect(says(root, 'Ran for')).toBe(true);
    expect(says(root, 'Place 3')).toBe(true);
    expect(stopRows(root)).toEqual(['Stop 3', 'Stop 2', 'Stop 1']);
    // The line goes to the map whole — the guessed point is just part of it.
    const path = root.find(node => node.props.testID === 'path' && Array.isArray(node.props.points));
    expect(path.props.points).toHaveLength(3);
    expect(path.props.points[1]).toEqual({ latitude: 17.71, longitude: 83.21, est: true });
    // The legend keys the line by its colour, nothing about guesses or holes.
    expect(says(root, 'Completed')).toBe(true);
    expect(says(root, 'No GPS · road estimated')).toBe(false);
    expect(says(root, 'No GPS signal')).toBe(false);
    // Not live: no truck.
    expect(hosts(root, 'truck')).toHaveLength(0);
  });

  it('switches to the stops — newest or longest first — from the tab or the stops card', async () => {
    const root = await render();
    press(root, /^3 stops, stopped 14 hrs 21 min/);
    expect(saysPart(root, 'Longest: ')).toBe(true);
    expect(saysPart(root, ' · 2 hrs 32 min')).toBe(true);
    expect(stopRows(root)).toEqual(['Stop 3', 'Stop 2', 'Stop 1']);
    press(root, 'Longest first');
    expect(stopRows(root)).toEqual(['Stop 1', 'Stop 2', 'Stop 3']);
    expect(says(root, 'Newest first')).toBe(true);
    press(root, 'Timeline');
    expect(says(root, 'Ran for')).toBe(true);
  });

  it('flies to a picked stop and opens its card, with Prev / Next, and flies back on a re-tap', async () => {
    const root = await render();
    expect(card(root)).toHaveLength(0);
    pressRow(root, 'Stop 2');
    expect(card(root)).toHaveLength(1);
    expect(says(root, 'Stop 2 of 3')).toBe(true);
    expect(mockAnimate).toHaveBeenCalledTimes(1);
    expect(mockAnimate.mock.calls[0][0]).toMatchObject({ longitude: 83.22 });
    // Its pin spells out where.
    expect(root.find(node => node.props.testID === 'pin-2' && node.props.label !== undefined).props.label).toBe('Place 2');

    // A re-tap of the same stop keeps the card and flies back to it.
    pressRow(root, 'Stop 2');
    expect(card(root)).toHaveLength(1);
    expect(mockAnimate).toHaveBeenCalledTimes(2);

    press(root, 'Next stop');
    expect(says(root, 'Stop 3 of 3')).toBe(true);
    expect(mockAnimate).toHaveBeenCalledTimes(3);
    const next = root.findAll(node => node.props.accessibilityLabel === 'Next stop' && node.props.disabled === true);
    expect(next.length).toBeGreaterThan(0);

    press(root, 'Previous stop');
    press(root, 'Previous stop');
    expect(says(root, 'Stop 1 of 3')).toBe(true);
    expect(says(root, 'Stood for ')).toBe(true);

    press(root, 'Close stop details');
    expect(card(root)).toHaveLength(0);
  });

  it('picks a stop from its pin, and scrolls the list to its row', async () => {
    const root = await render();
    // Lay the list out: the timeline 300pt down the panel, Stop 1's row 500pt into it.
    const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 300, height: 60 } } });
    act(() => root.find(node => node.props.testID === 'route-timeline' && typeof node.type !== 'string').props.onLayout(layout(300)));
    let row: ReactTestInstance | null = root.findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        /^Stop 1, .*Show on the map$/.test(node.props.accessibilityLabel ?? ''),
    )[0];
    while (row && typeof row.props.onLayout !== 'function') {
      row = row.parent;
    }
    act(() => row!.props.onLayout(layout(500)));

    press(root, 'Pin 1');
    expect(says(root, 'Stop 1 of 3')).toBe(true);
    expect(mockAnimate).toHaveBeenCalledTimes(1);
    expect(mockScrollTo).toHaveBeenCalledTimes(1);
    expect(mockScrollTo.mock.calls[0][0].y).toBeGreaterThan(700);

    // Picked from its row, the list stays put.
    pressRow(root, 'Stop 2');
    expect(mockScrollTo).toHaveBeenCalledTimes(1);
  });

  it('says an ongoing stop is still there', async () => {
    mockTrip.mockResolvedValue({
      ...HISTORY,
      live: true,
      segments: [stop(3, '13:00', '14:00', 60, { ongoing: true }), ...HISTORY.segments.slice(2)],
      stops: [STOPS[0], STOPS[1], stop(3, '13:00', '14:00', 60, { ongoing: true })],
    });
    const root = await render();
    expect(says(root, 'Stopped since · Stop 3')).toBe(true);
    pressRow(root, 'Stopped since · Stop 3');
    expect(says(root, 'Stopped here now')).toBe(true);
    expect(says(root, 'Standing for ')).toBe(true);
    expect(says(root, 'Still here')).toBe(true);
    // Live: the truck stands at the latest point.
    expect(hosts(root, 'truck')).toHaveLength(1);
  });

  it('re-reads once a minute while live, keeping the picked stop', async () => {
    mockTrip.mockResolvedValue({ ...HISTORY, live: true });
    const root = await render();
    expect(mockPoll.ms).toBe(60_000);
    pressRow(root, 'Stop 2');
    expect(mockTrip).toHaveBeenCalledTimes(1);

    mockTrip.mockResolvedValue({
      ...HISTORY,
      live: true,
      summary: { ...HISTORY.summary, km: 45.1 },
    });
    await act(async () => {
      mockPoll.task?.();
    });
    expect(mockTrip).toHaveBeenCalledTimes(2);
    expect(says(root, '45.10 km')).toBe(true);
    expect(says(root, 'Stop 2 of 3')).toBe(true);
    // The camera is left where it was.
    expect(mockAnimate).toHaveBeenCalledTimes(1);
  });

  it('does not re-read a finished trip', async () => {
    await render();
    await act(async () => {
      mockPoll.task?.();
    });
    expect(mockTrip).toHaveBeenCalledTimes(1);
  });

  it('plays the trip’s replay', async () => {
    const root = await render();
    press(root, 'Play route');
    expect(mockNavigate).toHaveBeenCalledWith('TripReplay', { tripId: 't1', reference: 'SMT-101' });
  });

  it('reads an older server’s 404 as “coming soon”, not an error', async () => {
    mockTrip.mockRejectedValue(
      Object.assign(new Error('Cannot GET /admin/v1/trips/t1/route-history'), { status: 404 }),
    );
    const root = await render();
    expect(says(root, 'Route history is coming soon')).toBe(true);
    expect(says(root, 'Could not load the route history')).toBe(false);
    press(root, 'Play route');
    expect(mockNavigate).toHaveBeenCalledWith('TripReplay', expect.objectContaining({ tripId: 't1' }));
  });

  it('says what failed and tries again', async () => {
    mockTrip.mockRejectedValueOnce(Object.assign(new Error('Server error'), { status: 500 }));
    const root = await render();
    expect(says(root, 'Could not load the route history')).toBe(true);
    expect(says(root, 'Server error')).toBe(true);
    await act(async () => {
      root
        .find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'Try again')
        .props.onPress();
    });
    expect(mockTrip).toHaveBeenCalledTimes(2);
    expect(says(root, '41.55 km')).toBe(true);
  });

  it('says when a trip has no movement yet', async () => {
    mockTrip.mockResolvedValue({ ...HISTORY, segments: [], stops: [], path: [], breaks: [] });
    const root = await render();
    expect(saysPart(root, 'No movement recorded for this trip yet')).toBe(true);
    expect(hosts(root, 'map')).toHaveLength(0);
  });
});

describe('Route history — what the driver said, and the road planned', () => {
  it("carries the driver's reason onto the stop that overlaps a halt they logged", async () => {
    mockTracking.mockResolvedValue({
      halts: [
        {
          lat: 17.71,
          lng: 83.21,
          startedAt: ist('09:00'),
          endedAt: ist('10:00'),
          ongoing: false,
          minutes: 60,
          source: 'manual',
          reason: 'Lunch',
        },
      ],
    });
    const root = await render();
    expect(mockTracking).toHaveBeenCalledWith('t1');
    // In the timeline, under stop 1's place…
    expect(says(root, 'Driver: Lunch')).toBe(true);
    // …and on its card.
    pressRow(root, 'Stop 1');
    expect(card(root)).toHaveLength(1);
    expect(root.findAll(n => n.type === Text && textOf(n) === 'Driver: Lunch').length).toBeGreaterThan(1);
  });

  /*
   * Google's own example polyline — three points — with the lorry halfway
   * along its first segment. A trip of its own: the planned road is cached
   * for the session, and earlier trips had none.
   */
  const ROAD = { version: 'v1', polyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', lengthKm: 500 };
  const PROGRESS = { version: 'v1', index: 0, lat: 39.6, lng: -120.575, alongKm: 125, lengthKm: 500 };

  it("draws a running trip's road from the lorry to the drop as to complete, and keys it", async () => {
    mockParams = { tripId: 't-road', reference: 'SMT-202' };
    mockRoute.mockResolvedValue(ROAD);
    mockTracking.mockResolvedValue({ halts: [], routeProgress: PROGRESS });
    mockTrip.mockResolvedValue({ ...HISTORY, live: true });
    const root = await render();
    expect(mockRoute).toHaveBeenCalledWith('t-road');
    await act(async () => {
      await Promise.resolve();
    });
    const ahead = hosts(root, 'to-complete');
    expect(ahead).toHaveLength(1);
    expect(ahead[0].props.tone).toBe('toComplete');
    // From the lorry's point on the road, then the road's last two points.
    expect(ahead[0].props.coordinates).toHaveLength(3);
    expect(ahead[0].props.coordinates[0]).toEqual({ latitude: 39.6, longitude: -120.575 });
    expect(says(root, 'Completed')).toBe(true);
    expect(says(root, 'To complete')).toBe(true);
    expect(says(root, 'Planned road')).toBe(false);
    // No faded whole-road reference any more.
    expect(hosts(root, 'planned-road')).toHaveLength(0);
  });

  it('draws a finished trip all completed — nothing to complete', async () => {
    mockParams = { tripId: 't-road', reference: 'SMT-202' };
    mockRoute.mockResolvedValue(ROAD);
    mockTracking.mockResolvedValue({ halts: [], routeProgress: PROGRESS });
    const root = await render();
    await act(async () => {
      await Promise.resolve();
    });
    expect(hosts(root, 'to-complete')).toHaveLength(0);
    expect(hosts(root, 'path')).toHaveLength(1);
    expect(says(root, 'Completed')).toBe(true);
    expect(says(root, 'To complete')).toBe(false);
  });

  it('draws the line as one clean path — no gaps, dots or arrows ride on it', async () => {
    const root = await render();
    const path = hosts(root, 'path')[0];
    expect(path.props).not.toHaveProperty('breaks');
    expect(path.props).not.toHaveProperty('gapColor');
    expect(path.props).not.toHaveProperty('arrowSpacingKm');
    // Nothing else is drawn as a line.
    expect(hosts(root, 'planned-road')).toHaveLength(0);
  });
});

describe('Route history — a GPS unit’s day', () => {
  beforeEach(() => {
    mockParams = { registration: 'AP31TE6165', day: '2026-10-03' };
    mockUnit.mockResolvedValue({ ...HISTORY, tripId: undefined, reference: undefined, day: '2026-10-03' });
  });

  it('reads the day asked for, and never a future one', async () => {
    const root = await render();
    expect(mockUnit).toHaveBeenLastCalledWith('AP31TE6165', '2026-10-03');
    // The day field picking a future day lands on today.
    await act(async () => {
      root
        .find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'Day 2026-10-03')
        .props.onPress();
    });
    const asked = mockUnit.mock.calls[mockUnit.mock.calls.length - 1][1] as string;
    expect(asked <= new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)).toBe(true);
    expect(asked).not.toBe('2099-01-01');
  });

  it('says when the unit stored nothing that day', async () => {
    mockUnit.mockResolvedValue({ registration: 'AP31TE6165', live: false, summary: { km: 0, runningMinutes: 0, stops: 0, stoppedMinutes: 0 }, segments: [], stops: [], path: [] });
    const root = await render();
    expect(says(root, 'No readings stored for this unit on this day.')).toBe(true);
  });

  it('plays the lorry’s day in the fleet replay', async () => {
    const root = await render();
    press(root, 'Play route');
    expect(mockPush).toHaveBeenCalledWith('LiveFleetMap', {
      view: 'replay',
      plate: 'AP31TE6165',
      day: '2026-10-03',
    });
  });
});

describe('Route history — GPS points', () => {
  /* 20:09:41 IST on 4 Oct, and the fixes either side of an 81-minute silence. */
  const SIGNALS = {
    points: [
      { lat: 17.7, lng: 83.2, at: ist('20:09'), accuracyM: 12, source: 'app' },
      { lat: 17.705, lng: 83.205, at: ist('20:15'), accuracyM: 240, source: 'native' },
      { lat: 17.71, lng: 83.21, at: ist('21:36'), accuracyM: 8, source: 'gps', replay: true, delaySec: 300 },
    ],
    gaps: [{ from: ist('20:15'), to: ist('21:36'), minutes: 81 }],
  };
  const GAP_LABEL = 'No signal 20:15 → 21:36 · 1 h 21 min';
  const pointCard = (root: ReactTestInstance) => hosts(root, 'signal-point-card');
  const circles = (root: ReactTestInstance) => hosts(root, 'circle');
  const tapMap = (root: ReactTestInstance, latitude: number, longitude: number, action = 'press') =>
    act(() =>
      hosts(root, 'map')[0].props.onMapPress({ nativeEvent: { coordinate: { latitude, longitude }, action } }),
    );
  const toggle = (root: ReactTestInstance) =>
    root.find(node => typeof node.type === 'string' && node.props.testID === 'gps-points-toggle');

  beforeEach(() => {
    mockTrip.mockResolvedValue({ ...HISTORY, signals: SIGNALS });
  });
  // The switch is remembered for the session — leave it off for the next test.
  afterEach(() => setShowGpsPoints(false));

  it('keeps the dots off by default — nothing but the line — with the switch to show them', async () => {
    const root = await render();
    expect(says(root, 'Show GPS points')).toBe(true);
    expect(saysPart(root, '3 points')).toBe(true);
    // Gaps are not drawn, so the switch does not count them either.
    expect(saysPart(root, 'gap')).toBe(false);
    expect(toggle(root).props.accessibilityState).toEqual({ checked: false });
    expect(circles(root)).toHaveLength(0);
    expect(hosts(root, 'planned-road')).toHaveLength(0);
  });

  it('switched on, dots every fix — never a gap line, its label or a legend key', async () => {
    const root = await render();
    press(root, 'Show GPS points');
    expect(toggle(root).props.accessibilityState).toEqual({ checked: true });
    // Three dots, and a ring round the one unsure by 240 m.
    expect(circles(root)).toHaveLength(4);
    const fills = circles(root).map(c => c.props.fillColor);
    expect(fills).toContain('rgba(13,38,71,0.95)'); // the phone, navy
    expect(fills).toContain('rgba(13,148,136,0.4)'); // the GPS unit, teal, replayed
    // The silence is not drawn: no red dashed line, no label.
    expect(hosts(root, 'planned-road')).toHaveLength(0);
    expect(says(root, GAP_LABEL)).toBe(false);
    expect(says(root, 'GPS point')).toBe(false);
    expect(says(root, 'No signal > 5 min')).toBe(false);
    // And off again.
    press(root, 'Show GPS points');
    expect(toggle(root).props.accessibilityState).toEqual({ checked: false });
    expect(circles(root)).toHaveLength(0);
  });

  it("opens a tapped dot's card — one card at a time with the stops", async () => {
    const root = await render();
    press(root, 'Show GPS points');
    tapMap(root, 17.71, 83.2101);
    expect(pointCard(root)).toHaveLength(1);
    expect(says(root, 'GPS POINT')).toBe(true);
    expect(says(root, '21:36:00 IST · 4 Oct')).toBe(true);
    expect(says(root, 'Lorry GPS unit')).toBe(true);
    expect(says(root, 'Replayed')).toBe(true);
    expect(says(root, 'Late')).toBe(true);
    // The picked dot is ringed.
    expect(circles(root).filter(c => c.props.strokeWidth === 2.5)).toHaveLength(1);

    // A stop closes it, and a dot closes the stop's.
    pressRow(root, 'Stop 2');
    expect(pointCard(root)).toHaveLength(0);
    expect(card(root)).toHaveLength(1);
    tapMap(root, 17.7, 83.2);
    expect(card(root)).toHaveLength(0);
    expect(says(root, '20:09:00 IST · 4 Oct')).toBe(true);

    // A marker's own tap is the marker's; a tap on nothing closes the card.
    tapMap(root, 10, 70, 'marker-press');
    expect(pointCard(root)).toHaveLength(1);
    tapMap(root, 10, 70);
    expect(pointCard(root)).toHaveLength(0);

    tapMap(root, 17.7, 83.2);
    press(root, 'Close GPS point details');
    expect(pointCard(root)).toHaveLength(0);
  });

  it('draws no dots and offers no switch for a server that sends no signals', async () => {
    mockTrip.mockResolvedValue(HISTORY);
    const root = await render();
    expect(says(root, 'Show GPS points')).toBe(false);
    expect(circles(root)).toHaveLength(0);
    tapMap(root, 17.7, 83.2);
    expect(pointCard(root)).toHaveLength(0);
  });
});

describe('Route history — a driver’s day', () => {
  beforeEach(() => {
    mockParams = { driverId: 'd1', day: '2026-10-03', name: 'Ramesh Kumar' };
    mockDriverHistory.mockResolvedValue({ ...HISTORY, tripId: undefined, reference: undefined, day: '2026-10-03' });
  });

  it("reads the driver's day, with the day picker and the driver's name", async () => {
    const root = await render();
    expect(mockDriverHistory).toHaveBeenLastCalledWith('d1', '2026-10-03');
    expect(mockUnit).not.toHaveBeenCalled();
    expect(saysPart(root, 'Ramesh Kumar · ')).toBe(true);
    expect(root.findAll(node => node.props.accessibilityLabel === 'Previous day').length).toBeGreaterThan(0);
    // A driver's day is their phone's road, not a lorry's replay.
    expect(says(root, 'Play route')).toBe(false);
  });

  it('says when the driver moved nowhere that day', async () => {
    mockDriverHistory.mockResolvedValue({ live: false, summary: { km: 0, runningMinutes: 0, stops: 0, stoppedMinutes: 0 }, segments: [], stops: [], path: [] });
    const root = await render();
    expect(says(root, 'No movement recorded for this driver on this day.')).toBe(true);
  });
});
