/**
 * Drivers' phones as GPS units — the web panel's `gps-units.ts` rules and its
 * GPS units / replay behaviour, on the admin app:
 *
 *   - a unit is keyed by its unit id (`tracker:<PLATE>` / `phone:<driverId>`),
 *     never by the plate alone, so a lorry's WheelsEye box and its driver's
 *     phone are two units, two markers, two trails;
 *   - "All · WheelsEye · Driver mobile" chips with counts; the motion chips
 *     count within the source; "No signal" catches a stale phone;
 *   - a phone has no ignition: the server's `motion` when sent, else moving
 *     above 5 km/h and silent past a quarter of an hour;
 *   - titles (plate, else driver), subtitles (driver · mobile), the source
 *     badge, accuracy ("±12 m") and battery;
 *   - picking a phone reads its own trail and route history, offers "Switch
 *     to WheelsEye" on a lorry with both, and "Play route" opens the replay on
 *     the phone; the replay's picker finds a phone by plate, driver or mobile.
 */
const mockTrackers = jest.fn();
const mockTrail = jest.fn();
const mockTrails = jest.fn();
const mockArea = jest.fn();
const mockHistoryUnit = jest.fn();
const mockHistoryPhone = jest.fn();
const mockSheet: { props: Record<string, any> | null } = { props: null };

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
    unit: (...a: unknown[]) => mockHistoryUnit(...a),
    phone: (...a: unknown[]) => mockHistoryPhone(...a),
    driver: () => new Promise(() => {}),
  },
}));
jest.mock('@services/fleet.service', () => ({
  tripService: {
    live: () => new Promise(() => {}),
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
jest.mock('../src/screens/tracking/ReplaySheets', () => ({
  ReplayRangeSheet: () => null,
  ReplayLorrySheet: (props: Record<string, any>) => {
    mockSheet.props = props;
    return null;
  },
}));
jest.mock('@hooks/useFocusedInterval', () => ({ useFocusedInterval: () => undefined }));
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
import { Text, TextInput, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { unitCounts, unitMatches, unitMotion } from '../src/screens/tracking/helpers';
import { filterReplayRows } from '../src/screens/tracking/plateSearch';
import {
  highlightParts,
  matchRange,
  mobileDigits,
  mobileMatches,
  nameMatches,
  plateMatches,
  squash,
} from '../src/utils/searchNormalise';
import { openingUnit, useReplayView } from '../src/screens/tracking/ReplayView';
import type { TrackerDevice } from '../src/screens/tracking/types';
import {
  SOURCE_FILTERS,
  accuracyText,
  batteryText,
  headingText,
  matchUnits,
  parseUnitId,
  providerName,
  sourceCounts,
  switchLabel,
  twinUnits,
  unitFileTag,
  unitIdOf,
  unitKind,
  unitMotionLabel,
  unitMotionOf,
  unitOptionName,
  unitOptionOf,
  unitOptions,
  unitSourceName,
  unitSubtitle,
  unitTitle,
  subtitleQuery,
  unitMatchesQuery,
  unitTrailsParams,
} from '../src/screens/tracking/units';
import { findUnit, unitsSummary, useUnitsView } from '../src/screens/tracking/UnitsView';
import type { TrackingViewModel } from '../src/screens/tracking/viewModel';

/* ---------------------------------------------------------------- data */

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
  basis: 'track',
  movedMetres: 100,
  measuredSpeedKmph: 40,
  stale: false,
  ageSec: 30,
  heading: 90,
  ignition: true,
  accurate: true,
  reportedAt: now,
  lastSeenAt: now,
  firstSeenAt: now,
  lastMovedAt: null,
  stoppedForSec: null,
  todayKm: 12,
  vehicleId: 'v1',
  vehicleStatus: null,
  matched: true,
  trip: null,
  ...over,
});

const PHONE = (driverId: string, over: Partial<TrackerDevice> = {}): TrackerDevice => ({
  kind: 'phone',
  unitId: `phone:${driverId}`,
  provider: 'phone',
  deviceNumber: null,
  driverId,
  driverName: 'Edwin Xaviour',
  driverMobile: '+91 98480 12345',
  registration: 'SMT181',
  vehicleId: 'v181',
  location: { lat: 17.71, lng: 83.21 },
  speedKmph: 32,
  heading: 45,
  ignition: null,
  accurate: true,
  accuracyM: 12,
  reportedAt: now,
  lastSeenAt: now,
  firstSeenAt: now,
  stale: false,
  ageSec: 20,
  todayKm: 48.2,
  place: 'Gajuwaka, Visakhapatnam',
  trip: { id: 't181', reference: 'SMT-181', status: 'IN_TRANSIT' },
  appStatus: null,
  battery: 62,
  ...over,
});

/* ================================================================ rules */

describe('unit ids and kinds', () => {
  it('keys a box by its plate and a phone by its driver — never the plate alone', () => {
    expect(unitIdOf(BOX('SMT181'))).toBe('tracker:SMT181');
    expect(unitIdOf(PHONE('d1'))).toBe('phone:d1');
    // An older server: no unitId, no kind — a box by its plate.
    expect(unitIdOf({ registration: 'AP31TE6165' })).toBe('tracker:AP31TE6165');
    expect(unitIdOf({ kind: 'phone', driverId: 'd9', registration: null })).toBe('phone:d9');
    expect(unitKind({ unitId: 'phone:d1' })).toBe('phone');
    expect(unitKind({})).toBe('tracker');
    expect(parseUnitId('phone:d1')).toEqual({ kind: 'phone', key: 'd1' });
    expect(parseUnitId('tracker:AP31TE6165')).toEqual({ kind: 'tracker', key: 'AP31TE6165' });
    expect(parseUnitId('AP31TE6165')).toBeNull();
  });
});

describe('a phone’s motion (no ignition)', () => {
  it('takes the server’s motion when sent', () => {
    expect(unitMotionOf(PHONE('d1', { motion: 'parked', speedKmph: 40 }))).toBe('parked');
  });
  it('else moving above walking pace, parked below, silent past 15 minutes', () => {
    expect(unitMotionOf(PHONE('d1', { speedKmph: 32 }))).toBe('moving');
    expect(unitMotionOf(PHONE('d1', { speedKmph: 5 }))).toBe('moving');
    expect(unitMotionOf(PHONE('d1', { speedKmph: 3 }))).toBe('parked');
    expect(unitMotionOf(PHONE('d1', { speedKmph: null }))).toBe('parked');
    expect(unitMotionOf(PHONE('d1', { ageSec: 16 * 60 }))).toBe('not_reporting');
    expect(unitMotionOf(PHONE('d1', { stale: true, motion: 'moving' }))).toBe('not_reporting');
  });
  it('leaves a box’s own verdict alone, and a quiet box is "No signal"', () => {
    expect(unitMotionOf(BOX('A', { motion: 'idling' }))).toBe('idling');
    expect(unitMotionOf(BOX('A', { stale: true }))).toBe('not_reporting');
    expect(unitMotion(BOX('A', { motion: 'parked' }))).toBe('parked');
  });
});

describe('labels', () => {
  it('names a unit by its plate, else its driver, with whose phone it is', () => {
    expect(unitTitle(PHONE('d1'))).toBe('SMT181');
    expect(unitTitle(PHONE('d1', { registration: null }))).toBe('Edwin Xaviour');
    expect(unitTitle(PHONE('d1', { registration: null, driverName: null }))).toBe('Driver mobile');
    expect(unitSubtitle(PHONE('d1'))).toBe('Edwin Xaviour · +91 98480 12345');
    expect(unitSubtitle(BOX('A'))).toBeNull();
    expect(unitSourceName(PHONE('d1'))).toBe('Driver mobile');
    expect(unitSourceName(BOX('A'))).toBe('WheelsEye');
    expect(providerName('LOCONAV')).toBe('Loconav');
    expect(unitMotionLabel(PHONE('d1', { stale: true }))).toBe('Driver mobile not reporting');
    expect(unitMotionLabel(BOX('A', { stale: true }))).toBe('GPS unit not reporting');
  });
  it('says accuracy, battery and heading the office can read at a glance', () => {
    expect(accuracyText(12.4)).toBe('±12 m');
    expect(accuracyText(1530)).toBe('±1.5 km');
    expect(accuracyText(null)).toBeNull();
    expect(batteryText(62)).toBe('62%');
    expect(batteryText(0.41)).toBe('41%');
    expect(batteryText({ level: 18, charging: true })).toBe('18% · charging');
    expect(batteryText(null)).toBeNull();
    expect(headingText(45)).toBe('NE 45°');
    expect(headingText(359.6)).toBe('N 0°');
    expect(headingText(null)).toBeNull();
  });
});

describe('filters, counts and search', () => {
  const devices = [
    BOX('SMT181'),
    BOX('AP31TE6165', { motion: 'parked' }),
    PHONE('d1'),
    PHONE('d2', { registration: null, driverName: 'Ravi Kumar', driverMobile: '9000011111', stale: true }),
  ];

  it('offers All · WheelsEye · Driver mobile, with counts', () => {
    expect(SOURCE_FILTERS.map(f => f.label)).toEqual(['All', 'WheelsEye', 'Driver mobile']);
    expect(sourceCounts(devices)).toEqual({ all: 4, tracker: 2, phone: 2 });
  });

  it('files a stale phone under No signal, and narrows by source', () => {
    expect(unitCounts(devices)).toEqual({
      all: 4,
      moving: 2,
      idling: 0,
      parked: 1,
      not_reporting: 1,
    });
    expect(devices.filter(d => unitMatches(d, 'all', '', 'phone')).map(unitIdOf)).toEqual([
      'phone:d1',
      'phone:d2',
    ]);
    expect(devices.filter(d => unitMatches(d, 'not_reporting', '', 'phone')).map(unitIdOf)).toEqual([
      'phone:d2',
    ]);
    expect(devices.filter(d => unitMatches(d, 'moving', '', 'tracker')).map(unitIdOf)).toEqual([
      'tracker:SMT181',
    ]);
  });

  it('finds a unit by plate, driver name or mobile number', () => {
    const ids = (q: string) => devices.filter(d => unitMatches(d, 'all', q)).map(unitIdOf);
    expect(ids('smt 181')).toEqual(['tracker:SMT181', 'phone:d1']);
    expect(ids('edwin')).toEqual(['phone:d1']);
    expect(ids('98480')).toEqual(['phone:d1']);
    expect(ids('ravi')).toEqual(['phone:d2']);
  });

  it('pairs a lorry’s box with the phone(s) on it, the box first', () => {
    expect(twinUnits(devices, devices[0])).toEqual([devices[2]]);
    expect(twinUnits(devices, devices[2])).toEqual([devices[0]]);
    expect(twinUnits(devices, devices[1])).toEqual([]);
    expect(twinUnits(devices, devices[3])).toEqual([]);
    expect(switchLabel(devices[2], [devices[2]])).toBe('Switch to Driver mobile');
    expect(switchLabel(devices[0], [devices[0]])).toBe('Switch to WheelsEye');
    // Two drivers' phones on one lorry: each by its driver.
    const second = PHONE('d3', { driverName: 'Arun' });
    const crowd = [...devices, second];
    expect(twinUnits(crowd, devices[0])).toEqual([devices[2], second]);
    expect(twinUnits(crowd, second)).toEqual([devices[0], devices[2]]);
    expect(twinUnits(crowd, devices[0]).map(t => switchLabel(t, twinUnits(crowd, devices[0])))).toEqual([
      'Switch to Driver mobile · Edwin Xaviour',
      'Switch to Driver mobile · Arun',
    ]);
  });

  it('counts the header phones and boxes alike', () => {
    expect(unitsSummary(devices)).toEqual({
      total: 4,
      moving: 2,
      idling: 0,
      parked: 1,
      notReporting: 1,
    });
    // A bare plate (an older caller) is that lorry's box, not its phone.
    expect(findUnit(devices, 'SMT181')).toBe(devices[0]);
    expect(findUnit(devices, 'phone:d1')).toBe(devices[2]);
  });
});

describe('the replay’s units', () => {
  it('asks the trails for every unit, or one alone', () => {
    expect(unitTrailsParams(null)).toEqual({ phones: '1' });
    expect(unitTrailsParams('tracker:SMT181')).toEqual({ registration: 'SMT181' });
    expect(unitTrailsParams('phone:d1')).toEqual({ units: 'phone:d1' });
    expect(openingUnit({ plate: 'SMT181' })).toBe('tracker:SMT181');
    expect(openingUnit({ unit: 'phone:d1', plate: 'SMT181' })).toBe('phone:d1');
    expect(openingUnit(undefined)).toBeNull();
  });

  it('lists the picker’s units once each — a lorry’s box before its phone — and finds them by any of their names', () => {
    const options = unitOptions(
      [
        [PHONE('d1'), BOX('SMT181'), BOX('AP31TE6165')].map(unitOptionOf),
        [unitOptionOf(BOX('SMT181'))],
        [unitOptionOf(PHONE('d2', { registration: null, driverName: 'Ravi Kumar', driverMobile: '9000011111' }))],
      ],
      'phone:d7',
    );
    expect(options.map(o => o.id)).toEqual([
      'tracker:AP31TE6165',
      'tracker:SMT181',
      'phone:d1',
      'phone:d7',
      'phone:d2',
    ]);
    expect(options.find(o => o.id === 'phone:d1')?.subtitle).toBe(
      'Driver mobile · Edwin Xaviour · +91 98480 12345',
    );
    expect(matchUnits(options, '181').map(o => o.id)).toEqual(['tracker:SMT181', 'phone:d1']);
    expect(matchUnits(options, 'ravi').map(o => o.id)).toEqual(['phone:d2']);
    expect(matchUnits(options, '90000').map(o => o.id)).toEqual(['phone:d2']);
    expect(unitOptionName(options.find(o => o.id === 'phone:d1'))).toBe('SMT181 · Driver mobile');
    expect(unitFileTag(options.find(o => o.id === 'phone:d2'), 'phone:d2')).toBe('phone-Ravi-Kumar');
    expect(unitFileTag(options.find(o => o.id === 'tracker:SMT181'), 'tracker:SMT181')).toBe('SMT181');
  });
});

/* ================================================================ search */

describe('search — vehicle numbers, drivers and mobiles (searchNormalise)', () => {
  it('squashes a plate to upper-case letters and digits', () => {
    expect(squash('ap 31 te-6165')).toBe('AP31TE6165');
    expect(squash(' AP-31-TE 6165 ')).toBe('AP31TE6165');
    expect(squash(null)).toBe('');
  });

  it('finds a plate by any part — the last four digits too — ignoring spaces, hyphens and case', () => {
    expect(plateMatches('AP31TE6165', '6165')).toBe(true);
    expect(plateMatches('AP 31 TE-6165', 'te6165')).toBe(true);
    expect(plateMatches('AP31TE6165', 'ap31 te-61')).toBe(true);
    expect(plateMatches('AP31TE6165', '6166')).toBe(false);
    expect(plateMatches('AP31TE6165', '  ')).toBe(false);
  });

  it('finds a mobile by four or more digits, +91 stripped from both sides', () => {
    expect(mobileDigits('+91 98480 12345')).toBe('9848012345');
    expect(mobileDigits('919848012345')).toBe('9848012345');
    expect(mobileDigits('09848012345')).toBe('9848012345');
    expect(mobileMatches('+919848012345', '9848')).toBe(true);
    expect(mobileMatches('+919848012345', '+91 98480')).toBe(true);
    expect(mobileMatches('+919848012345', '98480-12345')).toBe(true);
    // Three digits are not enough; and "91" alone is the country code, not the number.
    expect(mobileMatches('+919848012345', '984')).toBe(false);
    expect(mobileMatches('+919848012345', '+91')).toBe(false);
    // Words with digits in them are a plate, not a phone number.
    expect(mobileMatches('+919848012345', 'ap 9848')).toBe(false);
  });

  it('finds a driver by any part of the name, case and spaces ignored', () => {
    expect(nameMatches('EDWIN XAVIOUR', 'edwin  x')).toBe(true);
    expect(nameMatches('Edwin Xaviour', 'xav')).toBe(true);
    expect(nameMatches('Edwin Xaviour', '6165')).toBe(false);
  });

  it('marks the matched digits in the plate as written', () => {
    expect(matchRange('AP31TE6165', '6165')).toEqual([6, 10]);
    expect(matchRange('AP 31 TE-6165', 'te6165')).toEqual([6, 13]);
    expect(highlightParts('AP31TE6165', '6165')).toEqual([
      { text: 'AP31TE', hit: false },
      { text: '6165', hit: true },
    ]);
    expect(highlightParts('AP 31 TE-6165', '31 te')).toEqual([
      { text: 'AP ', hit: false },
      { text: '31 TE', hit: true },
      { text: '-6165', hit: false },
    ]);
    expect(highlightParts('AP31TE6165', '')).toEqual([{ text: 'AP31TE6165', hit: false }]);
    expect(highlightParts('AP31TE6165', '9999')).toEqual([{ text: 'AP31TE6165', hit: false }]);
  });

  it('the last four digits find a lorry’s WheelsEye unit and its driver’s phone', () => {
    const units = [
      BOX('AP31TE6165'),
      PHONE('d5', { registration: 'AP31TE6165', driverName: 'Manoj Kumar', driverMobile: '+918765144322' }),
      BOX('TS09UB8801'),
      PHONE('d1'),
    ];
    const ids = (q: string) => units.filter(u => unitMatchesQuery(u, q)).map(unitIdOf);
    expect(ids('6165')).toEqual(['tracker:AP31TE6165', 'phone:d5']);
    expect(ids('ap31-te 6165')).toEqual(['tracker:AP31TE6165', 'phone:d5']);
    expect(ids('manoj')).toEqual(['phone:d5']);
    expect(ids('87651')).toEqual(['phone:d5']);
    expect(ids('+91 87651')).toEqual(['phone:d5']);
    expect(ids('876')).toEqual([]);
    // The phone line is lit only when the name or the mobile is what matched.
    expect(subtitleQuery(units[1], '6165')).toBe('');
    expect(subtitleQuery(units[1], 'manoj')).toBe('manoj');
    expect(subtitleQuery(units[1], '+91 87651')).toBe('87651');
    const options = [...units].map(unitOptionOf);
    expect(matchUnits(options, '6165').map(o => o.id)).toEqual(['tracker:AP31TE6165', 'phone:d5']);
    expect(matchUnits(options, '9848').map(o => o.id)).toEqual(['phone:d1']);
  });

  it('the replay’s list finds a phone by its driver’s mobile, and not by three digits', () => {
    const rows = [
      { v: { registration: 'AP31TE6165', driverName: null, driverMobile: null }, pos: null },
      { v: { registration: 'AP31TE6165', driverName: 'Manoj Kumar', driverMobile: '+918765144322' }, pos: null },
    ];
    expect(filterReplayRows(rows, '6165')).toHaveLength(2);
    expect(filterReplayRows(rows, '+91 8765')).toEqual([rows[1]]);
    expect(filterReplayRows(rows, '876')).toEqual([]);
  });
});

/* ================================================================ the views */

let vm: TrackingViewModel;
const mapRef = { current: { fitTo: jest.fn(), focusOn: jest.fn(), zoomBy: jest.fn() } };
const setSnap = jest.fn();
const navigation = { navigate: jest.fn(), push: jest.fn() };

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
const ReplayProbe: React.FC<{ unit?: string }> = ({ unit }) => {
  vm = useReplayView(
    { active: true, mapRef, setSnap, navigation: navigation as never },
    unit ? { unit } : undefined,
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

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (probe: React.ReactElement) => {
  await act(async () => {
    mounted = TestRenderer.create(probe);
  });
  await flush();
  return mounted!.root;
};

const ist = (time: string) => {
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  return new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();
};
const HISTORY = {
  registration: 'SMT181',
  day: '2026-10-07',
  live: true,
  summary: { km: 20, runningMinutes: 60, stops: 1, stoppedMinutes: 20 },
  segments: [
    {
      kind: 'stop',
      number: 1,
      startedAt: ist('00:10'),
      endedAt: ist('00:30'),
      minutes: 20,
      lat: 17.7,
      lng: 83.2,
      place: 'Gajuwaka',
      ongoing: false,
    },
  ],
  stops: [
    {
      kind: 'stop',
      number: 1,
      startedAt: ist('00:10'),
      endedAt: ist('00:30'),
      minutes: 20,
      lat: 17.7,
      lng: 83.2,
      place: 'Gajuwaka',
      ongoing: false,
    },
  ],
  path: [
    { lat: 17.6, lng: 83.1 },
    { lat: 17.7, lng: 83.2 },
  ],
  breaks: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSheet.props = null;
  mockArea.mockResolvedValue('Gajuwaka, Visakhapatnam');
  mockTrail.mockResolvedValue({
    registration: 'SMT181',
    points: [],
    stops: [],
    distanceKm: 0,
    movingMinutes: 0,
    maxSpeedKmph: 0,
  });
  mockHistoryUnit.mockResolvedValue(HISTORY);
  mockHistoryPhone.mockResolvedValue(HISTORY);
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

describe('GPS units — drivers’ phones beside the WheelsEye boxes', () => {
  beforeEach(() => {
    mockTrackers.mockResolvedValue({
      configured: true,
      history: true,
      summary: { total: 2, moving: 1, idling: 0, parked: 1, notReporting: 0 },
      devices: [
        BOX('SMT181'),
        BOX('AP31TE6165', { motion: 'parked' }),
        PHONE('d1'),
        PHONE('d2', {
          registration: null,
          driverName: 'Ravi Kumar',
          driverMobile: '9000011111',
          stale: true,
          lastSeenAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
          ageSec: 3 * 3600,
        }),
      ],
      unmatched: [],
      untracked: [],
    });
  });

  it('asks for the phones and lists both units of a lorry, each keyed by its unit id', async () => {
    const root = await render(<UnitsProbe />);
    expect(mockTrackers).toHaveBeenCalledWith({ phones: true });
    expect(vm.markers.map(m => m.id)).toEqual([
      'tracker:SMT181',
      'tracker:AP31TE6165',
      'phone:d1',
      'phone:d2',
    ]);
    const phone = vm.markers.find(m => m.id === 'phone:d1')!;
    expect(phone).toMatchObject({ registration: 'SMT181', source: 'app', tone: 'moving' });
    // A quiet phone: grey at its last spot, still wearing the handset badge.
    const quiet = vm.markers.find(m => m.id === 'phone:d2')!;
    expect(quiet).toMatchObject({ registration: 'Ravi Kumar', source: 'app', tone: 'no_signal', heading: 0 });
    expect(quiet.note).toMatch(/^No signal · last seen /);
    expect(vm.markers.find(m => m.id === 'tracker:SMT181')?.source).toBe('tracker');

    // The cards: the source badge, whose phone, accuracy and battery.
    expect(saysPart(root, 'Driver mobile')).toBe(true);
    expect(saysPart(root, 'WheelsEye')).toBe(true);
    expect(saysPart(root, 'Edwin Xaviour · +91 98480 12345')).toBe(true);
    expect(saysPart(root, '±12 m')).toBe(true);
    expect(saysPart(root, 'battery 62%')).toBe(true);
    expect(saysPart(root, '· Driver mobile')).toBe(true);
    // The header counts phones too.
    expect(vm.subtitle).toBe('4 units · 2 moving · 1 not reporting');
  });

  it('filters by source, with counts, and the motion chips count within it', async () => {
    const root = await render(<UnitsProbe />);
    expect(
      root.findAll(n => n.props.accessibilityLabel === 'Driver mobile, 2' && typeof n.props.onPress === 'function')
        .length,
    ).toBeGreaterThan(0);
    await press(root, 'Driver mobile, 2');
    expect(vm.markers.map(m => m.id)).toEqual(['phone:d1', 'phone:d2']);
    expect(
      root.findAll(n => n.props.accessibilityLabel === 'No signal, 1' && typeof n.props.onPress === 'function')
        .length,
    ).toBeGreaterThan(0);
    await press(root, 'WheelsEye, 2');
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:SMT181', 'tracker:AP31TE6165']);
  });

  it('finds both units of a lorry by its last four digits, the digits lit up in the plate', async () => {
    const root = await render(<UnitsProbe />);
    const field = root.findAll(n => n.type === TextInput)[0];
    expect(field.props.placeholder).toBe('Search plate, driver or mobile');
    await act(async () => field.props.onChangeText('3181'));
    // SMT181 is no match for 3181…
    expect(vm.markers).toEqual([]);
    await act(async () => field.props.onChangeText('T181'));
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:SMT181', 'phone:d1']);
    const hits = root.findAll(n => n.type === Text && n.props.testID === 'search-hit');
    expect(hits.map(n => n.props.children)).toEqual(['T181', 'T181']);
    // A driver by mobile digits (+91 stripped), and the match lit in the phone line.
    await act(async () => field.props.onChangeText('+91 98480'));
    expect(vm.markers.map(m => m.id)).toEqual(['phone:d1']);
    expect(
      root.findAll(n => n.type === Text && n.props.testID === 'search-hit').map(n => n.props.children),
    ).toEqual(['98480']);
  });

  it('picks a phone: its own trail and route history, the phone card, Switch to WheelsEye, Play route', async () => {
    const root = await render(<UnitsProbe />);
    await act(async () => vm.onSelectMarker('phone:d1'));
    await flush();

    expect(vm.selectedId).toBe('phone:d1');
    expect(vm.markers.map(m => m.id)).toEqual(['phone:d1']);
    expect(mockTrail).toHaveBeenCalledWith('phone:d1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(mockHistoryPhone).toHaveBeenCalledWith('d1', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(mockHistoryUnit).not.toHaveBeenCalled();
    expect(saysPart(root, 'Route history · SMT181 · Driver mobile')).toBe(true);
    // The phone's route history is the completed line — no trip, nothing to complete.
    expect(vm.twoTone).toEqual({
      completed: [
        { latitude: 17.6, longitude: 83.1 },
        { latitude: 17.7, longitude: 83.2 },
      ],
      toComplete: [],
    });

    // The phone's card: no ignition — heading, accuracy and battery instead.
    expect(saysPart(root, 'HEADING')).toBe(true);
    expect(saysPart(root, 'NE 45°')).toBe(true);
    expect(saysPart(root, 'ACCURACY')).toBe(true);
    expect(saysPart(root, 'BATTERY')).toBe(true);
    expect(saysPart(root, 'IGNITION')).toBe(false);

    // "Play route" opens the replay on this phone's day.
    await press(root, 'Play route');
    expect(navigation.push).toHaveBeenCalledWith(
      'LiveFleetMap',
      expect.objectContaining({ view: 'replay', unit: 'phone:d1' }),
    );

    // The lorry also has a WheelsEye box: switch to it.
    await press(root, 'Switch to WheelsEye');
    await flush();
    expect(vm.selectedId).toBe('tracker:SMT181');
    expect(mockHistoryUnit).toHaveBeenCalledWith('SMT181', expect.any(String));
    expect(saysPart(root, 'IGNITION')).toBe(true);
    await press(root, 'Switch to Driver mobile');
    expect(vm.selectedId).toBe('phone:d1');
  });
});

describe('Fleet replay — drivers’ phones', () => {
  const T0 = Date.parse('2026-10-05T04:00:00Z');
  const point = (lat: number, minute: number) => ({
    lat,
    lng: 83.2,
    at: new Date(T0 + minute * 60_000).toISOString(),
    speedKmph: 30,
    motion: 'moving',
    place: 'Gajuwaka',
  });
  const trail = (over: Record<string, unknown>) => ({
    points: [point(17.6, 0), point(17.61, 30), point(17.62, 60)],
    distanceKm: 10,
    movingMinutes: 60,
    maxSpeedKmph: 40,
    stops: [],
    ...over,
  });
  const TRAILS = {
    from: new Date(T0).toISOString(),
    to: new Date(T0 + 60 * 60_000).toISOString(),
    minutes: 60,
    vehicles: [
      trail({ registration: 'SMT181', kind: 'tracker', unitId: 'tracker:SMT181' }),
      trail({
        registration: 'SMT181',
        kind: 'phone',
        unitId: 'phone:d1',
        driverId: 'd1',
        driverName: 'Edwin Xaviour',
        driverMobile: '+91 98480 12345',
      }),
    ],
  };

  beforeEach(() => {
    mockTrails.mockResolvedValue(TRAILS);
    mockTrackers.mockResolvedValue({
      devices: [BOX('SMT181'), PHONE('d1'), PHONE('d2', { registration: null, driverName: 'Ravi Kumar' })],
    });
  });

  it('replays a lorry’s box and its driver’s phone as two units, and finds phones in the picker', async () => {
    const root = await render(<ReplayProbe />);
    expect(mockTrails).toHaveBeenCalledWith({ minutes: '60', phones: '1' });
    expect(mockTrackers).toHaveBeenCalledWith({ phones: true });
    expect(vm.markers.map(m => m.id)).toEqual(['tracker:SMT181', 'phone:d1']);
    expect(vm.markers.map(m => m.source)).toEqual(['tracker', 'app']);
    expect(vm.paths?.map(p => p.id)).toEqual(['tracker:SMT181:1h|all', 'phone:d1:1h|all']);
    expect(saysPart(root, 'Edwin Xaviour · +91 98480 12345')).toBe(true);

    // The phone alone, from the map.
    await act(async () => vm.onSelectMarker('phone:d1'));
    expect(vm.markers.map(m => m.id)).toEqual(['phone:d1']);
    expect(saysPart(root, 'Showing SMT181 · Driver mobile only')).toBe(true);

    // The picker holds every unit, phones by plate or driver.
    await press(root, 'All lorries. Search a plate, driver or mobile');
    const sheet = mockSheet.props!;
    expect(sheet.units.map((u: { id: string }) => u.id)).toEqual([
      'tracker:SMT181',
      'phone:d1',
      'phone:d2',
    ]);
    mockTrails.mockResolvedValue({ ...TRAILS, vehicles: [TRAILS.vehicles[1]] });
    await act(async () => sheet.onPick('phone:d1'));
    await flush();
    expect(mockTrails).toHaveBeenLastCalledWith({ minutes: '60', units: 'phone:d1' });
    expect(vm.subtitle).toBe('SMT181 · Driver mobile · Last hour');
  });

  it('opens on a phone’s day from its "Play route"', async () => {
    mockTrails.mockResolvedValue({ ...TRAILS, vehicles: [TRAILS.vehicles[1]] });
    await render(<ReplayProbe unit="phone:d1" />);
    expect(mockTrails.mock.calls[0][0]).toMatchObject({ units: 'phone:d1' });
  });
});
