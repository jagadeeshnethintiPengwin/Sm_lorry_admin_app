/**
 * Lorries whose feed has gone quiet stay on the office maps — the web panel's
 * rule, word for word. A stale row keeps its last known position: drawn in the
 * "No signal" grey, facing north, with the clock badge and "No signal · last
 * seen 20:09" under it; its card says "No signal since 20:09 · Driver mobile";
 * the No signal chip counts it; and the trip screens say "Driver's phone last
 * reported at 20:09 — ask the driver to open the SMT Driver app". A row that
 * has never reported stays listed as "No position yet", with no pin.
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
jest.mock('react-native-maps', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const Marker = ({ children, ...props }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, { testID: 'marker', ...props }, children);
  return { __esModule: true, default: RN.View, Marker };
});
jest.mock('react-native-svg', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const Box = ({ children }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, null, children);
  return { __esModule: true, default: Box, Svg: Box, Circle: Box, Path: Box, Rect: Box, G: Box };
});

import React from 'react';
import { Text, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { TruckMarker } from '../src/components/map/TruckMarker';
import type { LiveTrip } from '../src/services/fleet.service';
import { toTripRow, useTripsView } from '../src/screens/tracking/TripsView';
import { useUnitsView } from '../src/screens/tracking/UnitsView';
import { unitCounts, unitMatches } from '../src/screens/tracking/helpers';
import type { TrackerDevice } from '../src/screens/tracking/types';
import type { TrackingViewModel } from '../src/screens/tracking/viewModel';
import {
  FLEET_TONE,
  MOTION_COLOURS,
  bucketOf,
  feedName,
  lastSeenClock,
  noSignalNote,
  noSignalSince,
  pillOf,
  quietFeedLine,
  signalOf,
  toneOf,
  trackingFixOf,
  truckOf,
} from '../src/utils/liveFleet';
import { truckColourOfTone } from '../src/utils/mapGraphics';

/* ---------------------------------------------------------------- data */

/** An instant given as India time — `ist('20:09', '2026-10-06')`. */
const ist = (time: string, day: string) =>
  new Date(Date.parse(`${day}T${time}:00Z`) - 330 * 60_000).toISOString();
/** 7 Oct 2026, 15:30 IST — "today" for the clock tests. */
const NOW = Date.parse(ist('15:30', '2026-10-07'));
const GREY = '#6b7280';

/** SMT170 as the contract sends it: its phone last reported yesterday evening. */
const SMT170: LiveTrip = {
  tripId: 't170',
  vehicleId: 'v170',
  reference: 'SMT170',
  status: 'IN_TRANSIT',
  registration: 'KA51AJ3403',
  driver: 'Manjunath',
  location: { lat: 15.35, lng: 75.14 },
  lastPingAt: ist('20:00', '2026-10-06'),
  lastSeenAt: ist('20:00', '2026-10-06'),
  stale: true,
  source: 'app',
};
const LIVE_ROW: LiveTrip = {
  tripId: 't181',
  reference: 'SMT181',
  status: 'IN_TRANSIT',
  registration: 'KA01AU4799',
  driver: 'Ravi',
  location: { lat: 14.71, lng: 79.99 },
  lastPingAt: new Date().toISOString(),
  lastSeenAt: new Date().toISOString(),
  stale: false,
  source: 'app',
};
/** Never reported: listed, not drawn. */
const NEVER: LiveTrip = {
  tripId: 't182',
  reference: 'SMT182',
  status: 'SCHEDULED',
  registration: 'KA51AK6044',
  driver: 'Suresh',
  location: null,
  lastPingAt: null,
  lastSeenAt: null,
  stale: true,
  source: 'last-known',
};

/* ---------------------------------------------------------------- rules */

