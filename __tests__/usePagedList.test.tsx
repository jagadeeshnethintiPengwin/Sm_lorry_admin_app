/**
 * The fleet lists' paging hook, driven the way a screen drives it: page 1 on
 * mount, the next page appended on `loadMore` (without doubles, and only once
 * however often a scroll asks), a fresh page 1 when a filter changes — and a
 * slow page 2 for the old filter dropped rather than appended to the new list.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: () => undefined,
}));

import { usePagedList, type PagedState } from '../src/hooks/usePagedList';
import type { ListPage } from '../src/utils/paging';

type Row = { id: string };

/** A promise the test resolves by hand, to hold a page "in flight". */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

const pageOf = (ids: string[], page: number, pageCount: number): ListPage<Row> => ({
  items: ids.map(id => ({ id })),
  meta: { page, pageCount, total: pageCount * 2, counts: { all: pageCount * 2 } },
});

function mount(
  fetchPage: (page: number, limit: number) => Promise<ListPage<Row>>,
  filter: string,
) {
  const seen: { current: PagedState<Row> | null } = { current: null };
  const Probe: React.FC<{ f: string }> = ({ f }) => {
    seen.current = usePagedList<Row>(fetchPage, [f], 2);
    return null;
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Probe f={filter} />);
  });
  return {
    get state() {
      return seen.current as PagedState<Row>;
    },
    rerender: (f: string) =>
      act(() => {
        renderer.update(<Probe f={f} />);
      }),
  };
}

const flush = () => act(async () => {});

describe('usePagedList', () => {
  it('reads page 1, then appends page 2 once, without doubles', async () => {
    const fetchPage = jest.fn(async (page: number) =>
      page === 1 ? pageOf(['a', 'b'], 1, 2) : pageOf(['b', 'c'], 2, 2),
    );
    const list = mount(fetchPage, 'all');
    await flush();

    expect(fetchPage).toHaveBeenCalledWith(1, 2);
    expect(list.state.items.map(r => r.id)).toEqual(['a', 'b']);
    expect(list.state.hasMore).toBe(true);
    expect(list.state.meta?.counts).toEqual({ all: 4 });

    // A scroll asks several times before the first answer lands.
    act(() => {
      list.state.loadMore();
      list.state.loadMore();
      list.state.loadMore();
    });
    await flush();

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(list.state.items.map(r => r.id)).toEqual(['a', 'b', 'c']);
    expect(list.state.hasMore).toBe(false);
  });

  it('starts again at page 1 when a filter changes, dropping the old page 2', async () => {
    const slowPage2 = deferred<ListPage<Row>>();
    let firstReads = 0;
    const fetchPage = jest.fn((page: number): Promise<ListPage<Row>> => {
      if (page === 2) {
        return slowPage2.promise;
      }
      firstReads += 1;
      // The first page 1 is the old filter's; the second, the new one's.
      return Promise.resolve(firstReads > 1 ? pageOf(['x'], 1, 1) : pageOf(['a', 'b'], 1, 2));
    });
    const list = mount(fetchPage, 'all');
    await flush();

    act(() => list.state.loadMore());
    list.rerender('MAINTENANCE');
    await flush();
    expect(list.state.items.map(r => r.id)).toEqual(['x']);

    // The old filter's page 2 arrives late — and must not land.
    await act(async () => {
      slowPage2.resolve(pageOf(['c', 'd'], 2, 2));
    });
    expect(list.state.items.map(r => r.id)).toEqual(['x']);
    expect(list.state.loadingMore).toBe(false);
  });

  it('reports a failed read and recovers on refetch', async () => {
    let fail = true;
    const fetchPage = jest.fn(async () => {
      if (fail) {
        throw new Error('Network down');
      }
      return pageOf(['a'], 1, 1);
    });
    const list = mount(fetchPage, 'all');
    await flush();
    expect(list.state.error).toBe('Network down');
    expect(list.state.loading).toBe(false);

    fail = false;
    act(() => list.state.refetch());
    await flush();
    expect(list.state.error).toBeNull();
    expect(list.state.items).toEqual([{ id: 'a' }]);
  });
});
