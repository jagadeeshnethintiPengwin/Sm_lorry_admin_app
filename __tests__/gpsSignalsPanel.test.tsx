/**
 * The GPS signals panel — a driver's India-time day (with ‹ › and a picker,
 * never a future day) or a trip's window: the chips, the hour-by-hour strip
 * (tap an hour for its figures), the gaps newest first, the signal log a
 * page at a time with its badges, "View on route history"; the calm "not
 * available yet" for an older server's 404, the error with Try again, a
 * failed re-read keeping the last read, and an empty day keeping its strip
 * and gaps. And the live card's one line, hidden when the read is missing.
 */
const mockDriver = jest.fn();
const mockTrip = jest.fn();
const mockPoll: { task: (() => void) | null } = { task: null };

jest.mock('@services/signals.service', () => ({
  signalsService: {
    driver: (...a: unknown[]) => mockDriver(...a),
    trip: (...a: unknown[]) => mockTrip(...a),
  },
}));
jest.mock('@hooks/useFocusedInterval', () => ({
  useFocusedInterval: (task: () => void) => {
    mockPoll.task = task;
  },
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/inputs/DateField', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return {
    DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
      ReactLib.createElement(RN.Pressable, {
        onPress: () => onChange('2099-01-01'),
        accessibilityLabel: `Day ${value}`,
      }),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { DriverGpsSignals, TripGpsSignals } from '../src/components/fleet/GpsSignalsPanel';
import { LiveSignalLine } from '../src/components/fleet/LiveSignalLine';
import { TONE_COLOURS, istDayStart, istToday } from '../src/utils/gpsSignals';

/* ---------------------------------------------------------------- data */

const ist = (hhmm: string, day = '2026-10-05') => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(istDayStart(day) + (h * 60 + m) * 60_000).toISOString();
};
const point = (at: string, extra = {}) => ({
  at,
  receivedAt: at,
  lat: 17.7,
  lng: 83.2,
  accuracyM: 12,
  speedKph: 42,
  source: 'native',
  ...extra,
});

const SIGNALS = {
  from: ist('00:00'),
  to: ist('23:59'),
  points: [
    point(ist('20:05')),
    point(ist('20:09'), { accuracyM: 240 }),
    point(ist('21:30'), { replay: true, delaySec: 300, source: 'gps' }),
  ],
  heartbeats: [{ at: ist('20:40'), reason: 'gps-off', lastFixAt: ist('20:09') }],
  gaps: [
    {
      from: ist('20:09'),
      to: ist('21:30'),
      minutes: 81,
      fromPoint: { lat: 17.7, lng: 83.2 },
      toPoint: { lat: 17.71, lng: 83.21 },
    },
  ],
  summary: {
    points: 3,
    heartbeats: 1,
    lastSignalAt: ist('21:30'),
    longestGapMinutes: 81,
    coveragePct: 86,
    expectedSlots: 100,
    coveredSlots: 86,
  },
};

const missing = () =>
  Object.assign(new Error('Cannot GET /api/admin/v1/drivers/d1/signals'), { status: 404 });

/* ---------------------------------------------------------------- helpers */

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const texts = (root: ReactTestInstance) =>
  root.findAll(node => node.type === Text).map(textOf);
const says = (root: ReactTestInstance, words: string) => texts(root).includes(words);
const saysPart = (root: ReactTestInstance, words: string) =>
  texts(root).some(text => text.includes(words));
const pressables = (root: ReactTestInstance, label: string | RegExp) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      typeof node.props.accessibilityLabel === 'string' &&
      (typeof label === 'string'
        ? node.props.accessibilityLabel === label
        : label.test(node.props.accessibilityLabel)),
  );
const press = async (root: ReactTestInstance, label: string | RegExp) => {
  const nodes = pressables(root, label);
  if (!nodes.length) {
    throw new Error(`Nothing to press: ${label}`);
  }
  await act(async () => {
    nodes[0].props.onPress();
  });
};

let mounted: TestRenderer.ReactTestRenderer | null = null;
const render = async (element: React.ReactElement) => {
  await act(async () => {
    mounted = TestRenderer.create(element);
  });
  return mounted!.root;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPoll.task = null;
  mockDriver.mockResolvedValue(SIGNALS);
  mockTrip.mockResolvedValue(SIGNALS);
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
});