describe('when it was last heard from', () => {
  it('reads India time: today, yesterday, a date, another year', () => {
    expect(lastSeenClock(ist('20:09', '2026-10-07'), NOW)).toBe('20:09');
    expect(lastSeenClock(ist('09:05', '2026-10-07'), NOW)).toBe('09:05');
    expect(lastSeenClock(ist('20:09', '2026-10-06'), NOW)).toBe('yesterday 20:09');
    // Just past midnight IST is still "yesterday" for a fix at 23:58.
    expect(lastSeenClock(ist('23:58', '2026-10-06'), Date.parse(ist('00:10', '2026-10-07')))).toBe(
      'yesterday 23:58',
    );
    expect(lastSeenClock(ist('20:09', '2026-10-05'), NOW)).toBe('5 Oct, 20:09');
    expect(lastSeenClock(ist('07:00', '2025-12-31'), NOW)).toBe('31 Dec 2025, 07:00');
    expect(lastSeenClock(null, NOW)).toBeNull();
    expect(lastSeenClock('not a date', NOW)).toBeNull();
  });

  it('words the label, the card line and the trip screens the same as the web panel', () => {
    const at = ist('20:09', '2026-10-07');
    expect(noSignalNote(at, NOW)).toBe('No signal · last seen 20:09');
    expect(noSignalNote(null, NOW)).toBe('No signal');
    expect(noSignalSince(ist('20:09', '2026-10-06'), NOW)).toBe('No signal since yesterday 20:09');
    expect(noSignalSince(null, NOW)).toBe('No position yet');
    expect(quietFeedLine('app', at, NOW)).toBe(
      'Driver’s phone last reported at 20:09 — ask the driver to open the SMT Driver app',
    );
    expect(quietFeedLine('tracker', at, NOW)).toBe(
      'The lorry’s GPS unit last reported at 20:09 — ask the driver to open the SMT Driver app',
    );
    expect(quietFeedLine('app', null, NOW)).toBe(
      'Driver’s phone has not reported yet — ask the driver to open the SMT Driver app',
    );
    expect(feedName('app')).toBe('Driver mobile');
    expect(feedName('last-known')).toBe('Driver mobile');
    expect(feedName('tracker')).toBe('GPS unit');
    expect(feedName(null)).toBeNull();
  });
});

describe('a row whose feed went quiet', () => {
  it('is stale by the server’s word, and kept — never dropped', () => {
    expect(signalOf(SMT170)).toBe('stale');
    expect(signalOf(LIVE_ROW)).toBe('live');
    expect(signalOf(NEVER)).toBe('none');
    // A server before the contract dropped the point but kept the ping time.
    expect(signalOf({ location: null, lastPingAt: ist('20:00', '2026-10-06') })).toBe('stale');
    // …and only sent a point while it trusted it.
    expect(signalOf({ location: { lat: 17.4, lng: 78.5 }, lastPingAt: ist('20:00', '2026-10-06') })).toBe(
      'live',
    );
  });

  it('reads as No signal — grey, and caught by the No signal chip', () => {
    const tone = toneOf(SMT170, NOW);
    expect(tone).toBe('no_signal');
    expect(FLEET_TONE[tone].color).toBe(GREY);
    expect(bucketOf(SMT170, tone)).toBe('no_signal');
    expect(pillOf(SMT170, tone)).toEqual({ label: 'NO SIGNAL', kind: 'no_signal' });
    // A tracker that last said "moving" is not moving once it is stale.
    const box = { ...SMT170, source: 'tracker' as const, motion: 'moving' as const, heading: 90 };
    expect(toneOf(box, NOW)).toBe('no_signal');
    expect(bucketOf(NEVER, toneOf(NEVER, NOW))).toBe('no_signal');
  });

  it('draws the truck grey, facing north, with the clock badge on a detail map', () => {
    expect(truckOf({ ...SMT170, motion: 'moving', heading: 135 }, NOW)).toEqual({
      tone: 'no_signal',
      heading: 0,
      source: 'last-known',
    });
    expect(truckColourOfTone('no_signal', 'last-known')).toBe(MOTION_COLOURS.not_reporting.colour);
    expect(MOTION_COLOURS.not_reporting.colour).toBe(GREY);
  });

  it('becomes a card that says since when and which feed, and a truck label', () => {
    const row = toTripRow(SMT170, NOW);
    expect(row.signal).toBe('stale');
    expect(row.position).toEqual({ latitude: 15.35, longitude: 75.14 });
    expect(row.quietLine).toBe('No signal since yesterday 20:00 · Driver mobile');
    expect(row.note).toBe('No signal · last seen yesterday 20:00');

    const box = toTripRow({ ...SMT170, source: 'tracker' }, NOW);
    expect(box.quietLine).toBe('No signal since yesterday 20:00 · GPS unit');

    const never = toTripRow(NEVER, NOW);
    expect(never.position).toBeNull();
    expect(never.quietLine).toBe('No position yet');
    expect(never.note).toBeNull();

    const live = toTripRow(LIVE_ROW, NOW);
    expect(live.quietLine).toBeNull();
    expect(live.note).toBeNull();
  });
});

