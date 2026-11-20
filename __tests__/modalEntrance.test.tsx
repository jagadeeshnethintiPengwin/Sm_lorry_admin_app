/**
 * The shared sheet and dialog frames, and the inputs/dialogs fixed with them.
 *
 * `BottomSheet` and `CenterModal` used reanimated's `entering` presets, which
 * do not reliably play on this New Architecture build — a sheet could open
 * and never be seen. They now animate a shared value from an effect; these
 * tests check the content is rendered when visible (and not when hidden),
 * that the entrance is started and ends fully shown, and that the sheet is
 * kept clear of the keyboard by an avoiding view spanning the modal.
 *
 * Reanimated is stubbed to its bare semantics: a shared value is a ref, an
 * animated style is computed on render, and `withTiming` / `withSpring` land
 * on their target at once (recorded, so the entrance can be seen to start).
 */
const mockTargets: number[] = [];
const mockApi = {
  current: {
    data: null as unknown,
    loading: false,
    refreshing: false,
    error: null as string | null,
    refetch: jest.fn(),
  },
};

jest.mock('react-native-reanimated', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    __esModule: true,
    default: { View: RN.View },
    Easing: { out: (f: unknown) => f, cubic: (t: number) => t, quad: (t: number) => t },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (v: number, input: number[], output: number[]) => {
      const t = clamp((v - input[0]) / (input[1] - input[0]), 0, 1);
      return output[0] + (output[1] - output[0]) * t;
    },
    useSharedValue: (initial: number) => ReactLib.useRef({ value: initial }).current,
    useAnimatedStyle: (fn: () => object) => fn(),
    withTiming: (to: number) => {
      mockTargets.push(to);
      return to;
    },
    withSpring: (to: number) => {
      mockTargets.push(to);
      return to;
    },
  };
});
jest.mock('react-native-safe-area-context', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const Pass = ({ children, style }: { children?: unknown; style?: unknown }) =>
    ReactLib.createElement(RN.View, { style }, children);
  return {
    SafeAreaProvider: Pass,
    SafeAreaView: Pass,
    initialWindowMetrics: null,
    useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 16, left: 0 }),
  };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return ({ children }: { children?: unknown }) => ReactLib.createElement(RN.View, null, children);
});
jest.mock('@react-native-community/datetimepicker', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    __esModule: true,
    default: () => ReactLib.createElement(RN.Text, null, 'DATE PICKER'),
  };
});
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/common/Loader', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    Loader: ({ label }: { label?: string }) => ReactLib.createElement(RN.Text, null, label ?? ''),
  };
});
jest.mock('@components/common/DocumentDates', () => ({ PaperList: () => null }));
jest.mock('@utils/fleetPapers', () => ({ vehiclePapers: () => [] }));
jest.mock('@services/fleet.service', () => ({ vehicleService: { page: jest.fn() } }));
jest.mock('@hooks/useApi', () => ({ useApi: () => mockApi.current }));
jest.mock('@utils/mediaUrl', () => ({
  authedImageSource: (uri?: string | null) =>
    uri ? { uri: `https://api.example/${uri}`, headers: { Authorization: 'Bearer t' } } : undefined,
}));
jest.mock('@utils/openExternalUrl', () => ({ openExternalUrl: jest.fn() }));

import React from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, ScrollView, StyleSheet, Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { BottomSheet } from '../src/components/modals/BottomSheet';
import { CenterModal } from '../src/components/modals/CenterModal';
import { AssignVehicleDialog } from '../src/components/modals/AssignVehicleDialog';
import { ImageViewerModal } from '../src/components/modals/ImageViewerModal';
import { DateField } from '../src/components/inputs/DateField';

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');
const flat = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};

function render(element: React.ReactElement) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(element);
  });
  return tree;
}

beforeEach(() => {
  mockTargets.length = 0;
  mockApi.current = {
    data: null,
    loading: false,
    refreshing: false,
    error: null,
    refetch: jest.fn(),
  };
});

/* ------------------------------------------------------------ BottomSheet */

