/**
 * The Trips list's search, as the owner wants it on this screen:
 *
 *   - what is typed filters this list in place (`search=`), and the
 *     keyboard's Search applies it at once — nothing opens, no trip, no
 *     lorry, no live map, no Search screen;
 *   - the suggestions under the box only narrow: customers, drivers and
 *     vehicles with their trip counts (never a Trips group), and tapping one
 *     puts its chip on — all of their trips, every status, live first — and
 *     clears the text, without navigating;
 *   - typing with a chip on searches within it; × goes back to the full list;
 *   - the chip is the screen's route param, so the list comes back narrowed
 *     after a trip (opened only from its row) and Back;
 *   - Sort sends `sort=` (none while it is the server's own order), and an
 *     older API's refusal of the new fields falls back without an error.
 */
const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
const mockPage = jest.fn();
const mockSuggest = jest.fn();
let mockParams: { entity?: unknown } | undefined;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn(), setParams: mockSetParams }),
  useRoute: () => ({ params: mockParams }),
  useFocusEffect: () => undefined,
}));
jest.mock('@services/tripOps.service', () => ({
  tripOpsService: {
    page: (...a: unknown[]) => mockPage(...a),
    suggest: (...a: unknown[]) => mockSuggest(...a),
  },
}));
jest.mock('@services/fleet.service', () => ({
  tripService: { reportThread: jest.fn(() => new Promise(() => {})) },
}));
jest.mock('@services/tripReport.service', () => ({ exportTripDocumentByRef: jest.fn() }));
jest.mock('@services/shareTable', () => ({ shareCsv: jest.fn() }));
jest.mock('react-native-linear-gradient', () => () => null);
/*
 * The Sort sheet is a Modal with its own safe-area provider, which draws
 * nothing until native insets arrive — never, in Jest. A pass-through
 * provider with zero insets, as the other modal tests use.
 */
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  initialWindowMetrics: null,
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
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const listSearch = jest.requireActual('../src/components/common/ListSearch');
  return {
    AppHeader: () => null,
    BlinkDot: () => null,
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    Card: ({ children, onPress, accessibilityLabel }: Record<string, any>) =>
      h(RN.Pressable, { onPress, accessibilityLabel, testID: 'trip-card' }, children),
    Content: Pass,
    DateFilter: () => null,
    ALL_TIME: { from: '', to: '', preset: 'all' },
    dateRangeParams: () => ({}),
    Icon: () => null,
    ListState: ({ emptyTitle, empty, loading }: Record<string, any>) =>
      loading ? h(RN.Text, null, 'loading') : empty ? h(RN.Text, null, emptyTitle ?? 'empty') : null,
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
import { readSuggestions } from '../src/utils/tripSuggest';

const NEWER = {
  id: 't1',
  reference: 'SMT181',
  status: 'IN_TRANSIT',
  createdAt: '2026-09-02T10:00:00Z',
  vehicle: { registration: 'AP31TE6165' },
  driver: { user: { name: 'Manoj Kumar' } },
  booking: { customer: { company: 'Brandix Apparel' } },
};
const OLDER = { ...NEWER, id: 't2', reference: 'SMT090', status: 'DELIVERED', createdAt: '2026-08-01T10:00:00Z' };

const COUNTS = { all: 4, scheduled: 1, inTransit: 0, delivered: 3, cancelled: 0 };
const page = (items: unknown[], counts: Record<string, number> = COUNTS) => ({
  items,
  total: items.length,
  page: 1,
  counts,
});

/** What the suggest endpoint sends — trips included, which the panel must leave out. */
const SUGGEST = readSuggestions({
  drivers: [
    { id: 'd1', name: 'Manoj Kumar', mobile: '+918765144322', registration: 'AP31TE6165', tripCount: 1, liveTripCount: 1 },
  ],
  vehicles: [
    { id: 'v1', registration: 'AP31TE6165', type: 'Bolero Pickup', driverName: 'Manoj Kumar', tripCount: 4, liveTripCount: 1 },
  ],
  trips: [{ id: 't9', reference: 'SMT128', status: 'SCHEDULED', live: true }],
});

const VEHICLE = { kind: 'vehicle', id: 'v1', label: 'AP31TE6165', tripCount: 4, liveTripCount: 1 };

let tree: ReactTestRenderer;

const input = () => tree.root.findByType(TextInput);
const lastAsk = () => mockPage.mock.calls[mockPage.mock.calls.length - 1][0];
/** The first control with this test id (a trip card is one of several). */
const byTestId = (id: string) =>
  tree.root.findAll(node => node.props.testID === id && typeof node.props.onPress === 'function')[0];
const suggestionIds = () =>
  [
    ...new Set(
      tree.root
        .findAll(
          node =>
            typeof node.props.testID === 'string' &&
            node.props.testID.startsWith('suggestion-') &&
            typeof node.props.onPress === 'function',
        )
        .map(node => node.props.testID as string),
    ),
  ];
const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().filter(c => typeof c === 'string').join(''));
const cardOrder = () =>
  [
    ...new Set(
      tree.root
        .findAll(node => node.props.testID === 'trip-card' && typeof node.props.onPress === 'function')
        .map(node => String(node.props.accessibilityLabel).split(',')[0]),
    ),
  ];
