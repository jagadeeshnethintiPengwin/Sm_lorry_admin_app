/**
 * The replay's unit picker (`ReplayLorrySheet`) — the web panel's
 * `PlatePicker`: typing the last four digits of a vehicle number finds the
 * lorry's WheelsEye unit and its driver's phone, spaces, hyphens and case
 * ignored, with the typed digits lit up in the plate; a driver is found by
 * name or by four or more digits of their mobile (+91 stripped).
 */
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/common/IconWell', () => ({ IconWell: () => null }));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('@components/buttons/Button', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
  };
});
jest.mock('@components/index', () => ({ Icon: () => null, BlinkDot: () => null }));
// The sheet's frame waits on measured insets; in a test there are none to wait for.
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  initialWindowMetrics: null,
}));

import React from 'react';
import { Animated, Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

/*
 * The sheet now slides down before it hands a pick back (and before it
 * dismisses), driven by `Animated.timing`. Its native-driver completion
 * callback does not fire under Jest, so resolve the timing synchronously here
 * — the animation is visual; what the test cares about is that the pick lands.
 */
jest.spyOn(Animated, 'timing').mockImplementation(
  () =>
    ({
      start: (cb?: (result: { finished: boolean }) => void) => cb?.({ finished: true }),
    }) as unknown as Animated.CompositeAnimation,
);

import { ReplayLorrySheet } from '../src/screens/tracking/ReplaySheets';
import { unitOptions, unitOptionOf } from '../src/screens/tracking/units';

const UNITS = unitOptions([
  [
    { kind: 'tracker' as const, unitId: 'tracker:AP31TE6165', registration: 'AP31TE6165' },
    {
      kind: 'phone' as const,
      unitId: 'phone:d5',
      registration: 'AP31TE6165',
      driverId: 'd5',
      driverName: 'Manoj Kumar',
      driverMobile: '+918765144322',
    },
    { kind: 'tracker' as const, unitId: 'tracker:TS09UB8801', registration: 'TS09UB8801' },
    {
      kind: 'phone' as const,
      unitId: 'phone:d2',
      registration: null,
      driverId: 'd2',
      driverName: 'Ravi Kumar',
      driverMobile: '9000011111',
    },
  ].map(unitOptionOf),
]);

const options = (root: ReactTestInstance) =>
  root
    .findAll(
      n =>
        typeof n.props.onPress === 'function' &&
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityRole === 'button' &&
        n.props.accessibilityState !== undefined,
    )
    .map(n => n.props.accessibilityLabel as string)
    .filter((label, i, all) => all.indexOf(label) === i);
const hits = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === Text && n.props.testID === 'search-hit')
    .map(n => n.props.children as string);

let mounted: TestRenderer.ReactTestRenderer | null = null;
const onPick = jest.fn();

const open = async () => {
  await act(async () => {
    mounted = TestRenderer.create(
      <ReplayLorrySheet units={UNITS} selected={null} onClose={jest.fn()} onPick={onPick} />,
    );
  });
  const root = mounted!.root;
  const type = async (text: string) => {
    const field = root.findAll(n => n.type === TextInput)[0];
    await act(async () => field.props.onChangeText(text));
  };
  return { root, type };
};

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  onPick.mockClear();
});

describe('the replay unit picker', () => {
  it('lists every unit under "All lorries" while nothing is typed', async () => {
    const { root } = await open();
    expect(options(root)).toEqual([
      'All lorries',
      'AP31TE6165',
      'AP31TE6165, driver mobile',
      'TS09UB8801',
      'Ravi Kumar, driver mobile',
    ]);
    expect(hits(root)).toEqual([]);
  });

  it('finds the WheelsEye unit and the driver’s phone by the last four digits, lit up in the plate', async () => {
    const { root, type } = await open();
    await type('6165');
    expect(options(root)).toEqual(['AP31TE6165', 'AP31TE6165, driver mobile']);
    expect(hits(root)).toEqual(['6165', '6165']);
    await type('ap31 te-61');
    expect(options(root)).toEqual(['AP31TE6165', 'AP31TE6165, driver mobile']);
    expect(hits(root)).toEqual(['AP31TE61', 'AP31TE61']);
  });

  it('finds a driver by name or by four or more mobile digits, +91 stripped', async () => {
    const { root, type } = await open();
    await type('manoj');
    expect(options(root)).toEqual(['AP31TE6165, driver mobile']);
    expect(hits(root)).toEqual(['Manoj']);
    await type('+91 87651');
    expect(options(root)).toEqual(['AP31TE6165, driver mobile']);
    await type('900');
    expect(options(root)).toEqual([]);
    await type('90000');
    expect(options(root)).toEqual(['Ravi Kumar, driver mobile']);
    expect(hits(root)).toEqual(['90000']);
  });

  it('picks the unit by its unit id', async () => {
    const { root, type } = await open();
    await type('6165');
    const phone = root.findAll(
      n => n.props.accessibilityLabel === 'AP31TE6165, driver mobile' && typeof n.props.onPress === 'function',
    )[0];
    await act(async () => phone.props.onPress());
    expect(onPick).toHaveBeenCalledWith('phone:d5');
  });
});
