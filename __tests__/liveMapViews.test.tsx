/**
 * Live map parity with the web panel — the two live views as the map sees
 * them: picking a lorry narrows the map to it ("Showing X only · Show all
 * lorries"); a picked trip shows its route history by default (the driven
 * line as one unbroken "Completed" line — no holes, dashes or arrows —
 * numbered stops, the history in the sheet, the history legend); a stop
 * tapped opens its card — with the driver's reason — in place of the lorry's
 * and is flown to; closing the history brings back the live picture with the
 * trip's halts pinned, in a strip, and a "Show route history" button; a GPS
 * unit does the same for its day. The line is only ever two colours: the
 * view model's `twoTone` — completed and to complete — for a running trip, a
 * finished one, a unit on a trip and a unit with none.
 */
const mockLive = jest.fn();
const mockTracking = jest.fn();
const mockRoute = jest.fn();
const mockRoad = jest.fn();
const mockHistoryTrip = jest.fn();
const mockHistoryUnit = jest.fn();
const mockTrackers = jest.fn();
const mockTrail = jest.fn();
const mockArea = jest.fn();

jest.mock('@services/fleet.service', () => ({
  tripService: {
    live: (...a: unknown[]) => mockLive(...a),
    tracking: (...a: unknown[]) => mockTracking(...a),
    route: (...a: unknown[]) => mockRoute(...a),
  },
}));
jest.mock('@services/directions.service', () => ({
  directionsService: { road: (...a: unknown[]) => mockRoad(...a) },
}));
jest.mock('@services/routeHistory.service', () => ({
  routeHistoryService: {
    trip: (...a: unknown[]) => mockHistoryTrip(...a),
    unit: (...a: unknown[]) => mockHistoryUnit(...a),
  },
}));
jest.mock('../src/screens/tracking/trackingApi', () => ({
  trackingApi: {
    trackers: (...a: unknown[]) => mockTrackers(...a),
    trail: (...a: unknown[]) => mockTrail(...a),
    area: (...a: unknown[]) => mockArea(...a),
  },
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

import { useTripsView } from '../src/screens/tracking/TripsView';
import { useUnitsView } from '../src/screens/tracking/UnitsView';
import type { TrackingViewModel } from '../src/screens/tracking/viewModel';
import { setShowGpsPoints } from '../src/hooks/useShowGpsPoints';
import { decodePolyline } from '../src/utils/polyline';

/* ---------------------------------------------------------------- data */

const ist = (time: string, day = '2026-10-04') =>
  new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();

const LIVE = [
  {
    tripId: 't1',
    vehicleId: 'v1',
    reference: 'SMT-101',
    status: 'IN_TRANSIT',
    registration: 'AP31TE6165',
    driver: 'Ramesh K',
    location: { lat: 17.7, lng: 83.2 },
    pickup: { lat: 17.6, lng: 83.1 },
    drop: { lat: 18.3, lng: 83.9 },
    lastPingAt: new Date().toISOString(),
    source: 'tracker',
    motion: 'moving',
  },
  {
    tripId: 't2',
    reference: 'SMT-102',
    status: 'IN_TRANSIT',
    registration: 'TS09UB8801',
    driver: 'Suresh',
    location: { lat: 17.4, lng: 78.5 },
    lastPingAt: new Date().toISOString(),
    source: 'app',
  },
  {
    tripId: 'veh:3',
    status: 'IDLE',
    registration: 'AP39ZZ0001',
    driver: '—',
    location: { lat: 16.5, lng: 80.6 },
    lastPingAt: new Date().toISOString(),
    source: 'tracker',
    motion: 'parked',
  },
];

/* Out of order on purpose: the map and the strip number them oldest first. */
const HALTS = [
  { lat: 17.65, lng: 83.15, startedAt: ist('12:00'), endedAt: null, ongoing: true, minutes: 30 },
  {
    lat: 17.62,
    lng: 83.12,
    startedAt: ist('09:00'),
    endedAt: ist('09:50'),
    ongoing: false,
    minutes: 50,
    source: 'manual',
    reason: 'Lunch',
  },
];

const stop = (n: number, start: string, end: string, minutes: number, place: string | null) => ({
  kind: 'stop',
  number: n,
  startedAt: ist(start),
  endedAt: ist(end),
  minutes,
  lat: 17.6 + n / 100,
  lng: 83.1 + n / 100,
  place,
  ongoing: false,
});
const STOPS = [stop(1, '09:05', '09:45', 40, null), stop(2, '11:00', '11:20', 20, 'Anakapalli')];
const HISTORY = {
  tripId: 't1',
  reference: 'SMT-101',
  registration: 'AP31TE6165',
  live: true,
  summary: { km: 41.55, runningMinutes: 105, stops: 2, stoppedMinutes: 60 },
  segments: [STOPS[1], { kind: 'drive', startedAt: ist('09:45'), endedAt: ist('11:00'), minutes: 75, km: 20 }, STOPS[0]],
  stops: STOPS,
  path: [
    { lat: 17.6, lng: 83.1 },
    { lat: 17.62, lng: 83.12, est: true },
    { lat: 17.64, lng: 83.14 },
    { lat: 17.7, lng: 83.2 },
  ],
  breaks: [3],
};
/* The history's path as the map draws it: every point, one unbroken line. */
const HISTORY_LINE = HISTORY.path.map(p => ({ latitude: p.lat, longitude: p.lng }));
const LINE_KEYS = ['Completed', 'To complete'];
const GONE_KEYS = ['Driven', 'No GPS · road estimated', 'No GPS signal', 'Planned road', 'GPS point', 'No signal > 5 min'];

/* ---------------------------------------------------------------- harness */

let vm: TrackingViewModel;
const mapRef = { current: { fitTo: jest.fn(), focusOn: jest.fn(), zoomBy: jest.fn() } };
const setSnap = jest.fn();
const navigation = { navigate: jest.fn(), push: jest.fn() };

const TripsProbe: React.FC = () => {
  vm = useTripsView({ active: true, mapRef, setSnap, navigation: navigation as never });
  return (
    <View>
      {vm.topExtras}
      {vm.sheetHeader}
      {vm.sheetBody}
      {vm.card}
    </View>
  );
};
const UnitsProbe: React.FC = () => {
  vm = useUnitsView({ active: true, mapRef, setSnap, navigation: navigation as never });
  return (
    <View>
      {vm.topExtras}
      {vm.sheetHeader}
      {vm.sheetBody}
      {vm.card}
    </View>
  );
};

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
const saysPart = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node).includes(words)).length > 0;
const press = async (root: ReactTestInstance, label: string | RegExp) => {
  const node = root.findAll(
    n =>
      typeof n.props.onPress === 'function' &&
      typeof n.props.accessibilityLabel === 'string' &&
      (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(n.props.accessibilityLabel)),
  )[0];
  if (!node) {
    throw new Error(`Nothing to press: ${label}`);
  }
  await act(async () => {
    node.props.onPress();
  });
};
const flush = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
};
const card = (root: ReactTestInstance) =>
  root.findAll(n => typeof n.type === 'string' && n.props.testID === 'stop-detail-card');

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (probe: React.ReactElement) => {
  await act(async () => {
    mounted = TestRenderer.create(probe);
  });
  await flush();
  return mounted!.root;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLive.mockResolvedValue(LIVE);
  mockTracking.mockResolvedValue({ halts: HALTS });
  mockRoute.mockResolvedValue(null);
  mockRoad.mockResolvedValue(null);
  mockHistoryTrip.mockResolvedValue(HISTORY);
  mockArea.mockResolvedValue('Gajuwaka, Visakhapatnam');
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

/* ---------------------------------------------------------------- trips */

describe('Trips on the road — one lorry alone', () => {
  it('narrows the map to the picked lorry, and "Show all lorries" brings the fleet back', async () => {
    const root = await render(<TripsProbe />);
    expect(vm.markers).toHaveLength(3);

    await act(async () => vm.onSelectMarker('t2'));
    await flush();
    expect(vm.markers.map(m => m.id)).toEqual(['t2']);
    expect(vm.selectedId).toBe('t2');
    expect(saysPart(root, 'Showing TS09UB8801 only')).toBe(true);
    expect(saysPart(root, 'Show all lorries')).toBe(true);

    await press(root, 'Show all lorries');
    expect(vm.markers).toHaveLength(3);
    // The picked lorry stays picked — only the map widens.
    expect(vm.selectedId).toBe('t2');
    expect(saysPart(root, 'Showing TS09UB8801 only')).toBe(false);
  });
});

describe('Trips on the road — a picked trip’s route history', () => {
  it('draws the history by default: one unbroken completed line, numbered stops', async () => {
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t1'));
    await flush();

    expect(mockHistoryTrip).toHaveBeenCalledWith('t1');
    // The guessed point and the hole are just part of the line — no runs, no dots.
    expect(vm.twoTone?.completed).toEqual(HISTORY_LINE);
    // No planned road stored for this trip: nothing to complete.
    expect(vm.twoTone?.toComplete).toEqual([]);
    expect(vm.paths ?? []).toEqual([]);
    const stops = vm.pins.filter(p => p.kind === 'stop' || p.kind === 'stopLive');
    expect(stops.map(p => p.number)).toEqual([1, 2]);
    expect(vm.onPinPress).toBeDefined();
    // Framed once on the driven line.
    expect(vm.fitKey).toBe('trips:history:t1');
    // The sheet holds the history, the legend keys what is drawn.
    expect(saysPart(root, 'Route history · #SMT-101')).toBe(true);
    expect(saysPart(root, '41.55 km')).toBe(true);
    expect(vm.legend?.map(e => e.label)).toEqual(['Completed', 'Stop']);
  });

  it('opens a tapped stop’s card in place of the lorry’s, with the driver’s reason, and flies to it', async () => {
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t1'));
    await flush();

    const pin = vm.pins.find(p => p.number === 1 && p.kind === 'stop')!;
    await act(async () => vm.onPinPress!(pin));
    await flush();
    expect(card(root)).toHaveLength(1);
    expect(saysPart(root, 'Driver: Lunch')).toBe(true);
    // A stop sent without a place has it looked up.
    expect(saysPart(root, 'Gajuwaka, Visakhapatnam')).toBe(true);
    expect(vm.highlightedPinId).toBe(pin.id);
    expect(vm.focusStop?.position).toEqual(pin.position);
    expect(setSnap).toHaveBeenLastCalledWith('peek');

    // Next › moves the card along; a second pick of the same stop flies back to it.
    const firstKey = vm.focusStop?.key;
    await press(root, 'Next stop');
    expect(saysPart(root, 'Anakapalli')).toBe(true);
    await act(async () => vm.onPinPress!(pin));
    expect(vm.focusStop?.key).not.toBe(firstKey);

    // Closing the card brings the lorry's back.
    await press(root, 'Close stop details');
    expect(card(root)).toHaveLength(0);
    expect(saysPart(root, 'AP31TE6165')).toBe(true);
  });

  it('closed, shows the live picture: the halts pinned and in a strip, and the way back', async () => {
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t1'));
    await flush();
    await press(root, 'Close route history');
    await flush();

    // No planned road stored, no history drawn: no line at all.
    expect(vm.twoTone).toEqual({ completed: [], toComplete: [] });
    // Numbered oldest first — the driver's lunch is halt 1.
    const halts = vm.pins.filter(p => p.kind === 'stop' || p.kind === 'stopLive');
    expect(halts.map(p => [p.number, p.kind])).toEqual([
      [1, 'stop'],
      [2, 'stopLive'],
    ]);
    expect(saysPart(root, 'HALTS ON THIS TRIP')).toBe(true);
    expect(saysPart(root, '2 stops · 1 h 20 min stopped')).toBe(true);
    expect(saysPart(root, 'STOPPED NOW')).toBe(true);
    expect(saysPart(root, 'logged by driver')).toBe(true);
    expect(vm.legend?.map(e => e.label)).toEqual(expect.arrayContaining(['Halt', 'Halt · still there']));

    // A halt picked from the strip opens its card.
    await press(root, /^Halt 1, /);
    expect(card(root)).toHaveLength(1);
    expect(saysPart(root, 'Driver: Lunch')).toBe(true);
    await press(root, 'Close stop details');

    await press(root, 'Show route history');
    await flush();
    expect(vm.twoTone?.completed).toEqual(HISTORY_LINE);
  });
});

/* ---------------------------------------------------------------- units */

const DEVICE = (registration: string, lat: number) => ({
  registration,
  deviceNumber: '1',
  location: { lat, lng: 83.2 },
  speedKmph: 40,
  motion: 'moving',
  basis: 'track',
  movedMetres: 100,
  measuredSpeedKmph: 40,
  stale: false,
  ageSec: 30,
  heading: 90,
  ignition: true,
  accurate: true,
  reportedAt: new Date().toISOString(),
  firstSeenAt: new Date().toISOString(),
  lastMovedAt: null,
  stoppedForSec: null,
  todayKm: 12,
  vehicleId: null,
  vehicleStatus: null,
  matched: true,
  trip: null,
});

describe('Trips on the road — GPS points', () => {
  const SIGNALS = {
    points: [
      { lat: 17.62, lng: 83.12, at: ist('09:00'), accuracyM: 10, source: 'app' },
      { lat: 17.64, lng: 83.14, at: ist('10:30'), accuracyM: 10, source: 'native', replay: true },
    ],
    gaps: [{ from: ist('09:00'), to: ist('10:30'), minutes: 90 }],
  };
  const pointCard = (root: ReactTestInstance) =>
    root.findAll(n => typeof n.type === 'string' && n.props.testID === 'signal-point-card');

  beforeEach(() => {
    mockHistoryTrip.mockResolvedValue({ ...HISTORY, signals: SIGNALS });
  });

  it('carries the GPS signal line on the picked lorry’s card — the trip’s, with no driver known', async () => {
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t1'));
    await flush();
    const line = root.findAll(n => n.props.tripId === 't1' && 'driverId' in n.props);
    expect(line.length).toBeGreaterThan(0);
    expect(line[0].props.driverId).toBeNull();
  });

  it('keeps the dots off by default; switched on, they dot the line (never a legend key) and a tapped dot opens its card', async () => {
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t1'));
    await flush();
    // Off by default: nothing but the two-tone line.
    expect(vm.signals).toBeNull();
    expect(vm.onSignalPress).toBeUndefined();
    expect(saysPart(root, 'Show GPS points')).toBe(true);

    await press(root, 'Show GPS points');
    expect(vm.signals?.points).toHaveLength(2);
    expect(vm.onSignalPress).toBeDefined();
    // The diagnostic is never keyed on the map, nor its gaps.
    expect(vm.legend?.map(e => e.label)).toEqual(['Completed', 'Stop']);

    setSnap.mockClear();
    const dot = vm.signals!.points[1];
    await act(async () => vm.onSignalPress!(dot));
    expect(pointCard(root)).toHaveLength(1);
    expect(saysPart(root, 'Driver phone · background service')).toBe(true);
    expect(vm.pickedSignal).toBe(dot);
    expect(vm.focusPoint?.position).toEqual({ latitude: 17.64, longitude: 83.14 });
    expect(setSnap).toHaveBeenCalledWith('peek');

    // A stop closes it; a tap on nothing closes it too.
    await act(async () => vm.onPinPress!(vm.pins.find(p => p.number === 1 && p.kind === 'stop')!));
    expect(pointCard(root)).toHaveLength(0);
    expect(card(root)).toHaveLength(1);
    await act(async () => vm.onSignalPress!(dot));
    expect(card(root)).toHaveLength(0);
    await act(async () => vm.onSignalPress!(null));
    expect(pointCard(root)).toHaveLength(0);
    expect(vm.focusPoint).toBeNull();

    // Switched off again: no dots, nothing to tap.
    await press(root, 'Show GPS points');
    expect(vm.signals).toBeNull();
    expect(vm.onSignalPress).toBeUndefined();
  });
});

describe('GPS units — a picked unit’s day', () => {
  beforeEach(() => {
    mockTrackers.mockResolvedValue({
      configured: true,
      history: true,
      summary: { total: 2, moving: 2, idling: 0, parked: 0, notReporting: 0 },
      devices: [DEVICE('AP31TE6165', 17.7), DEVICE('TS09UB8801', 17.4)],
      unmatched: [],
      untracked: [],
    });
    mockTrail.mockResolvedValue({
      registration: 'AP31TE6165',
      points: [
        { lat: 17.6, lng: 83.1, at: ist('09:00'), speedKmph: 30, motion: 'moving' },
        { lat: 17.7, lng: 83.2, at: ist('09:30'), speedKmph: 30, motion: 'moving' },
      ],
      stops: [],
      distanceKm: 12,
      movingMinutes: 30,
      maxSpeedKmph: 50,
    });
    mockHistoryUnit.mockResolvedValue({ ...HISTORY, tripId: null, day: '2026-10-04' });
  });

  it('narrows the map to it and draws its route history with numbered stops', async () => {
    const root = await render(<UnitsProbe />);
    await act(async () => vm.onSelectMarker('AP31TE6165'));
    await flush();

    expect(vm.markers.map(m => m.id)).toEqual(['tracker:AP31TE6165']);
    expect(saysPart(root, 'Showing AP31TE6165 only')).toBe(true);
    expect(mockHistoryUnit).toHaveBeenCalledWith('AP31TE6165', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    // A unit with no trip: only the completed colour, for its day.
    expect(vm.twoTone).toEqual({ completed: HISTORY_LINE, toComplete: [] });
    expect(vm.legend?.map(e => e.label)).toEqual(['Completed', 'Stop']);
    expect(vm.pins.filter(p => p.kind === 'stop').map(p => p.number)).toEqual([1, 2]);
    expect(saysPart(root, 'Route history · AP31TE6165')).toBe(true);

    // A stop pin opens its card; "Play route" opens the fleet replay on this lorry's day.
    await act(async () => vm.onPinPress!(vm.pins.find(p => p.number === 2)!));
    expect(card(root)).toHaveLength(1);
    await press(root, 'Close stop details');
    await press(root, 'Play route');
    expect(navigation.push).toHaveBeenCalledWith(
      'LiveFleetMap',
      expect.objectContaining({ view: 'replay', plate: 'AP31TE6165' }),
    );
  });

  it('closed, goes back to the day’s trail — the completed line, its start pinned', async () => {
    const root = await render(<UnitsProbe />);
    await act(async () => vm.onSelectMarker('AP31TE6165'));
    await flush();
    await press(root, 'Hide history');
    await flush();
    expect(vm.twoTone).toEqual({
      completed: [
        { latitude: 17.6, longitude: 83.1 },
        { latitude: 17.7, longitude: 83.2 },
      ],
      toComplete: [],
    });
    expect(vm.pins.some(p => p.kind === 'trailStart')).toBe(true);
    expect(vm.onPinPress).toBeUndefined();
    expect(vm.legend).toBeUndefined();
  });
});

/* ------------------------------------------------------- the two-tone line */

/*
 * Google's reference polyline: (38.5, -120.2) → (40.7, -120.95) →
 * (43.252, -126.453). The lorry is halfway along the first segment.
 */
const ROAD = { version: 'v1', polyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', lengthKm: 800 };
// Decoded as the app decodes it, so the figures match to the last bit.
const ROAD_POINTS = decodePolyline(ROAD.polyline);
const AT = { latitude: 39.6, longitude: -120.575 };
const PROGRESS = { version: 'v1', index: 0, lat: AT.latitude, lng: AT.longitude, alongKm: 125, lengthKm: 800 };
const RUNNING_ROW = { ...LIVE[0], tripId: 'r1', reference: 'SMT-201' };

describe('The two-tone line — completed and to complete', () => {
  beforeEach(() => {
    mockLive.mockResolvedValue([RUNNING_ROW]);
    mockRoute.mockResolvedValue(ROAD);
    mockTracking.mockResolvedValue({ halts: [], routeProgress: PROGRESS });
    mockHistoryTrip.mockResolvedValue({ ...HISTORY, tripId: 'r1', reference: 'SMT-201' });
  });
  afterEach(() => setShowGpsPoints(false));

  it('a running trip: its route history is completed, the planned road from the lorry to the drop is to complete', async () => {
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('r1'));
    await flush();

    expect(vm.twoTone?.completed).toEqual(HISTORY_LINE);
    expect(vm.twoTone?.toComplete).toEqual([AT, ROAD_POINTS[1], ROAD_POINTS[2]]);
    expect(vm.legend?.map(e => e.label)).toEqual(['Completed', 'To complete', 'Stop']);

    // History closed: the planned road itself, cut where the lorry is.
    await press(root, 'Close route history');
    await flush();
    expect(vm.twoTone).toEqual({
      completed: [ROAD_POINTS[0], AT],
      toComplete: [AT, ROAD_POINTS[1], ROAD_POINTS[2]],
    });
    const keys = vm.legend?.map(e => e.label) ?? [];
    expect(keys.filter(k => LINE_KEYS.includes(k))).toEqual(LINE_KEYS);
    GONE_KEYS.forEach(gone => expect(keys).not.toContain(gone));
    // Nothing else is drawn on the line: no leg, no replay trails, no dots.
    expect(vm.lines).toEqual([]);
    expect(vm.paths ?? []).toEqual([]);
    expect(vm.signals ?? null).toBeNull();
  });

  it('a finished trip: entirely completed, nothing to complete', async () => {
    mockHistoryTrip.mockResolvedValue({ ...HISTORY, tripId: 'r1', reference: 'SMT-201', live: false });
    await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('r1'));
    await flush();

    expect(vm.twoTone).toEqual({ completed: HISTORY_LINE, toComplete: [] });
    expect(vm.legend?.map(e => e.label)).toEqual(['Completed', 'Stop']);
  });

  it('a GPS unit on a trip: its day is completed, its trip’s road on to the drop to complete', async () => {
    mockTrackers.mockResolvedValue({
      configured: true,
      history: true,
      summary: { total: 1, moving: 1, idling: 0, parked: 0, notReporting: 0 },
      devices: [
        { ...DEVICE('AP31TE6165', 17.7), trip: { id: 'r1', reference: 'SMT-201', status: 'IN_TRANSIT' } },
      ],
      unmatched: [],
      untracked: [{ id: 'v9', registration: 'TS07AB1234', status: 'ACTIVE' }],
    });
    mockTrail.mockResolvedValue({
      registration: 'AP31TE6165',
      points: [
        { lat: 17.6, lng: 83.1, at: ist('09:00'), speedKmph: 30, motion: 'moving' },
        { lat: 17.7, lng: 83.2, at: ist('09:30'), speedKmph: 30, motion: 'moving' },
      ],
      stops: [],
      distanceKm: 12,
      movingMinutes: 30,
      maxSpeedKmph: 50,
    });
    mockHistoryUnit.mockResolvedValue({ ...HISTORY, tripId: null, day: '2026-10-04' });
    const root = await render(<UnitsProbe />);
    // Fleet vehicles without a box: phones are GPS units now, so the heading names the box.
    expect(saysPart(root, 'NO WHEELSEYE UNIT (1)')).toBe(true);
    expect(saysPart(root, 'NO GPS UNIT')).toBe(false);

    await act(async () => vm.onSelectMarker('AP31TE6165'));
    await flush();
    expect(vm.twoTone).toEqual({
      completed: HISTORY_LINE,
      toComplete: [AT, ROAD_POINTS[1], ROAD_POINTS[2]],
    });
    expect(vm.legend?.map(e => e.label)).toEqual(['Completed', 'To complete', 'Stop']);

    // History closed: the trip's road in its two colours — the day's trail is
    // not drawn over it, so neither are its ends.
    await press(root, 'Hide history');
    await flush();
    expect(vm.twoTone).toEqual({
      completed: [ROAD_POINTS[0], AT],
      toComplete: [AT, ROAD_POINTS[1], ROAD_POINTS[2]],
    });
    expect(vm.pins.some(p => p.kind === 'trailStart' || p.kind === 'trailEnd')).toBe(false);
    expect(vm.pins.map(p => p.kind)).toEqual(expect.arrayContaining(['pickup', 'drop']));
  });
});
