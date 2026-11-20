/**
 * Fleet replay parity with the web panel's `FleetReplay` / `PlatePicker`:
 * plates found by any part (spaces, dashes and case ignored; those starting
 * with it first), the list's own "plate or place" search, a lorry picked in
 * the list or on the map shown alone (only its trail and truck, a "Showing X
 * only · Show all" chip, the others dimmed, downloads following it), a new
 * window bringing every lorry back, and the searchable lorry picker with each
 * lorry's distance.
 */
const mockTrails = jest.fn();
const mockTrackers = jest.fn();
const mockExcel = jest.fn();
const mockCsv = jest.fn();
const mockSheet: { props: Record<string, any> | null } = { props: null };

jest.mock('../src/screens/tracking/trackingApi', () => ({
  trackingApi: {
    trails: (...a: unknown[]) => mockTrails(...a),
    trackers: (...a: unknown[]) => mockTrackers(...a),
  },
}));
jest.mock('../src/screens/tracking/replayExport', () => ({
  shareReplayExcel: (...a: unknown[]) => mockExcel(...a),
  shareReplayCsv: (...a: unknown[]) => mockCsv(...a),
}));
jest.mock('../src/screens/tracking/ReplaySheets', () => ({
  ReplayRangeSheet: () => null,
  ReplayLorrySheet: (props: Record<string, any>) => {
    mockSheet.props = props;
    return null;
  },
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
    Icon: () => null,
    BlinkDot: () => null,
    ListState: () => null,
    Card: ({
      children,
      onPress,
      accessibilityLabel,
      style,
    }: {
      children?: unknown;
      onPress?: () => void;
      accessibilityLabel?: string;
      style?: unknown;
    }) => h(RN.Pressable, { onPress, accessibilityLabel, style, testID: 'replay-row' }, children),
  };
});

import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import {
  filterReplayRows,
  matchPlates,
  soloPlateOf,
  squashPlate,
} from '../src/screens/tracking/plateSearch';
import { useReplayView, type ReplayStart } from '../src/screens/tracking/ReplayView';
import type { TrackingViewModel } from '../src/screens/tracking/viewModel';

/* ================================================================ pure */

describe('matchPlates', () => {
  const plates = ['AP31TE6165', 'AP39ZZ0001', 'TS09UB8801', 'AP 31 XX-1234', '61AP6500'];

  it('finds a plate by any part — the last four digits are enough', () => {
    expect(matchPlates(plates, '6165')).toEqual(['AP31TE6165']);
    expect(matchPlates(plates, 'ub88')).toEqual(['TS09UB8801']);
  });

  it('ignores spaces, dashes and case on both sides', () => {
    expect(matchPlates(plates, 'ap 31 xx 1234')).toEqual(['AP 31 XX-1234']);
    expect(matchPlates(plates, 'ap31-te')).toEqual(['AP31TE6165']);
    expect(squashPlate('ap 31 te-6165')).toBe('AP31TE6165');
  });

  it('ranks plates that start with it before those that merely contain it', () => {
    expect(matchPlates(plates, '61')).toEqual(['61AP6500', 'AP31TE6165']);
    expect(matchPlates(plates, 'ap3')).toEqual(['AP31TE6165', 'AP39ZZ0001', 'AP 31 XX-1234']);
  });

  it('lists every plate for an empty search, and none for a stranger', () => {
    expect(matchPlates(plates, '  ')).toEqual(plates);
    expect(matchPlates(plates, 'KA01')).toEqual([]);
  });
});

describe('filterReplayRows', () => {
  const row = (registration: string, place: string | null) => ({
    v: { registration },
    pos: place === undefined ? null : { point: { place } },
  });
  const rows = [
    row('AP31TE6165', 'Gajuwaka, Visakhapatnam'),
    row('TS09UB8801', 'Hosur Road, Bengaluru'),
    { v: { registration: 'AP39ZZ0001' }, pos: null },
  ];

  it('narrows by plate or by place, in the list’s order', () => {
    expect(filterReplayRows(rows, '6165').map(r => r.v.registration)).toEqual(['AP31TE6165']);
    expect(filterReplayRows(rows, 'GAJUWAKA').map(r => r.v.registration)).toEqual(['AP31TE6165']);
    expect(filterReplayRows(rows, 'bengaluru').map(r => r.v.registration)).toEqual(['TS09UB8801']);
    expect(filterReplayRows(rows, 'ap').map(r => r.v.registration)).toEqual(['AP31TE6165', 'AP39ZZ0001']);
    expect(filterReplayRows(rows, '')).toHaveLength(3);
    expect(filterReplayRows(rows, 'chennai')).toEqual([]);
  });
});

describe('soloPlateOf', () => {
  const vehicles = [{ registration: 'A' }, { registration: 'B' }];
  it('is the picked lorry while the whole fleet is loaded and it is in it', () => {
    expect(soloPlateOf(null, 'B', vehicles)).toBe('B');
    expect(soloPlateOf(null, null, vehicles)).toBeNull();
    expect(soloPlateOf(null, 'Z', vehicles)).toBeNull();
    // One lorry loaded on its own: nothing to narrow.
    expect(soloPlateOf('B', 'B', vehicles)).toBeNull();
  });
});

