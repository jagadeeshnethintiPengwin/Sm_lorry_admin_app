/**
 * Search highlighting and the Track rule.
 *
 * The server matches a plate or reference ignoring spaces, hyphens and case,
 * so the highlighter must too — or "6165" finds `AP 31 TE 6165` and marks
 * nothing. And Track shows only where there is a lorry on the live map to
 * look at.
 */
import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import {
  bookingTrackId,
  highlightParts,
  hitTrackId,
  isLiveTripStatus,
  matchSpan,
  matchesSearch,
  noMatchTitle,
  squashSearch,
  tripTrackId,
  vehicleTrackId,
} from '../src/utils/searchMatch';
import { HighlightText } from '../src/components/common/ListSearch';

jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (n: number) => n,
  heightPercentageToDP: (n: number) => n,
}));

describe('squashSearch', () => {
  it('drops spaces, hyphens and "#", and folds case', () => {
    expect(squashSearch('AP 31 TE-6165')).toBe('ap31te6165');
    expect(squashSearch('#SMT 181')).toBe('smt181');
    expect(squashSearch('  98480 12345 ')).toBe('9848012345');
  });

  it('treats nothing as nothing', () => {
    expect(squashSearch(null)).toBe('');
    expect(squashSearch(undefined)).toBe('');
    expect(squashSearch(' - # ')).toBe('');
  });
});

describe('matchSpan', () => {
  it('finds the last four digits of a spaced plate', () => {
    const plate = 'AP 31 TE 6165';
    const span = matchSpan(plate, '6165');
    expect(span).toEqual([9, 13]);
    expect(plate.slice(...span!)).toBe('6165');
  });

  it('finds a packed query inside a spaced plate, gaps included', () => {
    const plate = 'AP 31 TE 6165';
    expect(plate.slice(...matchSpan(plate, 'ap31te6165')!)).toBe(plate);
    expect(plate.slice(...matchSpan(plate, '31te')!)).toBe('31 TE');
  });

  it('finds a spaced query inside a packed plate', () => {
    const plate = 'AP31TE6165';
    expect(plate.slice(...matchSpan(plate, 'AP 31 TE 6165')!)).toBe(plate);
    expect(plate.slice(...matchSpan(plate, 'te-61')!)).toBe('TE61');
  });

  it('matches references whatever the case or "#"', () => {
    expect('#SMT181'.slice(...matchSpan('#SMT181', 'smt181')!)).toBe('SMT181');
    expect('#SMB291'.slice(...matchSpan('#SMB291', '#smb 291')!)).toBe('SMB291');
  });

  it('matches names and mobile numbers', () => {
    expect('Manoj Kumar'.slice(...matchSpan('Manoj Kumar', 'manoj')!)).toBe('Manoj');
    expect(
      '+91 98480 12345'.slice(...matchSpan('+91 98480 12345', '9848012345')!),
    ).toBe('98480 12345');
  });

  it('returns null for a miss or an empty query', () => {
    expect(matchSpan('AP 31 TE 6165', '9999')).toBeNull();
    expect(matchSpan('AP 31 TE 6165', '')).toBeNull();
    expect(matchSpan('AP 31 TE 6165', '   ')).toBeNull();
    expect(matchSpan(null, '6165')).toBeNull();
    expect(matchesSearch('AP 31 TE 6165', '6165')).toBe(true);
    expect(matchesSearch('AP 31 TE 6165', '6166')).toBe(false);
  });
});

describe('highlightParts', () => {
  it('cuts the text around the hit', () => {
    expect(highlightParts('AP 31 TE 6165', '6165')).toEqual([
      { text: 'AP 31 TE ', hit: false },
      { text: '6165', hit: true },
    ]);
    expect(highlightParts('#SMT181', 'smt')).toEqual([
      { text: '#', hit: false },
      { text: 'SMT', hit: true },
      { text: '181', hit: false },
    ]);
  });

  it('leaves the text whole when there is no hit', () => {
    expect(highlightParts('Ramesh', 'manoj')).toEqual([
      { text: 'Ramesh', hit: false },
    ]);
    expect(highlightParts('Ramesh', '')).toEqual([{ text: 'Ramesh', hit: false }]);
    expect(highlightParts('', 'x')).toEqual([]);
  });

  it('marks the match in a rendered row', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <HighlightText text="AP 31 TE 6165" query="6165" />,
      );
    });
    const texts = tree.root.findAllByType(Text);
    // The outer line, and one nested run for the hit.
    expect(texts).toHaveLength(2);
    expect(texts[1].props.children).toBe('6165');
    expect(texts[1].props.style).toMatchObject({ backgroundColor: expect.any(String) });
  });
});

describe('Track visibility', () => {
  it('counts the two states on the live map as live', () => {
    expect(isLiveTripStatus('IN_TRANSIT')).toBe(true);
    expect(isLiveTripStatus('SCHEDULED')).toBe(true);
    expect(isLiveTripStatus('in_transit')).toBe(true);
    expect(isLiveTripStatus('DELIVERED')).toBe(false);
    expect(isLiveTripStatus('CANCELLED')).toBe(false);
    expect(isLiveTripStatus(undefined)).toBe(false);
  });

  it('tracks a live trip row, not a closed one', () => {
    expect(tripTrackId({ id: 't1', status: 'IN_TRANSIT' })).toBe('t1');
    expect(tripTrackId({ id: 't1', status: 'SCHEDULED' })).toBe('t1');
    expect(tripTrackId({ id: 't1', status: 'DELIVERED' })).toBeNull();
    expect(tripTrackId({ id: 't1', status: 'CANCELLED' })).toBeNull();
    expect(tripTrackId({ id: '', status: 'IN_TRANSIT' })).toBeNull();
    expect(tripTrackId(null)).toBeNull();
  });

  it('tracks a booking only through a live trip', () => {
    expect(bookingTrackId({ trip: { id: 't2', status: 'IN_TRANSIT' } })).toBe('t2');
    expect(bookingTrackId({ trip: { id: 't2', status: 'DELIVERED' } })).toBeNull();
    expect(bookingTrackId({ trip: null })).toBeNull();
    expect(bookingTrackId({})).toBeNull();
  });

  it('tracks a vehicle on a live trip', () => {
    expect(
      vehicleTrackId({
        liveTrip: { id: 't3', reference: 'SMT181', status: 'IN_TRANSIT', deliveredAt: null },
      } as never),
    ).toBe('t3');
    // The server only attaches a live trip, so no status is taken at its word.
    expect(vehicleTrackId({ liveTrip: { id: 't3' } })).toBe('t3');
    expect(vehicleTrackId({ liveTrip: { id: 't3', status: 'DELIVERED' } })).toBeNull();
    expect(vehicleTrackId({ liveTrip: null })).toBeNull();
    expect(vehicleTrackId({})).toBeNull();
  });

  it('tracks a search result that carries a live trip', () => {
    expect(
      hitTrackId({
        live: { tripId: 't4', status: 'IN_TRANSIT' },
      }),
    ).toBe('t4');
    expect(hitTrackId({ live: { tripId: 't4' } })).toBe('t4');
    expect(hitTrackId({ live: { tripId: 't4', status: 'CANCELLED' } })).toBeNull();
    expect(hitTrackId({ live: { tripId: '' } })).toBeNull();
    expect(hitTrackId({ live: null })).toBeNull();
    expect(hitTrackId({})).toBeNull();
  });
});

describe('noMatchTitle', () => {
  it('names the list and the term', () => {
    expect(noMatchTitle('trip', ' 6165 ')).toBe('No trip matches “6165”');
  });
});
