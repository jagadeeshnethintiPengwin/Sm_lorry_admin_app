/**
 * The list exports: the web panel's columns, with each paper's "valid till"
 * as its own column (blank when not on file), the licence's dates read from
 * its paper with the driver's own `licenceValid` as the fallback, and the
 * customer columns the Reports export does not carry (email, mobile, GSTIN).
 */
import {
  customerExportTable,
  driverExportTable,
  vehicleExportTable,
} from '../src/utils/fleetExport';

const NOW = new Date('2026-09-30T06:30:00.000Z');

describe('vehicleExportTable', () => {
  it('writes a column per paper, blank when none is on file', () => {
    const table = vehicleExportTable([
      {
        registration: 'AP31XX1234',
        year: 2022,
        type: 'Tata 407',
        capacity: '4 Ton',
        make: 'Tata Motors',
        model: 'LPT 407',
        status: 'MAINTENANCE',
        driver: { user: { name: 'Ramesh' } },
        documents: [
          { kind: 'INS', expiresAt: '2026-10-02T18:30:00.000Z' },
          { kind: 'RC_BACK', expiresAt: null },
        ],
      },
    ]);
    expect(table.headers.slice(-4)).toEqual([
      'RC valid till',
      'INS valid till',
      'FIT valid till',
      'PUC valid till',
    ]);
    expect(table.rows[0]).toEqual([
      'AP31XX1234',
      '2022',
      'Tata 407',
      '4 Ton',
      'Tata Motors',
      'LPT 407',
      'Ramesh',
      'Maintenance',
      '',
      '03 Oct 2026',
      '',
      '',
    ]);
  });
});

describe('driverExportTable', () => {
  it('takes the licence dates from its paper, else the driver’s own validity', () => {
    const table = driverExportTable(
      [
        {
          user: { name: 'Suresh', mobile: '+919876543210' },
          licenceNumber: 'AP0420100012345',
          licenceValid: '2029-03-11T00:00:00.000Z',
          rating: '4.56',
          status: 'ON_TRIP',
          joinedAt: '2023-01-15T00:00:00.000Z',
          totalTrips: 41,
          vehicle: { registration: 'TS09AB1234' },
          documents: [{ kind: 'DL', issuedAt: '2019-03-12T00:00:00.000Z', expiresAt: null }],
        },
      ],
      NOW,
    );
    expect(table.headers).toEqual([
      'Name',
      'Mobile',
      'Licence',
      'DL issued',
      'DL valid till',
      'Vehicle',
      'Rating',
      'Status',
      'Tenure',
    ]);
    expect(table.rows[0]).toEqual([
      'Suresh',
      '+919876543210',
      'AP0420100012345',
      '12 Mar 2019',
      '11 Mar 2029',
      'TS09AB1234',
      '4.6',
      'On Trip',
      '3y with SMT · 41 trips',
    ]);
  });
});

describe('customerExportTable', () => {
  it('carries the contact columns the report export leaves out', () => {
    const table = customerExportTable([
      {
        company: 'Sri Sai Traders',
        contactName: 'Rajesh',
        email: 'rajesh@sri.in',
        user: { mobile: '+919000000001' },
        city: 'Hyderabad',
        state: 'Telangana',
        gstin: '36AABCS1234H1Z5',
        _count: { bookings: 7 },
        since: '2024-05-01T00:00:00.000Z',
      },
    ]);
    expect(table.rows[0]).toEqual([
      'Sri Sai Traders',
      'Rajesh',
      'rajesh@sri.in',
      '+919000000001',
      'Hyderabad, Telangana',
      '36AABCS1234H1Z5',
      '7 bookings',
      'Since 2024',
    ]);
  });
});