/* ---------------------------------------------------------------- tests */

describe('GPS signals — a driver’s day', () => {
  it("reads today and lays out the chips, the strip, the gaps and the log", async () => {
    const root = await render(<DriverGpsSignals driverId="d1" sending={false} />);
    expect(mockDriver).toHaveBeenCalledWith('d1', istToday());
    expect(says(root, 'GPS SIGNALS')).toBe(true);
    for (const chip of ['Points 3', 'Heartbeats 1', 'Longest gap 1 h 21 min', '5-min coverage 86%']) {
      expect(says(root, chip)).toBe(true);
    }
    expect(saysPart(root, 'Last signal ')).toBe(true);
    // 24 hours, each tappable for its figures.
    const hours = pressables(root, /^\d\d:00–\d\d:00 · /);
    expect(hours).toHaveLength(24);
    await act(async () => hours[0].props.onPress());
    expect(says(root, hours[0].props.accessibilityLabel)).toBe(true);
    // The gaps, and the log newest first with its badges.
    expect(says(root, 'GAPS (1)')).toBe(true);
    expect(says(root, 'No signal 20:09 → 21:30 · 1 h 21 min')).toBe(true);
    const times = texts(root).filter(text => /^\d\d:\d\d:\d\d$/.test(text));
    expect(times).toEqual(['21:30:00', '20:40:00', '20:09:00', '20:05:00']);
    expect(says(root, 'Replayed')).toBe(true);
    expect(says(root, 'Late')).toBe(true);
    expect(says(root, 'Heartbeat')).toBe(true);
    expect(says(root, 'Phone alive · GPS switched off · last fix 20:09')).toBe(true);
    expect(says(root, 'GPS unit')).toBe(true);
    expect(says(root, 'Phone service')).toBe(true);
    expect(says(root, 'Accuracy ±240 m · Speed 42 km/h · Delay 0 s')).toBe(true);
    expect(says(root, '4 entries')).toBe(true);
  });

  it('steps a day back, never forward past today, and opens that day’s route history', async () => {
    const onOpenHistory = jest.fn();
    const today = istToday();
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);
    const root = await render(
      <DriverGpsSignals driverId="d1" sending onOpenHistory={onOpenHistory} />,
    );
    expect(pressables(root, 'Next day')[0].props.disabled).toBe(true);
    expect(pressables(root, 'Today')).toHaveLength(0);

    await press(root, 'Previous day');
    expect(mockDriver).toHaveBeenLastCalledWith('d1', yesterday);
    expect(pressables(root, 'Today')).toHaveLength(1);
    await press(root, 'View on route history');
    expect(onOpenHistory).toHaveBeenCalledWith(yesterday);

    // A future day picked comes back to today.
    await press(root, `Day ${yesterday}`);
    expect(mockDriver).toHaveBeenLastCalledWith('d1', today);
  });

  it('pages the log fifty rows at a time', async () => {
    const many = Array.from({ length: 120 }, (_, i) =>
      point(new Date(Date.parse(ist('08:00')) + i * 60_000).toISOString()),
    );
    mockDriver.mockResolvedValue({ ...SIGNALS, points: many, heartbeats: [], summary: undefined });
    const root = await render(<DriverGpsSignals driverId="d1" sending={false} />);
    expect(says(root, 'Showing 1–50 of 120')).toBe(true);
    expect(pressables(root, 'Previous page')[0].props.disabled).toBe(true);
    await press(root, 'Next page');
    expect(says(root, 'Showing 51–100 of 120')).toBe(true);
    await press(root, 'Next page');
    expect(says(root, 'Showing 101–120 of 120')).toBe(true);
  });

  it('keeps the strip and the gaps on an empty day — only the log says there is nothing', async () => {
    mockDriver.mockResolvedValue({
      from: ist('00:00'),
      to: ist('23:59'),
      points: [],
      heartbeats: [],
      gaps: [{ from: ist('00:00'), to: ist('23:59'), minutes: 1439 }],
    });
    const root = await render(<DriverGpsSignals driverId="d1" sending={false} />);
    expect(says(root, 'No GPS signals today.')).toBe(true);
    expect(says(root, 'No signal yet')).toBe(true);
    expect(says(root, 'GAPS (1)')).toBe(true);
    expect(says(root, '5-MIN COVERAGE BY HOUR')).toBe(true);
    expect(says(root, 'SIGNAL LOG')).toBe(false);
  });

  it('says calmly that an older server has no signals yet, and offers no route history', async () => {
    mockDriver.mockRejectedValue(missing());
    const root = await render(<DriverGpsSignals driverId="d1" sending onOpenHistory={jest.fn()} />);
    expect(
      says(
        root,
        'GPS signals are not available on this server yet — they appear here once it is updated.',
      ),
    ).toBe(true);
    expect(pressables(root, 'View on route history')).toHaveLength(0);
    // Not asked again every minute.
    await act(async () => mockPoll.task?.());
    expect(mockDriver).toHaveBeenCalledTimes(1);
  });

  it('says what failed, tries again, and keeps the last read when a re-read fails', async () => {
    mockDriver.mockRejectedValueOnce(new Error('Boom'));
    const root = await render(<DriverGpsSignals driverId="d1" sending={false} />);
    expect(says(root, 'Could not load the GPS signals. Boom')).toBe(true);
    await press(root, 'Try again');
    expect(says(root, 'Points 3')).toBe(true);

    mockDriver.mockRejectedValueOnce(new Error('Network down'));
    await act(async () => mockPoll.task?.());
    expect(says(root, 'Could not refresh — showing the last read. Network down')).toBe(true);
    expect(says(root, 'Points 3')).toBe(true);
  });
});

