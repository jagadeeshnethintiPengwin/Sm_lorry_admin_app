/**
 * The fleet lists' paging and filters: whether another page exists, how a new
 * page joins the rows on screen, when a scroll should ask for it, reading every
 * page for an export, the query each list sends (nothing blank, no "all"), the
 * plate search packing, and which vehicle statuses a save may send.
 */
import {
  fetchAllPages,
  hasMorePages,
  mergeById,
  nearBottom,
  showingLine,
  type ListPage,
} from '../src/utils/paging';
import {
  listParams,
  statusChange,
  statusLocked,
  vehicleSearchTerm,
  VEHICLE_STATUS_OPTIONS,
} from '../src/utils/fleetLists';

describe('hasMorePages', () => {
  it('trusts the server’s page and pageCount first', () => {
    expect(hasMorePages({ page: 1, pageCount: 3, total: 70 }, 30, 30, 30)).toBe(true);
    expect(hasMorePages({ page: 3, pageCount: 3, total: 70 }, 70, 10, 30)).toBe(false);
  });

  it('falls back to the total, then to a short page', () => {
    expect(hasMorePages({ total: 45 }, 30, 30, 30)).toBe(true);
    expect(hasMorePages({ total: 30 }, 30, 30, 30)).toBe(false);
    expect(hasMorePages(undefined, 30, 30, 30)).toBe(true);
    expect(hasMorePages(undefined, 42, 12, 30)).toBe(false);
  });
});

describe('mergeById', () => {
  it('appends the next page without drawing a record twice', () => {
    const merged = mergeById(
      [{ id: 'a' }, { id: 'b' }],
      [{ id: 'b' }, { id: 'c' }],
    );
    expect(merged.map(r => r.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('nearBottom', () => {
  const at = (y: number) => ({
    layoutMeasurement: { height: 600 },
    contentOffset: { y },
    contentSize: { height: 2000 },
  });

  it('fires within the threshold of the end, not before', () => {
    expect(nearBottom(at(100))).toBe(false);
    expect(nearBottom(at(1200))).toBe(true);
    expect(nearBottom({ ...at(0), contentSize: { height: 0 } })).toBe(false);
  });
});

describe('fetchAllPages', () => {
  it('reads until the server says there is no more', async () => {
    const calls: number[] = [];
    const fetchPage = async (page: number): Promise<ListPage<{ id: number }>> => {
      calls.push(page);
      const items = page < 3 ? [{ id: page * 10 }, { id: page * 10 + 1 }] : [{ id: 99 }];
      return { items, meta: { page, pageCount: 3, total: 5 } };
    };
    const rows = await fetchAllPages(fetchPage, 2);
    expect(calls).toEqual([1, 2, 3]);
    expect(rows).toHaveLength(5);
  });

  it('stops at the page cap however large the total claims to be', async () => {
    const fetchPage = async (page: number) => ({
      items: [{ id: page }],
      meta: { page, pageCount: 1000 },
    });
    const rows = await fetchAllPages(fetchPage, 1, 4);
    expect(rows).toHaveLength(4);
  });
});

describe('showingLine', () => {
  it('says how much of the list is on screen', () => {
    expect(showingLine(30, 134, 'vehicles')).toBe('Showing 30 of 134 vehicles');
    expect(showingLine(12, 12, 'drivers')).toBe('12 drivers');
    expect(showingLine(0, 0, 'drivers')).toBe('');
  });
});

describe('listParams', () => {
  it('sends a filter only when it narrows something', () => {
    expect(
      listParams(2, 30, {
        status: 'all',
        type: 'Tata Ace',
        documents: 'expired',
        search: '  ',
        from: undefined,
        state: null,
      }),
    ).toEqual({ page: 2, limit: 30, type: 'Tata Ace', documents: 'expired' });
  });
});

describe('vehicleSearchTerm', () => {
  it('packs a spaced plate so it matches the stored registration', () => {
    expect(vehicleSearchTerm('AP 31 xx')).toBe('AP31XX');
    expect(vehicleSearchTerm('ts-09 ab 1234')).toBe('TS09AB1234');
  });

  it('leaves a make or model as typed', () => {
    expect(vehicleSearchTerm(' Tata Motors ')).toBe('Tata Motors');
    expect(vehicleSearchTerm('LPT 1109')).toBe('LPT 1109');
  });
});

describe('vehicle status on save', () => {
  it('never offers In Trip by hand', () => {
    expect(VEHICLE_STATUS_OPTIONS.map(o => o.value)).toEqual(['AVAILABLE', 'MAINTENANCE']);
  });

  it('sends a status only when it changed', () => {
    expect(statusChange('AVAILABLE', 'MAINTENANCE')).toBe('MAINTENANCE');
    expect(statusChange('MAINTENANCE', 'AVAILABLE')).toBe('AVAILABLE');
    expect(statusChange('AVAILABLE', 'AVAILABLE')).toBeUndefined();
  });

  it('leaves a lorry on a trip alone — the server would refuse it', () => {
    expect(statusLocked('IN_TRIP')).toBe(true);
    expect(statusChange('IN_TRIP', 'MAINTENANCE')).toBeUndefined();
    expect(statusChange('AVAILABLE', 'IN_TRIP')).toBeUndefined();
  });
});