describe('the trip tracking read', () => {
  it('keeps the last known spot in either shape, and says whether it is live', () => {
    const at = ist('20:00', '2026-10-06');
    // The contract: the position stays, flagged stale.
    expect(
      trackingFixOf({
        location: { lat: 15.35, lng: 75.14, recordedAt: at, source: 'app' },
        lastSeenAt: at,
        stale: true,
      }),
    ).toEqual({
      fix: { lat: 15.35, lng: 75.14, recordedAt: at, source: 'app' },
      at,
      source: 'app',
      signal: 'stale',
    });
    // An older server: `location` null, the point under `lastSeen`.
    expect(
      trackingFixOf({ location: null, lastSeen: { lat: 15.35, lng: 75.14, recordedAt: at, source: 'app' } }),
    ).toMatchObject({ fix: { lat: 15.35, lng: 75.14 }, at, signal: 'stale' });
    expect(trackingFixOf({ location: null, lastSeen: null })).toMatchObject({ fix: null, signal: 'none' });
    expect(
      trackingFixOf({ location: { lat: 1, lng: 2, recordedAt: at, source: 'tracker' }, stale: false }),
    ).toMatchObject({ signal: 'live', source: 'tracker' });
    expect(trackingFixOf(null).signal).toBe('none');
  });
});

describe('GPS units that went quiet', () => {
  const unit = (over: Partial<TrackerDevice>): TrackerDevice =>
    ({
      registration: 'TN28CZ6374',
      deviceNumber: null,
      location: { lat: 13.2, lng: 80.26 },
      speedKmph: null,
      motion: 'parked',
      basis: 'track',
      movedMetres: null,
      measuredSpeedKmph: null,
      stale: false,
      ageSec: 60,
      heading: 45,
      ignition: false,
      accurate: true,
      reportedAt: new Date().toISOString(),
      firstSeenAt: new Date().toISOString(),
      lastMovedAt: null,
      stoppedForSec: null,
      todayKm: 0,
      vehicleId: null,
      vehicleStatus: null,
      matched: true,
      ...over,
    }) as TrackerDevice;

  it('files a stale unit under No signal, whatever it last said', () => {
    const quiet = unit({ stale: true, motion: 'parked' });
    expect(unitMatches(quiet, 'not_reporting', '')).toBe(true);
    expect(unitMatches(quiet, 'parked', '')).toBe(false);
    expect(unitCounts([quiet, unit({ registration: 'X1' })])).toMatchObject({
      all: 2,
      parked: 1,
      not_reporting: 1,
    });
  });
});

/* ---------------------------------------------------------------- the views */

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

