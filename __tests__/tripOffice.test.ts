/**
 * The office's trip and booking helpers: the load facts on Trip Details, the
 * completion review's split of the papers, server paging for the lists, the
 * form rules mirrored from the API's DTOs, a booking's activity, the list
 * exports, one day's GPS trail, and the driver pool for dispatch.
 */
import { bookingLog, bookedBy, rejectReasonOf } from '../src/utils/bookingLog';
import {
  DEFAULT_COMPANY_NAME,
  approvalNoteError,
  companyNameFrom,
  deliveryRemarks,
  expenseBreakdown,
  rejectReasonError,
} from '../src/utils/officeForms';
import {
  bookingTabCounts,
  bookingTabOf,
  hasMore,
  listQuery,
  mergePage,
  tripTabCounts,
} from '../src/utils/listPaging';
import {
  cancelReasonOf,
  loadFacts,
  loadedTonsOf,
  reviewDocuments,
  tonsLabel,
  vehicleFacts,
} from '../src/utils/tripFacts';
import { bookingsTable, exportFileBase, tripsTable, tripStatusText } from '../src/utils/listExports';
import { istDayOf, readDayTrail, runDays, trailSummary } from '../src/utils/dayTrail';
import { assignablePool, isOffDutyRefusal, poolLabel } from '../src/utils/driverPool';

describe('trip facts', () => {
  const trip = {
    status: 'IN_TRANSIT',
    booking: {
      reference: 'SMB214',
      material: 'Steel pipes',
      weightTons: '12.5',
      pickupAt: '2026-09-28T00:00:00.000Z',
      timeSlot: 'Morning',
    },
    vehicle: { type: '17 Ft Truck', capacity: '9 Ton', make: 'Tata', model: 'LPT', year: 2021 },
    events: [
      { stage: 'PICKUP_COMPLETED', note: 'Loaded 12.2 Ton · Confirmed by the office', occurredAt: '2026-09-28T06:00:00Z' },
    ],
  };

  it('lists the load, with the weight as loaded beside the declared one', () => {
    const rows = Object.fromEntries(loadFacts(trip).map(r => [r.label, r.value]));
    expect(rows.Booking).toBe('#SMB214');
    expect(rows.Material).toBe('Steel pipes');
    expect(rows['Declared weight']).toBe('12.5 t');
    expect(rows['Loaded weight']).toBe('12.2 t');
    expect(rows['Pickup date']).toMatch(/2026, Morning$/);
    expect(rows.Units).toBeUndefined();
  });

  it('reads the loaded weight only from the pickup note', () => {
    expect(loadedTonsOf(trip.events)).toBe(12.2);
    expect(loadedTonsOf([{ stage: 'PICKUP_COMPLETED', note: 'Confirmed by the office' }])).toBeNull();
    expect(loadedTonsOf([])).toBeNull();
    expect(tonsLabel(0)).toBe('');
  });

  it('describes the lorry beyond its plate', () => {
    expect(vehicleFacts(trip)).toEqual([
      { label: 'Type', value: '17 Ft Truck' },
      { label: 'Capacity', value: '9 Ton' },
      { label: 'Make', value: 'Tata' },
      { label: 'Model / Year', value: 'LPT · 2021' },
    ]);
  });

  it('gives a cancelled trip its reason, from the column or the event', () => {
    expect(cancelReasonOf({ status: 'CANCELLED', cancelReason: 'Customer postponed' })).toBe(
      'Customer postponed',
    );
    expect(
      cancelReasonOf({
        status: 'CANCELLED',
        events: [{ stage: 'CANCELLED', note: 'Lorry broke down' }],
      }),
    ).toBe('Lorry broke down');
    expect(cancelReasonOf({ status: 'IN_TRANSIT', cancelReason: 'x' })).toBeNull();
  });

  it('splits the papers for the completion review', () => {
    const split = reviewDocuments([
      { id: '1', kind: 'POD', name: 'pod.jpg', fileUrl: '/u/pod.jpg' },
      { id: '2', kind: 'OTHER', name: 'loading.png', fileUrl: '/u/l.png' },
      { id: '3', kind: 'EWAY', name: 'eway.pdf', fileUrl: '/u/e.pdf' },
    ]);
    expect(split.delivery.map(d => d.id)).toEqual(['1']);
    expect(split.loading.map(d => d.id)).toEqual(['2']);
    expect(split.papers.map(d => d.id)).toEqual(['3']);
  });
});

