/**
 * The Trips list's search, as on the web panel:
 *
 *   - a search looks across every status — the list leaves its Transit tab
 *     for All while a term is out, in one request (not one for the term and
 *     another for the tab), and goes back to Transit once the box is cleared;
 *   - a tab picked while searching still narrows;
 *   - a live trip's row carries a Track chip to the live map; a delivered
 *     one's does not;
 *   - an empty search under a narrowing tab offers "Search all trips";
 *   - an empty status tab says "No trips in this status", and a retry after
 *     a failed load reads as loading rather than flashing that empty state.
 */
const mockNavigate = jest.fn();
const mockPage = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn(), setParams: jest.fn() }),
  useRoute: () => ({ params: undefined }),
  useFocusEffect: () => undefined,
}));
jest.mock('@services/tripOps.service', () => ({
  tripOpsService: {
    page: (...a: unknown[]) => mockPage(...a),
    suggest: () => Promise.resolve({ customers: [], drivers: [], vehicles: [], trips: [] }),
  },
}));
jest.mock('@services/fleet.service', () => ({
  tripService: { reportThread: jest.fn(() => new Promise(() => {})) },
}));
jest.mock('@services/tripReport.service', () => ({ exportTripDocumentByRef: jest.fn() }));
jest.mock('@services/shareTable', () => ({ shareCsv: jest.fn() }));
jest.mock('react-native-linear-gradient', () => () => null);
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const listSearch = jest.requireActual('../src/components/common/ListSearch');
  return {
    AppHeader: () => null,
    BlinkDot: () => null,
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    Card: Pass,
    Content: Pass,
    DateFilter: () => null,
    ALL_TIME: { from: '', to: '', preset: 'all' },
    dateRangeParams: () => ({}),
    Icon: () => null,
    ListState: ({ emptyTitle, empty, loading, onRetry }: Record<string, any>) =>
      h(
        RN.View,
        { testID: 'list-state', onRetry },
        loading
          ? h(RN.Text, null, 'loading')
          : empty
            ? h(RN.Text, null, emptyTitle ?? 'empty')
            : null,
      ),
    RouteView: () => null,
    Screen: Pass,
    ListSearchBar: listSearch.ListSearchBar,
    HighlightText: listSearch.HighlightText,
    TrackChip: listSearch.TrackChip,
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';

import { TripsScreen } from '../src/screens/TripsScreen';

const LIVE = {
  id: 't1',
  reference: 'SMT181',
  status: 'IN_TRANSIT',
  vehicle: { registration: 'AP31TE6165' },
  driver: { user: { name: 'Ramesh' } },
  booking: { customer: { company: 'Sri Sai Traders' } },
};
const DONE = { ...LIVE, id: 't2', reference: 'SMT090', status: 'DELIVERED' };

const page = (items: unknown[]) => ({ items, total: items.length, page: 1, counts: {} });

let tree: ReactTestRenderer;

const input = () => tree.root.findByType(TextInput);
const trackChips = () =>
  tree.root.findAll(
    node => node.props.testID === 'track-chip' && typeof node.props.onPress === 'function',
  );
const statusesAsked = () => mockPage.mock.calls.map(call => [call[0].status, call[0].search]);

async function render() {
  await act(async () => {
    tree = TestRenderer.create(<TripsScreen />);
  });
}

async function search(text: string) {
  await act(async () => {
    input().props.onChangeText(text);
  });
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  await act(async () => {});
}

async function pickTab(label: string) {
  const tab = tree.root.find(
    node =>
      node.props.accessibilityRole === 'tab' &&
      String(node.props.accessibilityLabel).startsWith(`${label},`) &&
      typeof node.props.onPress === 'function',
  );
  await act(async () => {
    tab.props.onPress();
  });
  await act(async () => {});
}

beforeEach(() => {
  jest.useFakeTimers();
  mockNavigate.mockReset();
  mockPage.mockReset();
  mockPage.mockResolvedValue(page([LIVE, DONE]));
});

afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

it('searches across every status in one request, and goes back to its tab after', async () => {
  await render();
  expect(statusesAsked()).toEqual([['IN_TRANSIT', '']]);

  await search('6165');
  // One request for the term, already on All — none for Transit + term.
  expect(statusesAsked()).toEqual([
    ['IN_TRANSIT', ''],
    [null, '6165'],
  ]);

  await search('');
  expect(statusesAsked()).toEqual([
    ['IN_TRANSIT', ''],
    [null, '6165'],
    ['IN_TRANSIT', ''],
  ]);
});

it('still narrows by a tab picked while searching', async () => {
  await render();
  await search('6165');
  await pickTab('Completed');
  expect(statusesAsked().pop()).toEqual(['DELIVERED', '6165']);
});

it('puts Track on a live trip row only, opening it on the live map', async () => {
  await render();
  const chips = trackChips();
  expect(chips).toHaveLength(1);
  expect(chips[0].props.accessibilityLabel).toBe('Track AP31TE6165 live');
  await act(async () => {
    chips[0].props.onPress();
  });
  expect(mockNavigate).toHaveBeenCalledWith('LiveTripTrack', { tripId: 't1' });
});

it('says an empty status tab has none in this status, as the web panel does', async () => {
  mockPage.mockResolvedValue(page([]));
  await render();
  const texts = tree.root.findAll(node => node.type === Text).map(node => node.props.children);
  expect(texts).toContain('No trips in this status');
});

it('shows a retry as loading, not as an empty list', async () => {
  mockPage.mockRejectedValueOnce(new Error('Network down'));
  await render();
  // Try again re-reads quietly; while it is out the list is "loading".
  let release: (value: unknown) => void = () => undefined;
  mockPage.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
  const retry = tree.root.find(
    node => node.props.testID === 'list-state' && typeof node.props.onRetry === 'function',
  );
  await act(async () => {
    retry.props.onRetry();
  });
  const texts = () =>
    tree.root.findAll(node => node.type === Text).map(node => node.props.children);
  expect(texts()).toContain('loading');
  expect(texts()).not.toContain('No trips in this status');
  await act(async () => {
    release(page([LIVE]));
  });
  expect(texts()).not.toContain('loading');
});

it('offers "Search all trips" when a picked tab hides the match', async () => {
  await render();
  await search('6165');
  mockPage.mockResolvedValue(page([]));
  await pickTab('Completed');

  const widen = tree.root.find(
    node => node.props.accessibilityLabel === 'Search all trips' && node.props.onPress,
  );
  await act(async () => {
    widen.props.onPress();
  });
  await act(async () => {});
  expect(statusesAsked().pop()).toEqual([null, '6165']);
});

it('exports every trip under the filters, not only the pages loaded', async () => {
  const { shareCsv } = jest.requireMock('@services/shareTable') as { shareCsv: jest.Mock };
  shareCsv.mockReset();
  const many = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...LIVE, id: `t${from + i}`, reference: `SMT${from + i}` }));
  // The list shows the first 20 of 130.
  mockPage.mockImplementation(({ page: n, limit }: { page: number; limit: number }) =>
    Promise.resolve({
      items: limit === 100 ? many((n - 1) * 100, n === 1 ? 100 : 30) : many(0, 20),
      total: 130,
      page: n,
      counts: {},
    }),
  );
  await render();
  await pickTab('Completed');
  const exportChip = tree.root.find(
    node =>
      node.props.accessibilityLabel === 'Export every trip under these filters as a CSV file' &&
      typeof node.props.onPress === 'function',
  );
  await act(async () => {
    exportChip.props.onPress();
  });
  await act(async () => {});
  const fullReads = mockPage.mock.calls.filter(call => call[0].limit === 100);
  expect(fullReads.map(call => [call[0].page, call[0].status])).toEqual([
    [1, 'DELIVERED'],
    [2, 'DELIVERED'],
  ]);
  const [, table] = shareCsv.mock.calls[0];
  expect(table.headers).toEqual(['Trip ID', 'Customer', 'Route', 'Driver', 'Vehicle', 'Progress', 'Status']);
  expect(table.rows).toHaveLength(130);
});
