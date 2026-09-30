/**
 * The Trips and Bookings lists' paging hook: page one on a filter, the next
 * page merged without doubles, and — the case that matters when typing into
 * the search box — a slow answer to an older filter never overwriting the
 * rows for the newer one.
 */
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { useServerPages, type ServerPages } from '../src/hooks/useServerPages';
import type { Page } from '../src/utils/listPaging';

type Row = { id: string };

const page = (items: Row[], total: number, n = 1): Page<Row> => ({
  items,
  total,
  page: n,
  counts: { all: total },
});

let latest: ServerPages<Row> | null = null;

const Probe: React.FC<{
  filter: string;
  fetchPage: (filter: string, n: number) => Promise<Page<Row>>;
}> = ({ filter, fetchPage }) => {
  latest = useServerPages<Row>(n => fetchPage(filter, n), [filter]);
  return null;
};

const flush = () => act(async () => {
  await Promise.resolve();
});

describe('useServerPages', () => {
  it('reads page one, then merges the next page without doubles', async () => {
    const fetchPage = jest.fn((_: string, n: number) =>
      Promise.resolve(
        n === 1
          ? page([{ id: 'a' }, { id: 'b' }], 3)
          : page([{ id: 'b' }, { id: 'c' }], 3, 2),
      ),
    );
    await act(async () => {
      TestRenderer.create(<Probe filter="all" fetchPage={fetchPage} />);
    });
    await flush();
    expect(latest?.items.map(r => r.id)).toEqual(['a', 'b']);
    expect(latest?.hasMore).toBe(true);
    expect(latest?.counts).toEqual({ all: 3 });

    await act(async () => {
      latest?.loadMore();
    });
    await flush();
    expect(fetchPage).toHaveBeenLastCalledWith('all', 2);
    expect(latest?.items.map(r => r.id)).toEqual(['a', 'b', 'c']);
    expect(latest?.hasMore).toBe(false);
  });

  it('drops a late answer to an older filter', async () => {
    let releaseOld: (value: Page<Row>) => void = () => undefined;
    const fetchPage = jest.fn((filter: string) =>
      filter === 'old'
        ? new Promise<Page<Row>>(resolve => {
            releaseOld = resolve;
          })
        : Promise.resolve(page([{ id: 'new' }], 1)),
    );
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(<Probe filter="old" fetchPage={fetchPage} />);
    });
    await act(async () => {
      renderer?.update(<Probe filter="new" fetchPage={fetchPage} />);
    });
    await flush();
    expect(latest?.items.map(r => r.id)).toEqual(['new']);

    await act(async () => {
      releaseOld(page([{ id: 'stale' }], 1));
    });
    await flush();
    expect(latest?.items.map(r => r.id)).toEqual(['new']);
    expect(latest?.loading).toBe(false);
  });

  it('keeps the error for a failed first read', async () => {
    const fetchPage = jest.fn(() => Promise.reject(new Error('Server down')));
    await act(async () => {
      TestRenderer.create(<Probe filter="x" fetchPage={fetchPage} />);
    });
    await flush();
    expect(latest?.error).toBe('Server down');
    expect(latest?.items).toEqual([]);
  });
});
