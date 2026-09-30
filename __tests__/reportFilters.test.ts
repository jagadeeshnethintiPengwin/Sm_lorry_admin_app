/**
 * Report tables narrowed on the phone as the web report screen narrows them:
 * search, a status, and a range on the report's own date — and the report
 * catalogue wiring the right date and status to each report.
 */
import {
  filterReportRows,
  rangeBounds,
  statusOptions,
} from '../src/utils/reportFilters';
import { reportDefByKind } from '../src/screens/reportDefs';

type Row = { name: string; status: string; at: string | null };

const rows: Row[] = [
  { name: 'AP31 A', status: 'AVAILABLE', at: '2026-09-01T10:00:00.000Z' },
  { name: 'AP31 B', status: 'IN_TRIP', at: '2026-09-15T10:00:00.000Z' },
  { name: 'TS09 C', status: 'AVAILABLE', at: '2026-09-30T10:00:00.000Z' },
  { name: 'TS09 D', status: '—', at: null },
];

const accessors = {
  search: (r: Row) => r.name,
  status: (r: Row) => r.status,
  date: (r: Row) => r.at,
};

const all = { query: '', status: 'all', range: {} };

describe('filterReportRows', () => {
  it('keeps everything with no filter set, dateless rows included', () => {
    expect(filterReportRows(rows, accessors, all)).toHaveLength(4);
  });

  it('searches case-insensitively', () => {
    expect(
      filterReportRows(rows, accessors, { ...all, query: 'ts09' }).map(
        r => r.name,
      ),
    ).toEqual(['TS09 C', 'TS09 D']);
  });

  it('filters on a status, and treats blank as every status', () => {
    expect(
      filterReportRows(rows, accessors, { ...all, status: 'AVAILABLE' }),
    ).toHaveLength(2);
    expect(
      filterReportRows(rows, accessors, { ...all, status: '' }),
    ).toHaveLength(4);
  });

  it('narrows on the date, inclusive of both whole days, dropping dateless rows', () => {
    const inRange = filterReportRows(rows, accessors, {
      ...all,
      range: { from: '2026-09-01', to: '2026-09-15' },
    });
    expect(inRange.map(r => r.name)).toEqual(['AP31 A', 'AP31 B']);
  });

  it('accepts an open-ended range', () => {
    expect(
      filterReportRows(rows, accessors, {
        ...all,
        range: { from: '2026-09-10' },
      }).map(r => r.name),
    ).toEqual(['AP31 B', 'TS09 C']);
  });

  it('ignores a status filter on a report that has no status', () => {
    expect(
      filterReportRows(
        rows,
        { search: accessors.search },
        { ...all, status: 'AVAILABLE' },
      ),
    ).toHaveLength(4);
  });
});

describe('rangeBounds', () => {
  it('runs from the start of `from` to the end of `to`', () => {
    const { from, to } = rangeBounds({ from: '2026-09-01', to: '2026-09-01' });
    expect(to! - from!).toBe(24 * 60 * 60 * 1000 - 1);
  });

  it('answers null for an open or unreadable end', () => {
    expect(rangeBounds({})).toEqual({ from: null, to: null });
    expect(rangeBounds({ from: 'not-a-date' }).from).toBeNull();
  });
});

describe('statusOptions', () => {
  it('lists each status once, sorted, without the dash', () => {
    expect(statusOptions(rows, accessors.status)).toEqual([
      'AVAILABLE',
      'IN_TRIP',
    ]);
    expect(statusOptions(rows, undefined)).toEqual([]);
  });
});

describe('report catalogue', () => {
  it('filters trips and invoices on the delivered date', () => {
    const trips = reportDefByKind('trips')!;
    expect(trips.dateLabel).toBe('Delivered');
    expect(trips.date?.({ deliveredAt: '2026-09-02T00:00:00.000Z' })).toBe(
      '2026-09-02T00:00:00.000Z',
    );
    expect(trips.status).toBeUndefined();
    expect(reportDefByKind('invoice')!.dateLabel).toBe('Delivered');
  });

  it('gives vehicles and drivers a status filter and their own dates', () => {
    const vehicles = reportDefByKind('vehicles')!;
    const drivers = reportDefByKind('drivers')!;
    expect(vehicles.status?.({ status: 'AVAILABLE' })).toBe('AVAILABLE');
    expect(vehicles.dateLabel).toBe('Added');
    expect(drivers.status?.({ status: 'ON_TRIP' })).toBe('ON_TRIP');
    expect(drivers.dateLabel).toBe('Joined');
    expect(drivers.date?.({ joinedAt: null })).toBeNull();
  });

  it('dates customers by when they joined, without a status', () => {
    const customers = reportDefByKind('customers')!;
    expect(customers.dateLabel).toBe('Since');
    expect(customers.status).toBeUndefined();
  });
});
