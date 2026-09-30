/**
 * The notification feed's filters: category tabs whose counts agree with the
 * rows they open on, and "unread only".
 */
import {
  FEED_TABS,
  categoryOf,
  feedCounts,
  filterFeed,
} from '../src/utils/notificationFeed';

const rows = [
  { id: 'a', category: 'BOOKINGS', unread: true },
  { id: 'b', category: 'bookings', unread: false },
  { id: 'c', category: 'GPS', unread: true },
  { id: 'd', category: 'TRIPS', unread: false },
  { id: 'e', category: 'WALLET', unread: true },
  { id: 'f', category: undefined as unknown as string, unread: false },
];

describe('categoryOf', () => {
  it('upper-cases what the server sent and falls back to SYSTEM', () => {
    expect(categoryOf('gps')).toBe('GPS');
    expect(categoryOf('')).toBe('SYSTEM');
    expect(categoryOf(null)).toBe('SYSTEM');
    expect(categoryOf('SOMETHING_NEW')).toBe('SYSTEM');
  });
});

describe('feedCounts', () => {
  it('counts every row under All and each under its own category', () => {
    const counts = feedCounts(rows, false);
    expect(counts.ALL).toBe(6);
    expect(counts.BOOKINGS).toBe(2);
    expect(counts.GPS).toBe(1);
    expect(counts.TRIPS).toBe(1);
    expect(counts.WALLET).toBe(1);
    expect(counts.SYSTEM).toBe(1);
  });

  it('counts only unread rows while the unread filter is on', () => {
    const counts = feedCounts(rows, true);
    expect(counts.ALL).toBe(3);
    expect(counts.BOOKINGS).toBe(1);
    expect(counts.TRIPS).toBe(0);
  });
});

describe('filterFeed', () => {
  it('shows a tab its own rows, whatever case the category arrived in', () => {
    expect(filterFeed(rows, 'BOOKINGS', false).map(r => r.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('combines the tab with unread only', () => {
    expect(filterFeed(rows, 'BOOKINGS', true).map(r => r.id)).toEqual(['a']);
    expect(filterFeed(rows, 'ALL', true).map(r => r.id)).toEqual([
      'a',
      'c',
      'e',
    ]);
  });

  it('opens each tab on exactly the number it is labelled with', () => {
    for (const unreadOnly of [false, true]) {
      const counts = feedCounts(rows, unreadOnly);
      for (const tab of FEED_TABS) {
        expect(filterFeed(rows, tab.key, unreadOnly)).toHaveLength(
          counts[tab.key],
        );
      }
    }
  });
});
