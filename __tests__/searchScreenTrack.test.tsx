/**
 * The global search's one-tap Track and keyboard Search, as on the web panel:
 *
 *   - a result whose lorry is on a live trip (`live` on the hit) carries a
 *     Track chip that opens that trip on the live map;
 *   - a result with no live trip — or one whose trip is no longer live —
 *     carries none;
 *   - the keyboard's Search opens the top result (the first of the first
 *     group, Vehicles before Trips), and pressed before the results have come
 *     it opens it once they do — but not if the text has changed meanwhile.
 */
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockFind = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
}));
jest.mock('@services/search.service', () => ({
  searchService: { find: (...a: unknown[]) => mockFind(...a) },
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
  // The real box, mark and chip — they are what is under test here.
  const listSearch = jest.requireActual('../src/components/common/ListSearch');
  return {
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Content: Pass,
    Screen: Pass,
    Icon: () => null,
    ListSearchBar: listSearch.ListSearchBar,
    HighlightText: listSearch.HighlightText,
    TrackChip: listSearch.TrackChip,
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';

import { SearchScreen } from '../src/screens/SearchScreen';
import type { SearchHit } from '../src/utils/searchTarget';

const VEHICLE_LIVE: SearchHit = {
  id: 'veh-v1',
  group: 'Vehicles',
  title: 'AP 31 TE 6165',
  subtitle: '14 Ft Truck · Ramesh',
  href: '/vehicles',
  live: {
    tripId: 't128',
    reference: 'SMT128',
    vehicleId: 'v1',
    registration: 'AP31TE6165',
    status: 'SCHEDULED',
  },
};
const TRIP_DONE: SearchHit = {
  id: 'trp-t90',
  group: 'Trips',
  title: '#SMT090',
  subtitle: 'AP 31 TE 6165 · Delivered',
  href: '/trips',
  live: null,
};
const DRIVER_PLAIN: SearchHit = {
  id: 'drv-d1',
  group: 'Drivers',
  title: 'Ramesh Kumar',
  subtitle: '98480 61650',
  href: '/drivers',
};

let tree: ReactTestRenderer;

const input = () => tree.root.findByType(TextInput);

/** Every string drawn on screen, in order. */
function screenText(): string {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (typeof node === 'string') {
      out.push(node);
    } else if (Array.isArray(node)) {
      node.forEach(walk);
    } else if (node && typeof node === 'object' && 'children' in node) {
      walk((node as { children: unknown }).children);
    }
  };
  walk(tree.toJSON());
  return out.join('');
}

/** The chips' own pressables — the ones carrying the press handler. */
const trackChips = () =>
  tree.root.findAll(
    node => node.props.testID === 'track-chip' && typeof node.props.onPress === 'function',
  );

async function render() {
  await act(async () => {
    tree = TestRenderer.create(<SearchScreen />);
  });
}

async function type(text: string) {
  await act(async () => {
    input().props.onChangeText(text);
  });
}

/** Lets the 300 ms settle run out and the reply land. */
async function settle() {
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
  await act(async () => {});
}

async function submit() {
  await act(async () => {
    input().props.onSubmitEditing();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockNavigate.mockReset();
  mockGoBack.mockReset();
  mockFind.mockReset();
});

afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

describe('SearchScreen — Track', () => {
  it('puts a Track chip on a hit with a live trip, opening that trip on the map', async () => {
    mockFind.mockResolvedValue([TRIP_DONE, VEHICLE_LIVE, DRIVER_PLAIN]);
    await render();
    await type('6165');
    await settle();

    // Asked once, for the settled term — not once per keystroke.
    expect(mockFind).toHaveBeenCalledTimes(1);
    expect(mockFind).toHaveBeenCalledWith('6165');

    const chips = trackChips();
    expect(chips).toHaveLength(1);
    expect(chips[0].props.accessibilityLabel).toBe('Track AP31TE6165 live');

    await act(async () => {
      chips[0].props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('LiveTripTrack', { tripId: 't128' });
  });

  it('shows no Track on a hit without a live trip, or with one no longer live', async () => {
    mockFind.mockResolvedValue([
      TRIP_DONE,
      DRIVER_PLAIN,
      { ...VEHICLE_LIVE, live: { ...VEHICLE_LIVE.live!, status: 'DELIVERED' } },
    ]);
    await render();
    await type('6165');
    await settle();

    expect(trackChips()).toHaveLength(0);
    // The rows are there all the same.
    expect(screenText()).toContain('Ramesh Kumar');
    expect(screenText()).toContain('#SMT090');
  });

  it('marks the searched digits inside a spaced plate', async () => {
    mockFind.mockResolvedValue([VEHICLE_LIVE]);
    await render();
    await type('6165');
    await settle();

    // HighlightText draws the hit as a nested Text holding exactly the match.
    const marked = tree.root
      .findAllByType(Text)
      .filter(node => node.props.children === '6165');
    expect(marked.length).toBeGreaterThan(0);
  });
});

describe('SearchScreen — keyboard Search', () => {
  it('opens the top result — the first hit of the first group', async () => {
    // The server's order puts the trip first; the groups put Vehicles first.
    mockFind.mockResolvedValue([TRIP_DONE, VEHICLE_LIVE]);
    await render();
    await type('6165');
    await settle();

    await submit();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('VehicleDetails', { vehicleId: 'v1' });
  });

  it('pressed before the results come, opens the top one once they do', async () => {
    mockFind.mockResolvedValue([DRIVER_PLAIN, TRIP_DONE]);
    await render();
    await type('6165');
    await submit();
    expect(mockNavigate).not.toHaveBeenCalled();

    await settle();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('TripDetails', { tripId: 't90' });
  });

  it('does not open results for a term typed over after pressing Search', async () => {
    mockFind.mockResolvedValue([VEHICLE_LIVE]);
    await render();
    await type('6165');
    await submit();
    await type('61657');
    await settle();

    expect(mockFind).toHaveBeenCalledWith('61657');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does nothing below the two characters the server needs', async () => {
    await render();
    await type('6');
    await submit();
    await settle();

    expect(mockFind).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('SearchScreen — a failed search', () => {
  it('says why, and Try again asks the server the same term once more', async () => {
    mockFind.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce([DRIVER_PLAIN]);
    await render();
    await type('Ramesh');
    await settle();
    expect(mockFind).toHaveBeenCalledTimes(1);
    expect(screenText()).toContain('Network Error');

    const retry = tree.root.find(
      node => node.props.accessibilityLabel === 'Search again' && typeof node.props.onPress === 'function',
    );
    await act(async () => {
      retry.props.onPress();
    });
    await act(async () => {});
    expect(mockFind).toHaveBeenCalledTimes(2);
    expect(mockFind).toHaveBeenLastCalledWith('Ramesh');
    expect(screenText()).not.toContain('Network Error');
    expect(screenText()).toContain('Ramesh Kumar');
  });
});
