/**
 * The web's rules for who can be assigned, the one-tap Accept's pick, the
 * full-list export reader, the trips tab's word, and the per-trip workbook.
 *
 *   - a lorry with any paper not approved, or a driver with any required
 *     paper not approved (PAN is optional), cannot be picked — the server
 *     refuses them ("4 pending" for a driver whose only extra is a PAN);
 *   - Accept takes a free lorry of the booked type with its own free driver,
 *     both cleared, preferring one already marked available;
 *   - an export reads every page under the filters, not only those loaded;
 *   - the DELIVERED tab is "Completed", the web's word;
 *   - the trip workbook writes money as numbers and has a Halts sheet.
 */
jest.mock('react-native-blob-util', () => ({}));
jest.mock('react-native-share', () => ({ open: jest.fn() }));
jest.mock('react-native-html-to-pdf', () => ({ generatePDF: jest.fn() }));
jest.mock('../src/services/api.client', () => ({ apiClient: {} }));
jest.mock('../src/services/fleet.service', () => ({ documentService: {}, tripService: {} }));
jest.mock('../src/services/tripOps.service', () => ({ tripOpsService: {} }));

import * as XLSX from 'xlsx';

import {
  autoPick,
  driverDocsBlocked,
  eligibleFirst,
  matchesVehicleType,
  offDutyWarning,
  vehicleDocsBlocked,
  withHeldBackLorries,
} from '../src/utils/assignEligibility';
import { TRIP_TABS, collectAllPages, type Page } from '../src/utils/listPaging';
import { RUPEE_FMT, asAmount, buildTripWorkbook } from '../src/services/tripReport.service';

const ok = (kind: string) => ({ kind, reviewStatus: 'APPROVED' });
const pending = (kind: string) => ({ kind, reviewStatus: 'PENDING' });