describe('GPS signals — a trip', () => {
  it('reads the trip’s window, and reds a quiet phone while the trip is live', async () => {
    const root = await render(<TripGpsSignals tripId="t1" live onOpenHistory={jest.fn()} />);
    expect(mockTrip).toHaveBeenCalledWith('t1');
    const last = root.find(
      node => node.type === Text && textOf(node).startsWith('Last signal '),
    );
    expect(last.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ color: TONE_COLOURS.red.fg })]),
    );
    // An hour per cell across the trip's window, the date on the first.
    expect(pressables(root, /^\d\d:00–\d\d:00 · |^5 Oct 00:00–01:00 · /)).toHaveLength(24);
    expect(pressables(root, /^5 Oct 00:00–01:00 · /)).toHaveLength(1);
  });

  it('says when the trip has no signals', async () => {
    mockTrip.mockResolvedValue({ points: [], heartbeats: [], gaps: [] });
    const root = await render(<TripGpsSignals tripId="t1" live={false} />);
    expect(says(root, 'No GPS signals on this trip.')).toBe(true);
    expect(says(root, 'No gaps over 5 min')).toBe(true);
  });
});

describe('the live card’s line', () => {
  it("reads the driver's today when the driver is known", async () => {
    const root = await render(<LiveSignalLine driverId="d1" tripId="t1" />);
    expect(mockDriver).toHaveBeenCalledWith('d1', istToday());
    expect(mockTrip).not.toHaveBeenCalled();
    const line = textOf(root.find(node => node.type === Text));
    expect(line).toMatch(/^Last GPS signal .+ · 5-min coverage today 86%$/);
  });

  it("reads the trip's window otherwise, and is red once the signal is old", async () => {
    const root = await render(<LiveSignalLine tripId="t1" />);
    expect(mockTrip).toHaveBeenCalledWith('t1');
    const line = root.find(node => node.type === Text);
    expect(textOf(line)).toContain('5-min coverage this trip 86%');
    expect(line.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ color: TONE_COLOURS.red.fg })]),
    );
  });

  it('says nothing when the server has no signals read, or nothing to read', async () => {
    mockDriver.mockRejectedValue(missing());
    let root = await render(<LiveSignalLine driverId="d1" />);
    expect(root.findAll(node => node.type === Text)).toHaveLength(0);
    act(() => mounted?.unmount());
    root = await render(<LiveSignalLine />);
    expect(root.findAll(node => node.type === Text)).toHaveLength(0);
    expect(mockTrip).not.toHaveBeenCalled();
  });
});