describe('list paging', () => {
  it('sends only the filters that are set, capped at the API limit', () => {
    expect(listQuery({ page: 2, limit: 500, status: '', search: '  ', from: '', to: '' })).toEqual({
      page: 2,
      limit: 100,
    });
    expect(
      listQuery({ page: 1, limit: 20, status: 'IN_TRANSIT', search: ' SMT1 ', from: '2026-09-01', to: '2026-09-30' }),
    ).toEqual({
      page: 1,
      limit: 20,
      status: 'IN_TRANSIT',
      search: 'SMT1',
      from: '2026-09-01',
      to: '2026-09-30',
    });
  });

  it('adds a page without drawing a shifted row twice', () => {
    expect(mergePage([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }])).toEqual([
      { id: 'a' },
      { id: 'b' },
      { id: 'c' },
    ]);
    expect(hasMore(20, 45)).toBe(true);
    expect(hasMore(45, 45)).toBe(false);
  });

  it('reads the trip badges from the server’s own keys', () => {
    expect(
      tripTabCounts({ all: 40, inTransit: 5, scheduled: 3, delivered: 30, cancelled: 2 }),
    ).toEqual({ all: 40, transit: 5, scheduled: 3, delivered: 30, cancelled: 2 });
    expect(tripTabCounts({ inTransit: 1, delivered: 2 }).all).toBe(3);
    expect(tripTabCounts(undefined).all).toBe(0);
  });

  it('sums the booking badges, which are keyed by status', () => {
    const counts = bookingTabCounts({ PENDING: 4, APPROVED: 2, COMPLETED: 10, REJECTED: 1 });
    expect(counts).toEqual({
      all: 17,
      pending: 4,
      approved: 2,
      completed: 10,
      cancelled: 0,
      rejected: 1,
    });
    expect(bookingTabOf('rejected')).toBe('rejected');
    expect(bookingTabOf('WEIRD')).toBeNull();
  });
});

describe('office form rules', () => {
  it('requires a real rejection reason (3–300)', () => {
    expect(rejectReasonError('')).toMatch(/customer is told/);
    expect(rejectReasonError('no')).not.toBeNull();
    expect(rejectReasonError('No lorry free')).toBeNull();
    expect(rejectReasonError('x'.repeat(301))).toMatch(/300/);
  });

  it('allows a blank approval note, not a one-letter one', () => {
    expect(approvalNoteError('')).toBeNull();
    expect(approvalNoteError('k')).not.toBeNull();
    expect(approvalNoteError('LR re-taken')).toBeNull();
  });

  it('folds the designation into the remarks', () => {
    expect(deliveryRemarks(' Store Manager ', 'back gate')).toBe('Store Manager · back gate');
    expect(deliveryRemarks('', 'back gate')).toBe('back gate');
    expect(deliveryRemarks('', '')).toBe('');
  });

  it('names the company from Settings, with the default as the fallback', () => {
    expect(companyNameFrom({ company: { name: ' Vizag Movers ' } })).toBe('Vizag Movers');
    expect(companyNameFrom({ company: { name: '' } })).toBe(DEFAULT_COMPANY_NAME);
    expect(companyNameFrom(null)).toBe(DEFAULT_COMPANY_NAME);
  });

  it('lists expenses by category, largest first', () => {
    expect(expenseBreakdown({ TOLL: 300, FUEL: '4200', FOOD: 0 })).toEqual([
      { category: 'FUEL', label: 'Fuel', amount: 4200 },
      { category: 'TOLL', label: 'Toll', amount: 300 },
    ]);
  });
});

describe('booking activity', () => {
  it('tells the story in order, with the rejection reason', () => {
    const log = bookingLog({
      status: 'REJECTED',
      createdAt: '2026-09-29T08:00:00Z',
      decidedAt: '2026-09-29T09:00:00Z',
      rejectReason: 'No 17 Ft truck free',
      customer: { company: 'Sri Sai Traders' },
    });
    expect(log.map(e => e.label)).toEqual(['Booking placed', 'Rejected by office']);
    expect(log[0].note).toBe('by Sri Sai Traders');
    expect(log[1].note).toBe('No 17 Ft truck free');
    expect(log[1].tone).toBe('red');
  });

  it('carries the trip’s events after the placement', () => {
    const log = bookingLog({
      status: 'COMPLETED',
      createdAt: '2026-09-29T08:00:00Z',
      customer: { contactName: 'Ravi' },
      trip: {
        events: [
          { id: 'e2', stage: 'DELIVERED', label: 'Delivered', occurredAt: '2026-09-30T08:00:00Z' },
          { id: 'e1', stage: 'EMERGENCY', label: 'SOS', occurredAt: '2026-09-29T12:00:00Z' },
        ],
      },
    });
    expect(log.map(e => e.key)).toEqual(['placed', 'e1', 'e2']);
    expect(log[1].tone).toBe('red');
    expect(log[2].tone).toBe('green');
  });

  it('knows who booked, and the reason only on a rejected one', () => {
    expect(bookedBy({ customer: { user: { name: 'Anil' } } })).toBe('Anil');
    expect(rejectReasonOf({ status: 'PENDING', rejectReason: 'x' })).toBeNull();
    expect(rejectReasonOf({ status: 'REJECTED', rejectReason: ' Late ' })).toBe('Late');
  });
});