beforeEach(() => {
  jest.clearAllMocks();
  mockTracking.mockResolvedValue({ halts: [] });
  mockRoute.mockResolvedValue(null);
  mockRoad.mockResolvedValue(null);
  mockHistoryTrip.mockResolvedValue(null);
  mockArea.mockResolvedValue('Hubballi, Dharwad');
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

describe('Live Fleet Map — trips on the road', () => {
  it('keeps a quiet lorry on the map, greyed and labelled, and lists the never-placed one', async () => {
    mockLive.mockResolvedValue([LIVE_ROW, SMT170, NEVER]);
    const root = await render(<TripsProbe />);

    // Two drawn (live + stale), the never-placed one listed only.
    expect(vm.markers.map(m => m.id).sort()).toEqual(['t170', 't181']);
    const quiet = vm.markers.find(m => m.id === 't170')!;
    expect(quiet).toMatchObject({
      tone: 'no_signal',
      heading: 0,
      source: 'last-known',
      position: { latitude: 15.35, longitude: 75.14 },
    });
    expect(quiet.note).toBe(noSignalNote(SMT170.lastSeenAt));
    expect(quiet.note).toMatch(/^No signal · last seen /);
    expect(vm.markers.find(m => m.id === 't181')?.note).toBeUndefined();
    // Framed with the stale lorry in it.
    expect(vm.allCoordinates).toContainEqual({ latitude: 15.35, longitude: 75.14 });

    // The list keeps all three, the quiet ones said plainly.
    expect(saysPart(root, 'KA51AJ3403')).toBe(true);
    expect(saysPart(root, 'KA51AK6044')).toBe(true);
    expect(saysPart(root, 'No signal since')).toBe(true);
    expect(saysPart(root, '· Driver mobile')).toBe(true);
    expect(saysPart(root, 'No position yet')).toBe(true);
  });

  it('counts the quiet lorries under the No signal chip, and the chip shows them on the map', async () => {
    mockLive.mockResolvedValue([LIVE_ROW, SMT170, NEVER]);
    const root = await render(<TripsProbe />);
    // The peek's summary: one moving, two with no signal.
    expect(
      root.findAll(n => n.props.accessibilityLabel === '2 No signal').length,
    ).toBeGreaterThan(0);

    // Narrowed to No signal: the stale truck stays drawn.
    const chip = root.findAll(
      n => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'No signal, 2',
    )[0];
    expect(chip).toBeDefined();
    await act(async () => chip.props.onPress());
    await flush();
    expect(vm.markers.map(m => m.id)).toEqual(['t170']);
  });

  it('says on the picked card since when, and who to chase', async () => {
    mockLive.mockResolvedValue([LIVE_ROW, SMT170, NEVER]);
    const root = await render(<TripsProbe />);
    await act(async () => vm.onSelectMarker('t170'));
    await flush();
    expect(vm.selectedId).toBe('t170');
    expect(saysPart(root, 'Last known · Hubballi, Dharwad')).toBe(true);
    expect(saysPart(root, 'Driver’s phone last reported at')).toBe(true);
    expect(saysPart(root, 'ask the driver to open the SMT Driver app')).toBe(true);
  });
});

describe('Live Fleet Map — GPS units', () => {
  it('draws a silent unit grey at its last spot with since when, and says it on its card', async () => {
    const at = new Date(Date.now() - 3 * 3600_000).toISOString();
    mockTrackers.mockResolvedValue({
      configured: true,
      history: true,
      summary: { total: 1, moving: 0, idling: 0, parked: 0, notReporting: 1 },
      devices: [
        {
          registration: 'TN28CZ6374',
          deviceNumber: null,
          location: { lat: 13.2, lng: 80.26 },
          speedKmph: null,
          motion: 'parked',
          basis: 'track',
          movedMetres: null,
          measuredSpeedKmph: null,
          stale: true,
          ageSec: 3 * 3600,
          heading: 45,
          ignition: null,
          accurate: true,
          reportedAt: at,
          lastSeenAt: at,
          firstSeenAt: at,
          lastMovedAt: null,
          stoppedForSec: null,
          todayKm: 0,
          vehicleId: null,
          vehicleStatus: null,
          matched: true,
        },
      ],
      unmatched: [],
      untracked: [],
    });
    mockTrail.mockResolvedValue(null);
    const root = await render(<UnitsProbe />);
    expect(vm.markers).toHaveLength(1);
    expect(vm.markers[0]).toMatchObject({ tone: 'no_signal', heading: 0, source: 'last-known' });
    expect(vm.markers[0].note).toMatch(/^No signal · last seen /);
    expect(saysPart(root, 'No signal since')).toBe(true);
    expect(saysPart(root, '· GPS unit')).toBe(true);
  });
});

describe('the truck marker', () => {
  it('carries the note under the truck, and under the plate when that shows', async () => {
    let tree: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      tree = TestRenderer.create(
        <TruckMarker
          coordinate={{ latitude: 15.35, longitude: 75.14 }}
          colour={GREY}
          heading={0}
          source="last-known"
          plate="KA51AJ3403"
          showPlate={false}
          note="No signal · last seen 20:09"
          mapReady
        />,
      );
    });
    const texts = () =>
      tree!.root.findAll(n => n.type === Text).map(n => textOf(n));
    expect(texts()).toEqual(['No signal · last seen 20:09']);
    // Anchored so the truck, not the box, sits on the fix.
    const marker = tree!.root.findAll(n => n.props.testID === 'marker')[0];
    expect(marker.props.anchor.y).toBeGreaterThan(0);
    expect(marker.props.anchor.y).toBeLessThan(0.5);

    await act(async () => {
      tree!.update(
        <TruckMarker
          coordinate={{ latitude: 15.35, longitude: 75.14 }}
          colour={GREY}
          heading={0}
          source="last-known"
          plate="KA51AJ3403"
          showPlate
          note="No signal · last seen 20:09"
          mapReady
        />,
      );
    });
    expect(texts()).toEqual(['KA51AJ3403', 'No signal · last seen 20:09']);
    // The same box either way, so the anchor does not move.
    expect(tree!.root.findAll(n => n.props.testID === 'marker')[0].props.anchor).toEqual(
      marker.props.anchor,
    );
    act(() => tree!.unmount());
  });
});