const navigatedTo = () => mockNavigate.mock.calls.map(call => call[0]);

async function render() {
  await act(async () => {
    tree = TestRenderer.create(<TripsScreen />);
  });
}

async function type(text: string, settle = 300) {
  await act(async () => {
    input().props.onChangeText(text);
  });
  await act(async () => {
    jest.advanceTimersByTime(settle);
  });
  await act(async () => {});
}

async function press(testID: string) {
  await act(async () => {
    byTestId(testID).props.onPress();
  });
  await act(async () => {});
}

beforeEach(() => {
  jest.useFakeTimers();
  mockParams = undefined;
  mockNavigate.mockReset();
  mockSetParams.mockReset();
  mockPage.mockReset();
  mockSuggest.mockReset();
  mockPage.mockResolvedValue(page([NEWER, OLDER]));
  mockSuggest.mockResolvedValue(SUGGEST);
});

afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

describe('searching', () => {
  it('filters the list in place, and suggests customers, drivers and vehicles only', async () => {
    await render();
    await type('6165');

    expect(lastAsk()).toMatchObject({ status: null, search: '6165', sort: null });
    expect(lastAsk()).not.toHaveProperty('vehicleId');
    expect(mockSuggest).toHaveBeenCalledWith('6165');
    // The endpoint sent a trip too — the list shows trips, the panel does not.
    expect(suggestionIds()).toEqual(['suggestion-driver-d1', 'suggestion-vehicle-v1']);
    expect(texts()).toEqual(expect.arrayContaining(['DRIVERS', 'VEHICLES', '4 trips · 1 live', '1 trip · 1 live']));
    expect(texts()).not.toContain('TRIPS');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("applies the text at once on the keyboard's Search, and opens nothing", async () => {
    await render();
    await act(async () => {
      input().props.onChangeText('brandix');
    });
    await act(async () => {
      input().props.onSubmitEditing();
    });
    await act(async () => {});
    // Asked before typing would have settled.
    expect(lastAsk()).toMatchObject({ search: 'brandix' });

    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});
    expect(mockNavigate).not.toHaveBeenCalled();
    // The suggestions are put away; the text keeps filtering the list.
    expect(suggestionIds()).toEqual([]);
    expect(input().props.value).toBe('brandix');
    expect(lastAsk()).toMatchObject({ search: 'brandix' });
  });

  it('puts the cursor in the box from its icon — never the Search screen', async () => {
    await render();
    await press('list-search-icon');
    expect(navigatedTo()).not.toContain('Search');
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(input()).toBeTruthy();
  });
});

