/**
 * The fleet, people, papers, reports and settings rules the admin app now
 * shares with the web panel — each pure piece the screens are built on, and
 * the response guards in front of the reads that were taken on trust.
 */
jest.mock('../src/services/api.client', () => ({
  API_ORIGIN: 'https://api.test',
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

import { apiClient } from '../src/services/api.client';
import { canRevoke, REVOKE_NOTE } from '../src/utils/docReview';
import {
  addressFromPlace,
  addressWithPin,
  customerDraftOf,
  customerEditChanges,
  newCustomerProblem,
  stateFromPlace,
} from '../src/utils/customerForm';
import { CUSTOMER_STATES, liveTripLine } from '../src/utils/fleetLists';
import { newDriverOutcome, newDriverPapers } from '../src/utils/newDriverPapers';
import {
  capacityForField,
  capacityFrom,
  capacityToStore,
  validateCapacity,
} from '../src/utils/vehicleCapacity';
import { driverCurrentTrip } from '../src/utils/fleetRecords';
import { paperEditPlan } from '../src/utils/documentUpload';
import { filterReportRows, reportPage } from '../src/utils/reportFilters';
import { cardFields, reportDefByKind } from '../src/screens/reportDefs';
import {
  DEFAULT_ALERTS,
  DEFAULT_OPERATIONS,
  alertsChanged,
  alertsOf,
  docWarningDaysOf,
  operationsChanges,
  operationsFormOf,
  operationsProblem,
  setAlertChannel,
} from '../src/utils/operationsSettings';
import {
  SMS_LOG_MODE_WARNING,
  SMS_NOT_CONFIGURED_WARNING,
  smsWarning,
} from '../src/utils/integrationNotes';
import { dayTrailOf, recordService } from '../src/services/fleetRecords.service';
import { financialYearOf, reportService } from '../src/services/report.service';
import { driverService, financeOf, tripService, vehicleService } from '../src/services/fleet.service';
import { settingsService } from '../src/services/settings.service';

const api = apiClient as unknown as Record<'get' | 'post' | 'patch' | 'put' | 'delete', jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('revoking an approved paper', () => {
  it('is offered on an approved paper only', () => {
    expect(canRevoke({ reviewStatus: 'APPROVED' })).toBe(true);
    expect(canRevoke({ reviewStatus: 'approved' })).toBe(true);
    expect(canRevoke({ reviewStatus: 'PENDING' })).toBe(false);
    expect(canRevoke({ reviewStatus: 'REJECTED' })).toBe(false);
    expect(canRevoke(null)).toBe(false);
  });

  it('says what overturning does before it is done', () => {
    expect(REVOKE_NOTE).toMatch(/sends it back to the owner/);
    expect(REVOKE_NOTE).toMatch(/can’t be assigned until a new one is approved/);
  });

  it('is the same review call as any rejection, with the reason', async () => {
    api.post.mockResolvedValue({ data: {} });
    await vehicleService.reviewDocument('vd1', 'REJECTED', 'Forged RC');
    expect(api.post).toHaveBeenCalledWith('/vehicles/documents/vd1/review', {
      status: 'REJECTED',
      note: 'Forged RC',
    });
    await driverService.reviewDocument('d1', 'dd1', 'REJECTED');
    expect(api.post).toHaveBeenLastCalledWith('/drivers/d1/documents/dd1/review', {
      status: 'REJECTED',
    });
  });
});

describe('customer form', () => {
  const before = customerDraftOf({
    company: 'Sri Sai Traders',
    contactName: 'Ravi',
    email: '',
    addressLine: '',
    city: '',
    state: '',
    gstin: null,
    user: { mobile: '+91 98765 43210' },
  });

  it('reads a record into the form, the mobile as ten digits and COMPANY by default', () => {
    expect(before.mobile).toBe('9876543210');
    expect(before.businessType).toBe('COMPANY');
    expect(before.gstin).toBe('');
  });

  it('diffs only what moved, never blanks an optional field, still sends a cleared required one', () => {
    expect(customerEditChanges(before, { ...before })).toEqual({});
    expect(customerEditChanges(before, { ...before, mobile: '+91 98765 43210' })).toEqual({});
    expect(customerEditChanges(before, { ...before, city: ' Vizag ' })).toEqual({ city: 'Vizag' });
    expect(
      customerEditChanges({ ...before, email: 'a@b.in' }, { ...before, email: '' }),
    ).toEqual({});
    expect(customerEditChanges(before, { ...before, company: '' })).toEqual({ company: '' });
    expect(customerEditChanges(before, { ...before, gstin: '36aabcs1234h1z5' })).toEqual({
      gstin: '36AABCS1234H1Z5',
    });
    expect(customerEditChanges(before, { ...before, businessType: 'INDIVIDUAL' })).toEqual({
      businessType: 'INDIVIDUAL',
    });
  });

  it('holds a new account to the web form’s rules', () => {
    const ok = {
      company: 'A',
      contactName: 'B',
      mobile: '9000000299',
      email: 'b@a.in',
      gstin: '',
    };
    expect(newCustomerProblem(ok)).toBeNull();
    expect(newCustomerProblem({ ...ok, mobile: '90000' })).toMatch(/valid mobile/);
    expect(newCustomerProblem({ ...ok, email: '' })).toBe(
      'An email is required — it becomes their sign-in.',
    );
    expect(newCustomerProblem({ ...ok, gstin: '36AAB' })).toBe('GSTIN is 15 characters.');
  });

  it('lifts a listed State out of a picked address, and keeps the PIN on the address line', () => {
    expect(stateFromPlace({ summary: 'Kompally, Medchal, Telangana' })).toBe('Telangana');
    expect(stateFromPlace({ address: 'Pune, Maharashtra, India' })).toBeNull();
    expect(addressWithPin('Plot 12, Kompally', '500014')).toBe('Plot 12, Kompally - 500014');
  });

  /*
   * A picked address fills the line, City, State and PIN from the API's own
   * parts — City stayed empty and the full address sat in the line (web B16).
   * Found end to end on Add Customer: "Banjara Hills, Hyderabad, Telangana, India".
   */
  it('splits a picked address into the line, city, state and PIN', () => {
    expect(
      addressFromPlace({
        address: 'Banjara Hills, Hyderabad, Telangana, India',
        city: 'Hyderabad',
        state: 'Telangana',
      }),
    ).toEqual({ line: 'Banjara Hills', city: 'Hyderabad', state: 'Telangana', pin: '' });
    expect(
      addressFromPlace({
        address: 'Road No. 12, Banjara Hills, Hyderabad, Telangana 500034, India',
        city: 'Hyderabad',
        state: 'Telangana',
        postalCode: '500034',
      }),
    ).toEqual({
      line: 'Road No. 12, Banjara Hills',
      city: 'Hyderabad',
      state: 'Telangana',
      pin: '500034',
    });
    // No parts from the API: the line stays whole and the State is read off it.
    expect(addressFromPlace({ address: 'Kompally, Medchal, Telangana' })).toEqual({
      line: 'Kompally, Medchal',
      city: '',
      state: 'Telangana',
      pin: '',
    });
    expect(addressWithPin('Plot 12, Kompally 500014', '500014')).toBe('Plot 12, Kompally 500014');
    expect(addressWithPin('Plot 12', '')).toBe('Plot 12');
    expect(addressWithPin('', '500014')).toBe('500014');
  });

  it('offers the web panel’s five states, in its order', () => {
    expect(CUSTOMER_STATES).toEqual([
      'Telangana',
      'Andhra Pradesh',
      'Tamil Nadu',
      'Karnataka',
      'Kerala',
    ]);
  });
});

describe('Add Driver papers', () => {
  const base = {
    licenceNumber: 'AP0420100012345',
    issuedAt: '2020-01-15',
    validTill: '2030-01-14',
    aadhaarNumber: '',
    panNumber: '',
  };

  it('files the licence details with no scan, approved as entered by the office — the web rule', () => {
    expect(newDriverPapers(base)).toEqual([
      {
        body: {
          kind: 'DL',
          number: 'AP0420100012345',
          issuedAt: '2020-01-15',
          expiresAt: '2030-01-14',
        },
        approve: true,
        note: 'Licence details entered by the office',
        label: 'licence',
      },
    ]);
  });

  it('files nothing for the licence with neither an issue date nor a scan', () => {
    expect(newDriverPapers({ ...base, issuedAt: '' })).toEqual([]);
  });

  it('sends a scan to the review queue, and approves typed numbers', () => {
    const papers = newDriverPapers({
      ...base,
      licenceScan: 'http://x/dl.jpg',
      aadhaarNumber: '1234 5678 9012',
      aadhaarScan: null,
      panNumber: 'abcde1234f',
    });
    expect(papers.map(p => [p.body.kind, p.approve])).toEqual([
      ['DL', false],
      ['AADHAAR', true],
      ['PAN', true],
    ]);
    expect(papers[0].body.fileUrl).toBe('http://x/dl.jpg');
    expect(papers[2].body.number).toBe('ABCDE1234F');
  });

  it('says what did not file and what waits for approval', () => {
    expect(newDriverOutcome('Ravi', [], [])).toBeNull();
    expect(
      newDriverOutcome('Ravi', [{ label: 'licence', message: 'That licence has already expired' }], []),
    ).toBe('Ravi was added, but the licence was not saved: That licence has already expired');
    expect(newDriverOutcome('Ravi', [], ['licence'])).toMatch(
      /The licence scan waits for your approval .* until it is approved\./,
    );
  });

  it('the save returns the paper, so it can be approved', async () => {
    api.post.mockResolvedValue({ data: { id: 'p1', kind: 'DL' } });
    await expect(driverService.saveDocument('d1', { kind: 'DL' })).resolves.toEqual({
      id: 'p1',
      kind: 'DL',
    });
    api.post.mockResolvedValue({ data: '' });
    await expect(driverService.saveDocument('d1', { kind: 'DL' })).resolves.toBeNull();
  });
});

describe('vehicle capacity in the web format', () => {
  it('reads both formats back exactly as stored', () => {
    expect(capacityForField('7 Ton')).toBe('7 Ton');
    expect(capacityForField('Small truck · 2.5 Ton')).toBe('Small truck · 2.5 Ton');
    expect(capacityForField(null)).toBe('');
  });

  it('writes text as typed, and gives a bare number its unit', () => {
    expect(capacityToStore('7')).toBe('7 Ton');
    expect(capacityToStore(' 7.5 ')).toBe('7.5 Ton');
    expect(capacityToStore('Small truck · 2.5 Ton')).toBe('Small truck · 2.5 Ton');
  });

  it('accepts a web-saved capacity, refusing only the blank, the absurd and the overlong', () => {
    expect(validateCapacity('Small truck · 2.5 Ton')).toBeUndefined();
    expect(validateCapacity('7 Ton')).toBeUndefined();
    expect(validateCapacity('')).toMatch(/Enter the capacity/);
    expect(validateCapacity('0')).toMatch(/above zero/);
    expect(validateCapacity('500')).toMatch(/too high/);
    expect(validateCapacity('x'.repeat(61))).toMatch(/60 characters/);
  });

  it('prefills from the catalogue as the web form does', () => {
    expect(capacityFrom('7 Ton')).toBe('7 Ton');
    expect(capacityFrom('Small truck · 2.5 Ton')).toBe('2.5 Ton');
    expect(capacityFrom(`${'x'.repeat(25)} · ${'y'.repeat(25)}`)).toBeUndefined();
    expect(capacityFrom('')).toBeUndefined();
  });

  it('an edit can unassign the driver with an explicit null', async () => {
    api.patch.mockResolvedValue({ data: { id: 'v1' } });
    await vehicleService.update('v1', { driverId: null });
    expect(api.patch).toHaveBeenCalledWith('/vehicles/v1', { driverId: null });
  });
});

describe('the vehicles list’s trip line', () => {
  it('reads "Awaiting approval" once delivered, as the web list does', () => {
    expect(liveTripLine({ reference: 'SMT6', deliveredAt: '2026-10-10T08:00:00Z' })).toEqual({
      lead: 'Awaiting approval · ',
      reference: '#SMT6',
      awaiting: true,
    });
    expect(liveTripLine({ reference: 'SMT6', deliveredAt: null })).toEqual({
      lead: 'On trip ',
      reference: '#SMT6',
      awaiting: false,
    });
    expect(liveTripLine({ reference: null })?.lead).toBe('On a trip');
    expect(liveTripLine({ deliveredAt: '2026-10-10' })?.lead).toBe('Awaiting approval');
    expect(liveTripLine(null)).toBeNull();
  });
});

describe('a driver’s current trip', () => {
  const own = [
    { id: 't2', reference: 'SMT2', status: 'DELIVERED', createdAt: '' },
    {
      id: 't9',
      reference: 'SMT9',
      status: 'IN_TRANSIT',
      createdAt: '',
      booking: { pickupPlace: 'Vizag', dropPlace: 'Hyderabad' },
      vehicle: { registration: 'TS08UC7310' },
    },
  ];

  it('comes from the driver’s own trips, whatever lorry it is in', () => {
    const board = [
      { tripId: 't1', reference: 'SMT1', registration: 'AP39TA4521' },
      { tripId: 't9', reference: 'SMT9', registration: 'TS08UC7310', route: 'Vizag → Hyderabad' },
    ];
    expect(driverCurrentTrip(own, board)).toBe(board[1]);
  });

  it('names the trip from the history row when the board has none for it', () => {
    expect(driverCurrentTrip(own, [])).toEqual({
      tripId: 't9',
      reference: 'SMT9',
      route: 'Vizag → Hyderabad',
      status: 'IN_TRANSIT',
    });
  });

  it('is none without an IN_TRANSIT trip', () => {
    expect(driverCurrentTrip([own[0]], [{ tripId: 't2' }])).toBeNull();
    expect(driverCurrentTrip(undefined, undefined)).toBeNull();
  });

  it('asks the server for the driver’s trips in transit', async () => {
    api.get.mockResolvedValue({ data: { items: [], meta: {} } });
    await recordService.tripHistory('driver', 'd1', { page: 1, limit: 5, status: 'IN_TRANSIT' });
    expect(api.get).toHaveBeenCalledWith('/drivers/d1/trips', {
      params: { page: 1, limit: 5, status: 'IN_TRANSIT' },
    });
  });
});

describe('Upload Document as an edit', () => {
  const onFile = {
    number: 'POL-1',
    issuedAt: '2025-10-01T00:00:00.000Z',
    expiresAt: '2026-11-30T00:00:00.000Z',
    fileUrl: '/uploads/ins.jpg',
  };
  const now = new Date('2026-10-10T06:00:00Z');

  it('sends only what moved', () => {
    expect(
      paperEditPlan('INS', onFile, { number: 'POL-1', issuedAt: '2025-10-01', expiresAt: '2026-12-31' }, now),
    ).toEqual({ errors: {}, patch: { expiresAt: '2026-12-31' } });
    expect(
      paperEditPlan(
        'INS',
        onFile,
        { number: '', issuedAt: '', expiresAt: '', newFileUrl: '/uploads/new.jpg' },
        now,
      ).patch,
    ).toEqual({ fileUrl: '/uploads/new.jpg' });
  });

  it('checks the dates only once one moved, in the server’s words', () => {
    const odd = { ...onFile, issuedAt: '2027-01-01T00:00:00.000Z' };
    expect(paperEditPlan('INS', odd, { number: 'POL-2', issuedAt: '2027-01-01', expiresAt: '2026-11-30' }, now).errors).toEqual({});
    expect(
      paperEditPlan('INS', onFile, { number: '', issuedAt: '', expiresAt: '2025-09-01' }, now).errors,
    ).toEqual({ expiresAt: 'The expiry date must be after the issue date' });
  });

  it('asks for the scan or the details on an empty paper, and for an expiry where none is on file', () => {
    expect(paperEditPlan('INS', {}, { number: '', issuedAt: '', expiresAt: '' }, now).errors).toEqual({
      front: 'Attach the front of the document, or enter its details.',
    });
    expect(paperEditPlan('INS', {}, { number: 'P', issuedAt: '', expiresAt: '' }, now).errors).toEqual({
      expiresAt: 'Choose the expiry date.',
    });
  });
});

describe('reports', () => {
  const trips = reportDefByKind('trips')!;
  const row = {
    reference: 'SMT6',
    deliveredAt: '2026-10-10T08:00:00.000Z',
    booking: {
      pickupPlace: 'Rajahmundry',
      dropPlace: 'Vizag',
      fareEstimate: 12000,
      customer: { company: 'Godavari Agro Foods' },
    },
    vehicle: { registration: 'TS07FH9530' },
    driver: { user: { name: 'Prasad Varma' } },
  };

  it('searches every column — a place on the route included', () => {
    const accessors = { search: trips.row };
    const state = { status: 'all', range: {} };
    expect(filterReportRows([row], accessors, { ...state, query: 'vizag' })).toHaveLength(1);
    expect(filterReportRows([row], accessors, { ...state, query: '12,000' })).toHaveLength(1);
    expect(filterReportRows([row], accessors, { ...state, query: 'TS07' })).toHaveLength(1);
    // Never across two neighbouring cells.
    expect(filterReportRows([row], accessors, { ...state, query: 'foods ts07' })).toHaveLength(0);
  });

  it('shows the web table’s other columns on the card, under their headers', () => {
    expect(cardFields(trips, row)).toEqual([
      { label: 'Customer', value: 'Godavari Agro Foods' },
      { label: 'Vehicle', value: 'TS07FH9530' },
      { label: 'Route', value: 'Rajahmundry → Vizag' },
      { label: 'Driver', value: 'Prasad Varma' },
      { label: 'Delivered', value: '10 Oct 2026' },
    ]);
    expect(cardFields(reportDefByKind('vehicles')!, { registration: 'X' }).map(f => f.label)).toEqual([
      'Type',
      'Driver',
      'Trips',
      'Expenses',
      'Status',
      'Added',
    ]);
  });

  it('pages fifteen at a time with the web caption, holding a stale page to the last', () => {
    expect(reportPage(42, 3, 2)).toEqual({
      page: 2,
      pageCount: 3,
      start: 15,
      end: 30,
      caption: 'Showing 16–30 of 42 (3 filtered out)',
    });
    expect(reportPage(42, 0, 9).page).toBe(3);
    expect(reportPage(42, 0, 9).caption).toBe('Showing 31–42 of 42');
    expect(reportPage(0, 5, 1).caption).toBe('Showing 0–0 of 0 (5 filtered out)');
  });
});

describe('operations and alerts settings', () => {
  it('reads what is stored over the web panel’s defaults', () => {
    expect(operationsFormOf(undefined)).toEqual(DEFAULT_OPERATIONS);
    expect(operationsFormOf({ haltMinutes: 45, autoAssign: false, junk: 1 })).toEqual({
      ...DEFAULT_OPERATIONS,
      haltMinutes: '45',
      autoAssign: false,
    });
    expect(docWarningDaysOf({ docWarningDays: '15' })).toBe(15);
    expect(docWarningDaysOf({ docWarningDays: 'x' })).toBe(30);
  });

  it('holds the section to the panel’s limits', () => {
    expect(operationsProblem(DEFAULT_OPERATIONS)).toBeNull();
    expect(operationsProblem({ ...DEFAULT_OPERATIONS, docWarningDays: '0' })).toBe(
      'Document warning must be between 1 and 180 days.',
    );
    expect(operationsProblem({ ...DEFAULT_OPERATIONS, haltMinutes: '2' })).toBe(
      'Idle halt alert must be between 5 and 240 minutes.',
    );
    expect(operationsProblem({ ...DEFAULT_OPERATIONS, autoAssignRadius: '500' })).toMatch(/radius/);
    expect(
      operationsProblem({ ...DEFAULT_OPERATIONS, autoAssign: false, autoAssignRadius: '' }),
    ).toBeNull();
  });

  it('sends only what changed, the halt minutes as a number', () => {
    expect(operationsChanges(DEFAULT_OPERATIONS, DEFAULT_OPERATIONS)).toEqual({});
    expect(
      operationsChanges(DEFAULT_OPERATIONS, {
        ...DEFAULT_OPERATIONS,
        haltMinutes: '45',
        requirePodPhotos: false,
      }),
    ).toEqual({ haltMinutes: 45, requirePodPhotos: false });
  });

  it('reads alert rows or the defaults, and spots a moved switch', () => {
    expect(alertsOf(undefined)).toEqual(DEFAULT_ALERTS);
    expect(alertsOf([{ key: 'gps', sms: false }])).toEqual([
      { ...DEFAULT_ALERTS[2], sms: false },
    ]);
    const moved = setAlertChannel(DEFAULT_ALERTS, 'docs', 'sms', true);
    expect(alertsChanged(DEFAULT_ALERTS, moved)).toBe(true);
    expect(alertsChanged(DEFAULT_ALERTS, alertsOf(undefined))).toBe(false);
  });

  it('saves operations as a merge and alerts as the whole list', async () => {
    api.put.mockResolvedValue({ data: {} });
    await settingsService.saveOperations({ docWarningDays: '20' });
    expect(api.put).toHaveBeenCalledWith('/settings/operations', { docWarningDays: '20' });
    await settingsService.saveAlerts(DEFAULT_ALERTS);
    expect(api.put).toHaveBeenLastCalledWith('/settings/alerts', DEFAULT_ALERTS);
  });

  it('reads the settings sections as objects, junk as unsaved', async () => {
    api.get.mockResolvedValue({
      data: { operations: 'junk', alerts: { not: 'a list' }, integrations: { smsProvider: 'log' } },
    });
    const stored = await settingsService.all();
    expect(stored.operations).toBeUndefined();
    expect(stored.alerts).toBeUndefined();
    expect(stored.integrations?.smsProvider).toBe('log');
  });
});

describe('the SMS card’s warning', () => {
  it('warns loudest in log mode, then when nothing is configured', () => {
    expect(smsWarning('log', true)).toEqual({ tone: 'danger', text: SMS_LOG_MODE_WARNING });
    expect(smsWarning('', false)).toEqual({ tone: 'warn', text: SMS_NOT_CONFIGURED_WARNING });
    expect(smsWarning('msg91', true)).toBeNull();
    expect(SMS_LOG_MODE_WARNING).toMatch(/^Fixed code 123456 signs in ANY number/);
  });
});

describe('response guards', () => {
  it('reads a day’s trail field by field, an odd answer as an empty day', async () => {
    expect(dayTrailOf(null, '2026-10-10')).toEqual({ date: '2026-10-10', positions: [], trips: [] });
    expect(
      dayTrailOf(
        {
          date: '2026-10-09',
          positions: [
            { lat: 17.1, lng: 81.8, recordedAt: '2026-10-09T05:00:00Z', speedKph: '42' },
            { lat: 'x', lng: 81.8, recordedAt: '2026-10-09T05:01:00Z' },
            { lat: 17.2, lng: 81.9 },
            null,
          ],
          trips: [{ id: 't1', reference: 'SMT1', status: 'IN_TRANSIT' }, { reference: 'no id' }],
        },
        '2026-10-10',
      ),
    ).toEqual({
      date: '2026-10-09',
      positions: [{ lat: 17.1, lng: 81.8, recordedAt: '2026-10-09T05:00:00Z', speedKph: 42 }],
      trips: [{ id: 't1', reference: 'SMT1', status: 'IN_TRANSIT' }],
    });
    api.get.mockResolvedValue({ data: { error: 'nope' } });
    await expect(recordService.vehicleTrail('v1', '2026-10-10')).resolves.toEqual({
      date: '2026-10-10',
      positions: [],
      trips: [],
    });
  });

  it('reads the financial year with zeros and empty lists for what is missing', async () => {
    const fy = financialYearOf({ kpis: { totalRevenue: '125000', netProfit: null }, months: [{ key: '2026-04', revenue: '5' }] });
    expect(fy.kpis.totalRevenue).toBe(125000);
    expect(fy.kpis.netProfit).toBe(0);
    expect(fy.fy.label).toBe('');
    expect(fy.availableFYs).toEqual([]);
    expect(fy.months).toEqual([
      { key: '2026-04', label: '', revenue: 5, expenses: 0, profit: 0, completed: 0, cancelled: 0 },
    ]);
    api.get.mockResolvedValue({ data: 'Bad gateway' });
    const odd = await reportService.financialYear(2026);
    expect(api.get).toHaveBeenCalledWith('/reports/financial-year?fy=2026');
    expect(odd.kpis.totalTrips).toBe(0);
    expect(odd.topCustomers).toEqual([]);
  });

  it('reads a trip’s money with numbers, lists and tallies, whatever came back', async () => {
    const empty = financeOf(undefined);
    expect(empty.revenue).toBe(0);
    expect(empty.payments).toEqual({ items: [], total: 0, count: 0, byMode: {} });
    expect(empty.costs).toEqual({ items: [], total: 0, count: 0, byCategory: {} });
    const read = financeOf({
      revenue: '12000',
      payments: { items: [{ id: 'p1', mode: 'UPI', amount: 5000, paidAt: '2026-10-01' }, { mode: 'no id' }], total: '5000', byMode: { UPI: '5000' } },
      costs: { items: 'nope', byCategory: { FUEL: '900' } },
    });
    expect(read.revenue).toBe(12000);
    expect(read.payments.items).toEqual([
      { id: 'p1', mode: 'UPI', amount: '5000', reference: null, note: null, paidAt: '2026-10-01' },
    ]);
    expect(read.payments.count).toBe(1);
    expect(read.payments.byMode).toEqual({ UPI: 5000 });
    expect(read.costs.items).toEqual([]);
    expect(read.costs.byCategory).toEqual({ FUEL: 900 });

    api.get.mockResolvedValue({ data: null });
    await expect(tripService.finance('t1')).resolves.toMatchObject({ net: 0 });
    api.post.mockResolvedValue({ data: { revenue: 100 } });
    await expect(
      tripService.addPayment('t1', { mode: 'CASH', amount: 100, paidAt: '2026-10-10' }),
    ).resolves.toMatchObject({ revenue: 100, payments: { items: [] } });
    await expect(
      tripService.addExpense('t1', { category: 'FUEL', amount: 100, spentAt: '2026-10-10' }),
    ).resolves.toMatchObject({ costs: { items: [] } });
  });
});