describe('list exports', () => {
  it('writes trips with the list’s own words', () => {
    const table = tripsTable([
      {
        reference: 'SMT9',
        status: 'IN_TRANSIT',
        deliveredAt: '2026-09-30T08:00:00Z',
        booking: { pickupPlace: 'Vizag', dropPlace: 'Hyderabad', customer: { company: 'ACME' } },
        driver: { user: { name: 'Ravi' } },
        vehicle: { registration: 'AP31US7777' },
      },
    ]);
    expect(table.headers[0]).toBe('Trip ID');
    expect(table.rows[0].slice(0, 5)).toEqual(['SMT9', 'ACME', 'Vizag → Hyderabad', 'Ravi', 'AP31US7777']);
    expect(table.rows[0][6]).toBe('Delivered · awaiting completion');
    expect(tripStatusText({ status: 'CANCELLED' })).toBe('Cancelled');
  });

  it('writes bookings with load and date', () => {
    const table = bookingsTable([
      {
        reference: 'SMB1',
        status: 'PENDING',
        material: 'Rice',
        weightTons: 5,
        pickupPlace: 'A',
        dropPlace: 'B',
        customer: { company: 'Kisan' },
      },
    ]);
    expect(table.rows[0]).toEqual(['SMB1', 'Kisan', 'A → B', 'Rice · 5 t', '', 'PENDING']);
  });

  it('dates the file name', () => {
    expect(exportFileBase('trips', new Date(2026, 8, 30))).toBe('smt-trips-2026-09-30');
  });
});

describe('day trail', () => {
  it('keeps real fixes in time order and drops junk', () => {
    const trail = readDayTrail({
      date: '2026-09-30',
      positions: [
        { lat: 17.7, lng: 83.3, recordedAt: '2026-09-30T05:00:00Z', speedKph: 40 },
        { lat: 17.6, lng: 83.2, recordedAt: '2026-09-30T02:00:00Z' },
        { lat: 0, lng: 0, recordedAt: '2026-09-30T03:00:00Z' },
        { lat: 'x', lng: 83, recordedAt: '2026-09-30T03:00:00Z' },
        { lat: 17.5, lng: 83.1 },
      ],
      trips: [{ reference: 'SMT9' }],
    });
    expect(trail.fixes.map(f => f.at)).toEqual([
      '2026-09-30T02:00:00Z',
      '2026-09-30T05:00:00Z',
    ]);
    expect(trail.trips).toEqual(['SMT9']);
    expect(trailSummary(trail)).toMatch(/^2 fixes · 7:30 am → 10:30 am$/i);
    expect(trailSummary(null)).toBe('No GPS fixes on this day');
  });

  it('dates in India time and lists the days on the road', () => {
    expect(istDayOf('2026-09-29T20:00:00Z')).toBe('2026-09-30');
    expect(
      runDays({ startedAt: '2026-09-27T04:00:00Z', deliveredAt: '2026-09-29T10:00:00Z' }, '2026-09-30'),
    ).toEqual(['2026-09-27', '2026-09-28', '2026-09-29']);
    expect(runDays({ startedAt: '2026-09-29T04:00:00Z' }, '2026-09-30')).toEqual([
      '2026-09-29',
      '2026-09-30',
    ]);
    expect(runDays(null, '2026-09-30')).toEqual(['2026-09-30']);
    expect(runDays({ startedAt: '2026-08-01T04:00:00Z' }, '2026-09-30', 3)).toEqual([
      '2026-09-28',
      '2026-09-29',
      '2026-09-30',
    ]);
  });
});

describe('driver pool', () => {
  it('offers the free drivers first, then the off-duty ones, tagged', () => {
    const pool = assignablePool(
      [{ id: 'a', status: 'ONLINE' }],
      [
        { id: 'a', status: 'OFFLINE' },
        { id: 'b', status: 'OFFLINE' },
        { id: 'c', status: 'ON_TRIP' },
      ],
    );
    expect(pool.map(d => [d.id, d.offDuty])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(poolLabel('Ravi', pool[1])).toBe('Ravi — off duty');
    expect(poolLabel('Anil', pool[0])).toBe('Anil — online');
  });

  it('knows the server’s off-duty refusal, so the office is offered "Assign anyway"', () => {
    // Word for word what bookings.service sends when assignOffDuty is missing.
    expect(
      isOffDutyRefusal('Ravi Kumar has signed off. Assign anyway to call them back on duty.'),
    ).toBe(true);
    expect(isOffDutyRefusal('Ravi is off duty')).toBe(true);
    expect(isOffDutyRefusal('Ravi is off-duty')).toBe(true);
    expect(isOffDutyRefusal('Ravi Kumar is already on trip SMT12')).toBe(false);
    expect(isOffDutyRefusal('AP31US7777 is already on trip SMT12')).toBe(false);
    expect(isOffDutyRefusal(undefined)).toBe(false);
  });
});