describe('BottomSheet', () => {
  const sheet = (props: Partial<React.ComponentProps<typeof BottomSheet>> = {}, label = 'Sheet body') => (
    <BottomSheet visible onClose={props.onClose ?? jest.fn()} {...props}>
      <Text>{label}</Text>
    </BottomSheet>
  );

  it('renders its content when visible, and nothing when hidden', () => {
    const shown = render(sheet());
    expect(screenText(shown.root)).toContain('Sheet body');

    const hidden = render(sheet({ visible: false }));
    expect(screenText(hidden.root)).not.toContain('Sheet body');
  });

  it('carries no layout-animation presets — the entrance runs on a shared value', () => {
    const tree = render(sheet());
    expect(tree.root.findAll(n => n.props.entering !== undefined || n.props.exiting !== undefined)).toHaveLength(0);
    // The rise was started, towards fully shown.
    expect(mockTargets).toContain(1);
  });

  it('ends fully shown: the scrim opaque and the sheet at rest', () => {
    const tree = render(sheet());
    // The stub's styles are computed on render; a re-render reads the value
    // the effect animated to.
    act(() => {
      tree.update(sheet({}, 'Sheet body again'));
    });
    const scrim = tree.root.findAll(n => flat(n).backgroundColor === 'rgba(0,0,0,0.55)')[0];
    expect(flat(scrim).opacity).toBe(1);
    const moved = tree.root.findAll(n => Array.isArray(flat(n).transform));
    expect(moved.length).toBeGreaterThan(0);
    moved.forEach(n => expect(flat(n).transform).toEqual([{ translateY: 0 }]));
  });

  it('keeps every sheet — scrollable or not — inside a keyboard-avoiding view spanning the modal', () => {
    const plain = render(sheet());
    const plainAvoid = plain.root.findAllByType(KeyboardAvoidingView);
    expect(plainAvoid).toHaveLength(1);
    expect(flat(plainAvoid[0]).flex).toBe(1);
    // Clear of the status bar even with the keyboard up.
    expect(flat(plainAvoid[0]).paddingTop).toBeGreaterThanOrEqual(24);

    const scrolling = render(sheet({ scrollable: true }));
    expect(scrolling.root.findAllByType(KeyboardAvoidingView)).toHaveLength(1);
    const scroll = scrolling.root.findAllByType(ScrollView)[0];
    expect(scroll).toBeDefined();
    expect(screenText(scroll)).toContain('Sheet body');
    // The scrolling body is the part that gives way above the keyboard.
    expect(flat(scroll).flexShrink).toBe(1);
    expect(flat(scroll).maxHeight).toBeGreaterThan(0);
  });

  it('dismisses from the scrim only when allowed to', () => {
    const onClose = jest.fn();
    const tree = render(sheet({ onClose }));
    const scrim = tree.root.findAll(n => n.props.accessibilityLabel === 'Dismiss' && n.props.onPress)[0];
    act(() => scrim.props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);

    const locked = render(sheet({ onClose: jest.fn(), dismissOnBackdropPress: false }));
    const lockedScrim = locked.root.findAll(n => n.props.accessibilityLabel === 'Dismiss')[0];
    expect(lockedScrim.props.onPress).toBeUndefined();
  });
});

/* ------------------------------------------------------------ CenterModal */