describe('picking a suggestion', () => {
  it('puts its chip on — every status, live first — and clears the text, without navigating', async () => {
    await render();
    await type('6165');
    mockPage.mockClear();

    await press('suggestion-vehicle-v1');

    // One request: the vehicle, all statuses, no leftover search, the server's own order.
    expect(mockPage).toHaveBeenCalledTimes(1);
    expect(lastAsk()).toMatchObject({ vehicleId: 'v1', status: null, search: '', sort: null });
    expect(input().props.value).toBe('');
    expect(texts()).toContain('Vehicle: AP31TE6165');
    expect(texts()).toContain('4 trips for AP31TE6165 · 1 live');
    expect(mockSetParams).toHaveBeenLastCalledWith({ entity: VEHICLE });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('searches within the chip, and × goes back to the whole list', async () => {
    await render();
    await type('6165');
    await press('suggestion-vehicle-v1');
    mockSuggest.mockClear();

    await type('SMT12');
    expect(lastAsk()).toMatchObject({ vehicleId: 'v1', search: 'SMT12' });
    // With a chip on, the box searches within it — nothing more is suggested.
    expect(mockSuggest).not.toHaveBeenCalled();

    await type('');
    await press('entity-chip-clear');
    expect(lastAsk()).not.toHaveProperty('vehicleId');
    expect(lastAsk()).toMatchObject({ status: 'IN_TRANSIT', search: '' });
    expect(mockSetParams).toHaveBeenLastCalledWith({ entity: undefined });
    expect(texts()).not.toContain('Vehicle: AP31TE6165');
  });
});

describe('the chip and Back', () => {
  it('opens narrowed from its route param, opens a trip only from its row, and comes back narrowed', async () => {
    mockParams = { entity: VEHICLE };
    await render();
    expect(mockPage).toHaveBeenCalledTimes(1);
    expect(lastAsk()).toMatchObject({ vehicleId: 'v1', status: null, sort: null });
    expect(texts()).toContain('Vehicle: AP31TE6165');

    await press('trip-card');
    expect(mockNavigate).toHaveBeenCalledWith('TripDetails', { tripId: 't1' });
    // Still narrowed underneath — nothing asked without the vehicle.
    expect(mockPage.mock.calls.every(call => call[0].vehicleId === 'v1')).toBe(true);

    // Back to a screen that was dropped: the param brings the same list back.
    act(() => tree.unmount());
    mockPage.mockClear();
    await render();
    expect(lastAsk()).toMatchObject({ vehicleId: 'v1', status: null });
    expect(texts()).toContain('4 trips for AP31TE6165 · 1 live');
  });

  it('follows a new param — a "View trips" link to another one', async () => {
    mockParams = { entity: VEHICLE };
    await render();
    mockParams = { entity: { kind: 'driver', id: 'd1', label: 'Manoj Kumar' } };
    await act(async () => {
      tree.update(<TripsScreen />);
    });
    await act(async () => {});
    expect(lastAsk()).toMatchObject({ driverId: 'd1', status: null });
    expect(texts()).toContain('Driver: Manoj Kumar');
  });
});

describe('sort', () => {
  it('sends sort= when changed; a chip starts on Live first and sends none', async () => {
    await render();
    expect(lastAsk().sort).toBeNull();
    await press('trip-sort-pill');
    await press('trip-sort-live');
    expect(lastAsk()).toMatchObject({ sort: 'live', status: 'IN_TRANSIT' });

    await press('trip-sort-pill');
    await press('trip-sort-pickup');
    expect(lastAsk()).toMatchObject({ sort: 'pickup' });

    act(() => tree.unmount());
    mockParams = { entity: VEHICLE };
    await render();
    expect(lastAsk()).toMatchObject({ vehicleId: 'v1', sort: null });
    expect(texts()).toContain('Live first');
    await press('trip-sort-pill');
    await press('trip-sort-oldest');
    expect(lastAsk()).toMatchObject({ vehicleId: 'v1', sort: 'oldest' });
  });

  it('puts the page in order on the phone when the API refuses sort', async () => {
    mockPage.mockImplementation((o: { sort?: string | null }) =>
      o.sort
        ? Promise.reject({ status: 400, payload: { message: ['property sort should not exist'] } })
        : Promise.resolve(page([NEWER, OLDER])),
    );
    await render();
    expect(cardOrder()).toEqual(['#SMT181', '#SMT090']);

    await press('trip-sort-pill');
    await press('trip-sort-oldest');
    // Refused, asked again without it — and from then on without it.
    const sorts = mockPage.mock.calls.map(call => call[0].sort);
    expect(sorts.slice(-2)).toEqual(['oldest', null]);
    expect(cardOrder()).toEqual(['#SMT090', '#SMT181']);
    expect(texts()).not.toContain('property sort should not exist');
  });

  it("searches the chip's name when the API cannot narrow by id", async () => {
    mockPage.mockImplementation((o: { vehicleId?: string }) =>
      o.vehicleId
        ? Promise.reject({ status: 400, payload: { message: ['property vehicleId should not exist'] } })
        : Promise.resolve(page([NEWER])),
    );
    mockParams = { entity: VEHICLE };
    await render();
    expect(lastAsk()).toMatchObject({ search: 'AP31TE6165', status: null });
    expect(lastAsk()).not.toHaveProperty('vehicleId');
    expect(texts()).toContain('1 trip found for AP31TE6165');
  });
});