/* ================================================================ the view */

const T0 = Date.parse('2026-10-05T04:00:00Z');
const point = (lat: number, lng: number, minute: number, place: string) => ({
  lat,
  lng,
  at: new Date(T0 + minute * 60_000).toISOString(),
  speedKmph: 30,
  motion: 'moving',
  place,
});
const trail = (registration: string, lat: number, km: number, place: string) => ({
  registration,
  points: [point(lat, 83.2, 0, place), point(lat + 0.01, 83.21, 30, place), point(lat + 0.02, 83.22, 60, place)],
  distanceKm: km,
  movingMinutes: 60,
  maxSpeedKmph: 50,
  stops: [],
});
const TRAILS = {
  from: new Date(T0).toISOString(),
  to: new Date(T0 + 60 * 60_000).toISOString(),
  minutes: 60,
  vehicles: [
    trail('AP31TE6165', 17.6, 41.55, 'Gajuwaka, Visakhapatnam'),
    trail('TS09UB8801', 12.9, 12.4, 'Hosur Road, Bengaluru'),
    trail('AP39ZZ0001', 16.5, 3, 'Benz Circle, Vijayawada'),
    trail('KA01C2222', 13.0, 7.1, 'Whitefield, Bengaluru'),
    trail('MH12ZZ9999', 19.0, 0.5, 'Bhiwandi'),
  ],
};

let vm: TrackingViewModel;
const mapRef = { current: { fitTo: jest.fn(), focusOn: jest.fn(), zoomBy: jest.fn() } };

const Probe: React.FC<{ opening?: ReplayStart }> = ({ opening }) => {
  vm = useReplayView(
    { active: true, mapRef, setSnap: jest.fn(), navigation: {} as never },
    opening,
  );
  return (
    <View>
      {vm.topExtras}
      {vm.sheetHeader}
      {vm.sheetBody}
    </View>
  );
};

const textOf = (node: ReactTestInstance): string =>
  ([] as unknown[])
    .concat(node.props.children)
    .map(child => (typeof child === 'string' ? child : child && typeof child === 'object' && 'props' in (child as object) ? textOf({ props: (child as { props: unknown }).props } as ReactTestInstance) : ''))
    .join('');