describe('CenterModal', () => {
  const dialog = (visible = true, label = 'Dialog body') => (
    <CenterModal visible={visible} onClose={jest.fn()}>
      <Text>{label}</Text>
    </CenterModal>
  );

  it('renders its content when visible, and nothing when hidden', () => {
    expect(screenText(render(dialog()).root)).toContain('Dialog body');
    expect(screenText(render(dialog(false)).root)).not.toContain('Dialog body');
  });

  it('pops in on shared values and ends fully shown', () => {
    const tree = render(dialog());
    expect(tree.root.findAll(n => n.props.entering !== undefined)).toHaveLength(0);
    expect(mockTargets.filter(target => target === 1).length).toBeGreaterThanOrEqual(2);
    act(() => {
      tree.update(dialog(true, 'Dialog body again'));
    });
    const scrim = tree.root.findAll(n => flat(n).backgroundColor === 'rgba(8,26,51,0.62)')[0];
    expect(flat(scrim).opacity).toBe(1);
    const card = tree.root.findAll(n => Array.isArray(flat(n).transform))[0];
    expect(flat(card).transform).toEqual([{ scale: 1 }]);
  });

  it('keeps the card inside the safe area', () => {
    const tree = render(dialog());
    const scrim = tree.root.findAll(n => flat(n).backgroundColor === 'rgba(8,26,51,0.62)')[0];
    expect(flat(scrim).paddingTop).toBe(24);
    expect(flat(scrim).paddingBottom).toBe(16);
  });
});

/* ---------------------------------------------------- AssignVehicleDialog */

describe('AssignVehicleDialog', () => {
  const dialog = (visible = true) => (
    <AssignVehicleDialog visible={visible} driverName="Ravi" onAssign={jest.fn()} onClose={jest.fn()} />
  );

  it('says a failed read failed, with a retry — not that the yard is empty', () => {
    mockApi.current = { ...mockApi.current, error: 'Network Error' };
    const tree = render(dialog());
    const text = screenText(tree.root);
    expect(text).toContain('Could not load vehicles');
    expect(text).not.toContain('No spare vehicle');
    const retry = tree.root.findAll(
      n => n.props.accessibilityLabel === 'Retry loading vehicles' && n.props.onPress,
    )[0];
    act(() => retry.props.onPress());
    expect(mockApi.current.refetch).toHaveBeenCalled();
  });

  it('starts each opening with nothing picked', () => {
    mockApi.current = {
      ...mockApi.current,
      data: { items: [{ id: 'v1', registration: 'AP 39 TA 1234', driverId: null }] },
    };
    const onAssign = jest.fn();
    const view = (visible: boolean) => (
      <AssignVehicleDialog visible={visible} driverName="Ravi" onAssign={onAssign} onClose={jest.fn()} />
    );
    const tree = render(view(true));
    const pick = () => tree.root.findAll(n => n.props.accessibilityLabel === 'AP 39 TA 1234' && n.props.onPress)[0];
    const assign = () =>
      tree.root.findAll(
        n => typeof n.props.onPress === 'function' && screenText(n) === 'ASSIGN',
      )[0];
    act(() => pick().props.onPress());
    expect(assign().props.disabled).toBe(false);

    act(() => tree.update(view(false)));
    act(() => tree.update(view(true)));
    expect(assign().props.disabled).toBe(true);
  });
});

/* -------------------------------------------------------- ImageViewerModal */

describe('ImageViewerModal (one image)', () => {
  it('loads a stored scan with the session token', () => {
    const tree = render(<ImageViewerModal visible uri="/uploads/scan.jpg" title="RC" onClose={jest.fn()} />);
    const image = tree.root.findAllByType(Image)[0];
    expect(image.props.source).toEqual({
      uri: 'https://api.example//uploads/scan.jpg',
      headers: { Authorization: 'Bearer t' },
    });
  });

  it('says a missing link cannot load instead of spinning forever', () => {
    const tree = render(<ImageViewerModal visible uri={null} title="RC" onClose={jest.fn()} />);
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(0);
    expect(screenText(tree.root)).toContain('That scan could not be loaded.');
  });
});

/* ---------------------------------------------------------------- DateField */

describe('DateField', () => {
  it('folds the iOS wheel away on a second tap', () => {
    const tree = render(<DateField label="Valid till" value="2026-10-01" onChange={jest.fn()} />);
    const field = () => tree.root.findAll(n => n.props.accessibilityRole === 'button' && n.props.onPress)[0];
    act(() => field().props.onPress());
    expect(screenText(tree.root)).toContain('DATE PICKER');
    act(() => field().props.onPress());
    expect(screenText(tree.root)).not.toContain('DATE PICKER');
  });
});
