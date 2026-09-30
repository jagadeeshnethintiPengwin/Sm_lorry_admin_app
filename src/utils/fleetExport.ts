import { canonicalKind, formatDate, type DateLike } from './documentDates';
import { driverPapers } from './fleetPapers';

/**
 * The fleet lists as spreadsheets — the same columns the web panel's Export
 * writes, so a sheet made on the phone and one made at the desk line up.
 *
 * The Reports screen already exports vehicle, driver and customer reports, but
 * those are performance tables (trips, revenue, expenses) and carry none of
 * the paperwork: no "insurance valid till", no licence dates, no GSTIN. The
 * list export is the one the office sorts by "what lapses first", so the
 * dates are their own columns, blank when not on file.
 */

export type ExportTable = { headers: string[]; rows: string[][] };

type Row = Record<string, unknown>;

const text = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value);

const at = (row: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) => (value && typeof value === 'object' ? (value as Row)[key] : undefined),
      row,
    );

/** A paper's date for a cell — the IST day, or blank. */
const day = (value: DateLike): string => formatDate(value) ?? '';

/** The four papers a lorry runs on, in the order the office reads them. */
export const EXPORT_VEHICLE_PAPERS = ['RC', 'INS', 'FIT', 'PUC'] as const;

const STATUS_LABEL: Record<string, string> = {
  IN_TRIP: 'In Trip',
  AVAILABLE: 'Available',
  MAINTENANCE: 'Maintenance',
  ONLINE: 'Online',
  ON_TRIP: 'On Trip',
  OFFLINE: 'Offline',
};

const statusLabel = (value: unknown): string =>
  STATUS_LABEL[text(value).toUpperCase()] ?? text(value);

/** `Reg Number · Year · … · RC valid till · INS valid till · …`. */
export function vehicleExportTable(vehicles: readonly unknown[]): ExportTable {
  return {
    headers: [
      'Reg Number',
      'Year',
      'Type',
      'Capacity',
      'Make',
      'Model',
      'Driver',
      'Status',
      ...EXPORT_VEHICLE_PAPERS.map(kind => `${kind} valid till`),
    ],
    rows: vehicles.map(v => {
      const docs = (Array.isArray(at(v, 'documents')) ? at(v, 'documents') : []) as Row[];
      const till = (kind: string) =>
        day(docs.find(d => canonicalKind(text(d.kind)) === kind)?.expiresAt as DateLike);
      return [
        text(at(v, 'registration')),
        text(at(v, 'year')),
        text(at(v, 'type')),
        text(at(v, 'capacity')),
        text(at(v, 'make')),
        text(at(v, 'model')),
        text(at(v, 'driver.user.name')),
        statusLabel(at(v, 'status')),
        ...EXPORT_VEHICLE_PAPERS.map(till),
      ];
    }),
  };
}

/** Whole years since a date, never negative. */
const yearsSince = (value: unknown, now: Date): number => {
  const t = new Date(text(value)).getTime();
  return Number.isFinite(t)
    ? Math.max(0, Math.floor((now.getTime() - t) / (365.25 * 24 * 60 * 60 * 1000)))
    : 0;
};

/**
 * `Name · Mobile · Licence · DL issued · DL valid till · …`.
 *
 * The licence's dates come from its paper, with the driver's own
 * `licenceValid` covering a paper filed before documents carried dates — the
 * same reading the roster rows use.
 */
export function driverExportTable(drivers: readonly unknown[], now: Date = new Date()): ExportTable {
  return {
    headers: [
      'Name',
      'Mobile',
      'Licence',
      'DL issued',
      'DL valid till',
      'Vehicle',
      'Rating',
      'Status',
      'Tenure',
    ],
    rows: drivers.map(d => {
      const dl = driverPapers(d as { documents?: unknown; licenceValid?: unknown }, now)[0];
      const rating = Number(at(d, 'rating'));
      return [
        text(at(d, 'user.name')),
        text(at(d, 'user.mobile')),
        text(at(d, 'licenceNumber')),
        day(dl?.issuedAt),
        day(dl?.expiresAt),
        text(at(d, 'vehicle.registration')),
        Number.isFinite(rating) ? rating.toFixed(1) : '',
        statusLabel(at(d, 'status')),
        `${yearsSince(at(d, 'joinedAt'), now)}y with SMT · ${text(at(d, 'totalTrips') ?? 0) || '0'} trips`,
      ];
    }),
  };
}

/** `Company · Contact · Email · Mobile · Location · GSTIN · Bookings · Since`. */
export function customerExportTable(customers: readonly unknown[]): ExportTable {
  return {
    headers: ['Company', 'Contact', 'Email', 'Mobile', 'Location', 'GSTIN', 'Bookings', 'Since'],
    rows: customers.map(c => {
      const since = new Date(text(at(c, 'since')));
      return [
        text(at(c, 'company')),
        text(at(c, 'contactName')),
        text(at(c, 'email')),
        text(at(c, 'user.mobile')),
        [text(at(c, 'city')), text(at(c, 'state'))].filter(Boolean).join(', '),
        text(at(c, 'gstin')),
        `${text(at(c, '_count.bookings')) || '0'} bookings`,
        Number.isNaN(since.getTime()) ? '' : `Since ${since.getFullYear()}`,
      ];
    }),
  };
}