const saysPart = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node).includes(words)).length > 0;
const pressLabel = async (root: ReactTestInstance, label: string) => {
  const node = root.findAll(
    n => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label,
  )[0];
  if (!node) {
    throw new Error(`Nothing to press: ${label}`);
  }
  await act(async () => {
    node.props.onPress();
  });
};
/** The list's rows, by plate, with whether each is dimmed. */
const rows = (root: ReactTestInstance) =>
  root
    .findAll(n => n.props.testID === 'replay-row' && typeof n.props.onPress === 'function' && typeof n.type !== 'string')
    .map(n => ({
      plate: (n.props.accessibilityLabel as string).split(',')[0],
      dimmed: StyleSheet.flatten(n.props.style)?.opacity === 0.55,
      press: () => n.props.onPress(),
    }))
    .filter((r, i, all) => all.findIndex(x => x.plate === r.plate) === i);

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (opening?: ReplayStart) => {
  await act(async () => {
    mounted = TestRenderer.create(<Probe opening={opening} />);
  });
  return mounted!.root;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSheet.props = null;
  mockTrails.mockResolvedValue(TRAILS);
  mockTrackers.mockResolvedValue({
    devices: [{ registration: 'AP31TE6165' }, { registration: 'GJ05AA0001' }],
  });
  mockExcel.mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

describe('Fleet replay — one lorry alone', () => {
  it('shows a lorry picked in the list alone, dims the rest, and frames its trail', async () => {
    const root = await render();
    expect(vm.markers).toHaveLength(5);
    expect(vm.paths).toHaveLength(5);
    expect(rows(root).every(r => !r.dimmed)).toBe(true);

    await act(async () => {
      rows(root).find(r => r.plate === 'TS09UB8801')!.press();
    });
    // Keyed by unit — a lorry's box and its driver's phone are two trails.
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:TS09UB8801']);
    expect(vm.paths?.map(p => p.id)).toEqual(['tracker:TS09UB8801:1h|all']);
    expect(vm.fitKey).toBe('replay:1h|all:solo:tracker:TS09UB8801');
    expect(vm.fitCoordinates).toHaveLength(3);
    expect(vm.fitCoordinates?.[0]).toMatchObject({ latitude: 12.9, longitude: 83.2 });
    expect(saysPart(root, 'Showing TS09UB8801 only')).toBe(true);
    expect(rows(root).filter(r => r.dimmed).map(r => r.plate)).toEqual([
      'AP31TE6165',
      'AP39ZZ0001',
      'KA01C2222',
      'MH12ZZ9999',
    ]);

    // Tapping another lorry switches to it — never a toggle.
    await act(async () => {
      rows(root).find(r => r.plate === 'AP31TE6165')!.press();
    });
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:AP31TE6165']);
    await act(async () => {
      rows(root).find(r => r.plate === 'AP31TE6165')!.press();
    });
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:AP31TE6165']);
  });

  it('does the same for a lorry tapped on the map, and "Show all" brings the rest back', async () => {
    const root = await render();
    const allKey = vm.fitKey;
    await act(async () => vm.onSelectMarker('KA01C2222'));
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:KA01C2222']);
    await pressLabel(root, 'Show all lorries');
    expect(vm.markers).toHaveLength(5);
    expect(vm.paths).toHaveLength(5);
    expect(vm.fitKey).toBe(allKey);
    expect(vm.fitCoordinates).toBeUndefined();
    expect(saysPart(root, 'Showing KA01C2222 only')).toBe(false);
  });

  it('downloads what the map shows — the one lorry when it is alone', async () => {
    const root = await render();
    await act(async () => vm.onSelectMarker('AP39ZZ0001'));
    await pressLabel(root, "Download AP39ZZ0001's readings in this window as an Excel workbook");
    expect(mockExcel).toHaveBeenCalledTimes(1);
    const [vehicles, tag] = mockExcel.mock.calls[0];
    expect(vehicles.map((v: { registration: string }) => v.registration)).toEqual(['AP39ZZ0001']);
    expect(tag).toMatch(/AP39ZZ0001$/);
  });

  it('starts a new window with every lorry again', async () => {
    const root = await render();
    await act(async () => vm.onSelectMarker('AP39ZZ0001'));
    expect(vm.markers).toHaveLength(1);
    await pressLabel(root, '3 hours');
    // Every unit — the drivers' phones too.
    expect(mockTrails).toHaveBeenLastCalledWith({ minutes: '180', phones: '1' });
    expect(vm.markers).toHaveLength(5);
    expect(saysPart(root, 'only')).toBe(false);
  });
});

describe('Fleet replay — finding a lorry', () => {
  it('filters the list by plate or place when there are more than four', async () => {
    const root = await render();
    const field = root.findAll(n => n.type === TextInput)[0];
    expect(field.props.placeholder).toBe('Find among 5 units — plate, driver or place');
    await act(async () => field.props.onChangeText('6165'));
    expect(rows(root).map(r => r.plate)).toEqual(['AP31TE6165']);
    await act(async () => field.props.onChangeText('bengaluru'));
    expect(rows(root).map(r => r.plate)).toEqual(['TS09UB8801', 'KA01C2222']);
    await act(async () => field.props.onChangeText('chennai'));
    expect(rows(root)).toEqual([]);
    expect(saysPart(root, 'No lorry here matches “chennai”.')).toBe(true);
  });

  it('has no list search for four lorries or fewer', async () => {
    mockTrails.mockResolvedValue({ ...TRAILS, vehicles: TRAILS.vehicles.slice(0, 4) });
    const root = await render();
    expect(root.findAll(n => n.type === TextInput)).toHaveLength(0);
  });

  it('searches every unit in the picker, with each lorry’s distance, and loads the one picked alone', async () => {
    const root = await render();
    expect(saysPart(root, 'All lorries · search a plate, driver or mobile')).toBe(true);
    await pressLabel(root, 'All lorries. Search a plate, driver or mobile');
    const sheet = mockSheet.props!;
    expect(sheet.units.map((u: { id: string }) => u.id)).toEqual([
      'tracker:AP31TE6165',
      'tracker:AP39ZZ0001',
      'tracker:GJ05AA0001',
      'tracker:KA01C2222',
      'tracker:MH12ZZ9999',
      'tracker:TS09UB8801',
    ]);
    expect(sheet.noteFor('tracker:AP31TE6165')).toBe('41.6 km');
    // A unit with no readings in the window has nothing to say.
    expect(sheet.noteFor('tracker:GJ05AA0001')).toBeNull();

    mockTrails.mockResolvedValue({ ...TRAILS, vehicles: [TRAILS.vehicles[0]] });
    await act(async () => sheet.onPick('AP31TE6165'));
    expect(mockTrails).toHaveBeenLastCalledWith({ minutes: '60', registration: 'AP31TE6165' });
    expect(saysPart(root, 'AP31TE6165')).toBe(true);

    // Clear → all lorries.
    mockTrails.mockResolvedValue(TRAILS);
    await pressLabel(root, 'Show all lorries');
    expect(mockTrails).toHaveBeenLastCalledWith({ minutes: '60', phones: '1' });
    expect(vm.markers).toHaveLength(5);
  });

  it('opens on one lorry’s day when asked (a unit’s route history “Play route”)', async () => {
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    mockTrails.mockResolvedValue({ ...TRAILS, vehicles: [TRAILS.vehicles[0]] });
    await render({ plate: 'AP31TE6165', day: today });
    const params = mockTrails.mock.calls[0][0];
    expect(params.registration).toBe('AP31TE6165');
    expect(params.from).toBeDefined();
    expect(params.to).toBeUndefined();
  });
});
