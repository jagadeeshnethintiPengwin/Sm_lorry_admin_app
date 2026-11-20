/**
 * The Bookings tab, opened on a bucket and reloaded after a failure:
 *
 *   - a named bucket (`tab`) is shown and then taken off the route, so the
 *     next "open on Pending" applies even after the operator moved away —
 *     the tab screen stays mounted, and an unchanged param did nothing;
 *   - Try again after a failed load reads "Loading bookings…" while it is
 *     out, not the empty tab's "Nothing pending".
 */
const mockPage = jest.fn();
const mockDispatch = jest.fn();
let mockParams: { tab?: string } | undefined;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn(), dispatch: mockDispatch }),
  useRoute: () => ({ key: 'bookings-tab', params: mockParams }),
  CommonActions: { setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }) },
  // The list re-reads on focus; a test has no navigator to focus.
  useFocusEffect: () => undefined,
}));
jest.mock('@services/bookings.service', () => ({
  bookingsOpsService: { page: (...a: unknown[]) => mockPage(...a) },
}));
jest.mock('@services/shareTable', () => ({ shareCsv: jest.fn() }));
// The screen reads the safe-area insets; the test renders it without a
// provider, so stub the hook as the other screen tests do.
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@components/bookings/RejectBookingSheet', () => ({ RejectBookingSheet: () => null }));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return ({ children }: { children?: unknown }) => ReactLib.createElement(RN.View, null, children);
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
/*
 * The containers pass their children through, a button is a pressable with
 * its label, and every other component draws nothing.
 */
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  const Wrap = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const named: Record<string, unknown> = {
    Screen: Wrap,
    Content: Wrap,
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress }, h(RN.Text, null, label)),
    ALL_TIME: { from: '', to: '', preset: 'all' },
    dateRangeParams: () => ({}),
    bookedForOf: () => null,
  };
  return new Proxy(named, {
    get: (target, name: string) => (name in target ? target[name] : () => null),
  });
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { BookingsScreen } from '../src/screens/BookingsScreen';

const page = (items: unknown[]) => ({ items, total: items.length, page: 1, counts: {} });

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const texts = (root: ReactTestInstance) => root.findAll(node => node.type === Text).map(textOf);

let renderer: TestRenderer.ReactTestRenderer | null = null;

const render = async () => {
  await act(async () => {
    renderer = TestRenderer.create(<BookingsScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

beforeEach(() => {
  mockParams = undefined;
  mockPage.mockReset().mockResolvedValue(page([]));
  mockDispatch.mockReset();
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

describe('BookingsScreen', () => {
  it('opens on the bucket it is sent to, then takes it off the route', async () => {
    mockParams = { tab: 'approved' };
    await render();
    expect(mockPage.mock.calls.pop()?.[0]).toEqual(expect.objectContaining({ status: 'APPROVED' }));
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'SET_PARAMS',
      payload: { params: { tab: undefined } },
      source: 'bookings-tab',
    });
  });

  it('reads as loading while Try again is out, not as an empty tab', async () => {
    mockPage.mockRejectedValueOnce(new Error('Network down'));
    const root = await render();
    expect(texts(root)).toContain('Could not load bookings');

    let release: (value: unknown) => void = () => undefined;
    mockPage.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
    const retry = root.find(
      node => typeof node.props.onPress === 'function' && texts(node).includes('Tap to try again'),
    );
    await act(async () => {
      retry.props.onPress();
    });
    expect(texts(root)).toContain('Loading bookings…');
    expect(texts(root)).not.toContain('Nothing pending');

    await act(async () => {
      release(page([]));
    });
    expect(texts(root)).toContain('Nothing pending');
  });
});

describe('BookingsScreen — export', () => {
  it('exports every booking under the filters, not only the pages loaded', async () => {
    const { shareCsv } = jest.requireMock('@services/shareTable') as { shareCsv: jest.Mock };
    shareCsv.mockReset();
    const many = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `b${from + i}`,
        reference: `SMB${from + i}`,
        status: 'PENDING',
        pickupPlace: 'Guntur',
        dropPlace: 'Ongole',
        customer: { company: 'Deccan Cement' },
      }));
    mockPage.mockImplementation(({ page: n, limit }: { page: number; limit: number }) =>
      Promise.resolve({
        items: limit === 100 ? many((n - 1) * 100, n === 1 ? 100 : 5) : many(0, 20),
        total: 105,
        page: n,
        counts: { PENDING: 105 },
      }),
    );
    const root = await render();
    const chip = root.find(
      node =>
        node.props.accessibilityLabel === 'Export every booking under these filters as a CSV file' &&
        typeof node.props.onPress === 'function',
    );
    await act(async () => {
      chip.props.onPress();
    });
    await act(async () => {});
    expect(mockPage.mock.calls.filter(call => call[0].limit === 100).map(call => call[0].page)).toEqual([1, 2]);
    expect(shareCsv.mock.calls[0][1].rows).toHaveLength(105);
  });
});