describe('who can be assigned', () => {
  it('blocks a lorry with any paper not approved, and grandfathers one with none', () => {
    expect(vehicleDocsBlocked({ documents: [ok('RC'), ok('INS')] })).toBe(false);
    expect(vehicleDocsBlocked({ documents: [ok('RC'), pending('RC_BACK')] })).toBe(true);
    expect(vehicleDocsBlocked({ documents: [ok('RC'), { kind: 'PUC' }] })).toBe(true);
    expect(vehicleDocsBlocked({ documents: [ok('RC'), { kind: 'FIT', reviewStatus: 'REJECTED' }] })).toBe(true);
    expect(vehicleDocsBlocked({ documents: [] })).toBe(false);
    expect(vehicleDocsBlocked({})).toBe(false);
  });

  it('blocks a driver on a required paper, never on the optional PAN', () => {
    expect(driverDocsBlocked({ documents: [ok('DL'), ok('AADHAAR'), pending('PAN')] })).toBe(false);
    expect(driverDocsBlocked({ documents: [ok('DL'), pending('PAN_BACK')] })).toBe(false);
    expect(driverDocsBlocked({ documents: [pending('DL'), ok('AADHAAR')] })).toBe(true);
    expect(driverDocsBlocked({ documents: [ok('DL'), pending('AADHAAR_BACK')] })).toBe(true);
    expect(driverDocsBlocked(null)).toBe(false);
  });

  it('puts blocked options at the foot, order otherwise kept', () => {
    const rows = [{ id: 'a', b: true }, { id: 'b', b: false }, { id: 'c', b: true }, { id: 'd', b: false }];
    expect(eligibleFirst(rows, r => r.b).map(r => r.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('matches a booked type across the feet / ft spellings only', () => {
    expect(matchesVehicleType('14 Ft Truck', '14 Feet Truck')).toBe(true);
    expect(matchesVehicleType('14-ft truck', '14 Feet Truck')).toBe(true);
    expect(matchesVehicleType('19 Ft Truck', '14 Feet Truck')).toBe(false);
    expect(matchesVehicleType('14 Ft Trailer', '14 Feet Truck')).toBe(false);
  });

  it('warns that an off-duty driver stays offline and untracked until online', () => {
    expect(offDutyWarning('Prasad Varma')).toBe(
      'Prasad Varma has signed off. Approving gives them the trip and notifies them — they stay offline, and untracked, until they go online to start it.',
    );
  });
});

describe('autoPick — the dashboard’s one-tap Accept', () => {
  const driver = (id: string, papers = [ok('DL')]) => ({ id, documents: papers });
  const lorry = (id: string, type: string, driverId: string | null, status = 'AVAILABLE', papers = [ok('RC')]) => ({
    id,
    type,
    status,
    documents: papers,
    driver: driverId ? { id: driverId } : null,
  });

  it('takes a free lorry of the booked type with its own free driver', () => {
    const pick = autoPick(
      '17 Feet Truck',
      [lorry('v1', '14 Ft Truck', 'd1'), lorry('v2', '17 Ft Truck', 'd2')],
      [driver('d1'), driver('d2')],
    );
    expect(pick?.vehicle.id).toBe('v2');
    expect(pick?.driver.id).toBe('d2');
  });

  it('prefers a lorry already marked available', () => {
    const pick = autoPick(
      '17 Feet Truck',
      [lorry('v1', '17 Ft Truck', 'd1', 'IN_TRIP'), lorry('v2', '17 Ft Truck', 'd2')],
      [driver('d1'), driver('d2')],
    );
    expect(pick?.vehicle.id).toBe('v2');
  });

  it('skips a lorry or a driver whose papers are not cleared', () => {
    const lorries = [
      lorry('v1', '17 Ft Truck', 'd1', 'AVAILABLE', [pending('INS')]),
      lorry('v2', '17 Ft Truck', 'd2'),
      lorry('v3', '17 Ft Truck', 'd3'),
    ];
    const pick = autoPick('17 Feet Truck', lorries, [driver('d1'), driver('d2', [pending('DL')]), driver('d3')]);
    expect(pick?.vehicle.id).toBe('v3');
  });

  it('picks nothing without a free driver of its own, or a booked type', () => {
    expect(autoPick('17 Feet Truck', [lorry('v1', '17 Ft Truck', 'd9')], [driver('d1')])).toBeNull();
    expect(autoPick('17 Feet Truck', [lorry('v1', '17 Ft Truck', null)], [driver('d1')])).toBeNull();
    expect(autoPick('', [lorry('v1', '17 Ft Truck', 'd1')], [driver('d1')])).toBeNull();
  });
});

describe('collectAllPages — an export of every filtered row', () => {
  const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}` }));
  const pageOf = (items: Array<{ id: string }>, total: number, page: number): Page<{ id: string }> => ({
    items,
    total,
    page,
    counts: {},
  });

  it('reads page after page, a hundred at a time, until the total', async () => {
    const fetchPage = jest.fn((page: number, limit: number) =>
      Promise.resolve(pageOf(rows((page - 1) * limit, page < 3 ? limit : 30), 230, page)),
    );
    const all = await collectAllPages(fetchPage);
    expect(fetchPage.mock.calls.map(c => c[1])).toEqual([100, 100, 100]);
    expect(all.items).toHaveLength(230);
    expect(all.capped).toBe(false);
  });

  it('stops at the cap and says the sheet is not all of it', async () => {
    const fetchPage = jest.fn((page: number, limit: number) =>
      Promise.resolve(pageOf(rows((page - 1) * limit, limit), 1000, page)),
    );
    const all = await collectAllPages(fetchPage, 250);
    expect(all.items).toHaveLength(250);
    expect(all.capped).toBe(true);
    expect(all.total).toBe(1000);
  });

  it('never loops on a server that keeps answering the same page', async () => {
    const fetchPage = jest.fn(() => Promise.resolve(pageOf(rows(0, 100), 500, 1)));
    const all = await collectAllPages(fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(all.items).toHaveLength(100);
  });
});

describe('the trips tabs', () => {
  it('names the DELIVERED tab "Completed", as the web does', () => {
    expect(TRIP_TABS.find(t => t.status === 'DELIVERED')?.label).toBe('Completed');
  });
});

describe('the per-trip workbook', () => {
  it('reads only an unmistakable amount back into a number', () => {
    expect(asAmount('₹24,000')).toBe(24000);
    expect(asAmount('₹1,23,456')).toBe(123456);
    expect(asAmount('₹2,400 (UTR 81)')).toBeNull();
    expect(asAmount('5 t')).toBeNull();
  });

  const halts = [
    { lat: 17.1, lng: 81.8, startedAt: '2026-10-10T05:00:00Z', endedAt: '2026-10-10T05:45:00Z', ongoing: false, minutes: 45, source: 'manual' as const, reason: 'Food', place: 'Dhaba, NH16', note: 'Lunch' },
    { lat: 16.5, lng: 80.6, startedAt: '2026-10-10T08:00:00Z', endedAt: null, ongoing: true, minutes: 32 },
  ];

  const book = buildTripWorkbook({
    company: 'Simhadri Transport',
    title: 'Trip #SMT6 — Simhadri Transport',
    subtitle: 'Trip #SMT6 · Rajahmundry → Vijayawada',
    sections: [
      { title: 'Trip', rows: [['Trip', '#SMT6']] },
      {
        title: 'Revenue & Finance',
        rows: [
          ['Revenue (fare)', '₹24,000'],
          ['Payment · 10 Oct 2026 · UPI', '₹10,000 (UTR 81)'],
          ['Balance due', '₹14,000'],
        ],
      },
    ],
    halts,
  });

  it('writes money as rupee numbers, and qualified amounts as text', () => {
    const sheet = book.Sheets['Trip Report'];
    const cells = Object.keys(sheet).filter(k => !k.startsWith('!')).map(k => sheet[k] as XLSX.CellObject);
    const revenue = cells.find(c => c.v === 24000);
    expect(revenue?.t).toBe('n');
    expect(revenue?.z).toBe(RUPEE_FMT);
    expect(cells.find(c => c.v === '₹10,000 (UTR 81)')?.t).toBe('s');
    expect(cells.some(c => c.v === 'REVENUE & FINANCE')).toBe(true);
    expect(sheet.A1.v).toBe('SIMHADRI TRANSPORT');
  });

  it('adds a Halts sheet, one stop per row with minutes as numbers and a total', () => {
    expect(book.SheetNames).toEqual(['Trip Report', 'Halts']);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Halts, { header: 1, blankrows: false });
    const head = rows.findIndex(r => (r as unknown[])[0] === '#');
    expect(rows[head]).toEqual(['#', 'Stopped at', 'Moved off', 'Location', 'Time stopped', 'Reason', 'Recorded by']);
    expect((rows[head + 1] as unknown[])[3]).toBe('Dhaba, NH16');
    expect((rows[head + 1] as unknown[])[4]).toBe(45);
    expect((rows[head + 1] as unknown[])[5]).toBe('Food — Lunch');
    expect((rows[head + 1] as unknown[])[6]).toBe('Driver logged');
    expect((rows[head + 2] as unknown[])[2]).toBe('Still stopped');
    expect((rows[head + 2] as unknown[])[3]).toBe('16.50000, 80.60000');
    expect((rows[head + 2] as unknown[])[6]).toBe('Automatic');
    const total = rows[rows.length - 1] as unknown[];
    expect(total[3]).toBe('Total time stopped');
    expect(total[4]).toBe(77);
    expect(book.Sheets.Halts['!autofilter']).toBeTruthy();
  });

  it('has no Halts sheet for a run without stops', () => {
    const plain = buildTripWorkbook({ company: 'SMT', title: 't', subtitle: 's', sections: [], halts: [] });
    expect(plain.SheetNames).toEqual(['Trip Report']);
  });

  it('survives the xlsx writer with its number formats', () => {
    const base64 = XLSX.write(book, { type: 'base64', bookType: 'xlsx' });
    const back = XLSX.read(base64, { type: 'base64', cellNF: true });
    const sheet = back.Sheets['Trip Report'];
    const revenue = Object.keys(sheet)
      .filter(k => !k.startsWith('!'))
      .map(k => sheet[k] as XLSX.CellObject)
      .find(c => c.v === 24000);
    expect(revenue?.t).toBe('n');
    expect(String(revenue?.z)).toContain('#,##0.00');
  });
});

/*
 * `vehicles/available` leaves out a lorry whose papers are not cleared, so the
 * pickers' "documents not approved" label had nothing to land on and such a
 * lorry was simply missing (the web's B12, in the app too). Found end to end:
 * AP39MB2601, 17 Feet Truck, own driver, insurance rejected — not in the list.
 */
describe('lorries held back by their papers', () => {
  const free = [
    { id: 'v1', type: '17 Feet Truck', status: 'AVAILABLE', driverId: 'd1', documents: [ok('RC')] },
  ];
  const fleet = [
    ...free,
    // Held back: own driver, a rejected policy — listed, after the free one.
    { id: 'v2', type: '17 Ft Truck', status: 'AVAILABLE', driverId: 'd2', documents: [ok('RC'), { kind: 'INS', reviewStatus: 'REJECTED' }] },
    // No driver of its own: not something the office could send anyway.
    { id: 'v3', type: '17 Feet Truck', status: 'AVAILABLE', driverId: null, documents: [pending('RC')] },
    // In the workshop.
    { id: 'v4', type: '17 Feet Truck', status: 'MAINTENANCE', driverId: 'd4', documents: [pending('RC')] },
    // Another size.
    { id: 'v5', type: 'Trailer', status: 'AVAILABLE', driverId: 'd5', documents: [pending('RC')] },
    // Papers cleared but not free (a live trip): the server knows better.
    { id: 'v6', type: '17 Feet Truck', status: 'AVAILABLE', driverId: 'd6', documents: [ok('RC')] },
  ];

  it('adds the booked type held back only by papers, after the free ones', () => {
    const rows = withHeldBackLorries(free, fleet, '17 Feet Truck');
    expect(rows.map(r => r.id)).toEqual(['v1', 'v2']);
    expect(vehicleDocsBlocked(rows[1])).toBe(true);
  });

  it('adds every type when every type was asked for', () => {
    expect(withHeldBackLorries(free, fleet).map(r => r.id)).toEqual(['v1', 'v2', 'v5']);
  });

  it('never repeats a free lorry', () => {
    expect(withHeldBackLorries(fleet.slice(0, 2), fleet, '17 Feet Truck').map(r => r.id)).toEqual(['v1', 'v2']);
  });
});
