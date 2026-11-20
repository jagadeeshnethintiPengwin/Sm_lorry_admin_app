import type { IconName } from '@components/index';
import type { ReportRow } from '@services/report.service';

/**
 * The report catalogue, mirroring the web admin's `/reports/*` screens
 * (`reports/report-defs.ts`).
 *
 * Each report is drawn as a card list rather than a wide table — a heading,
 * the money the row turns on, then every other column of the web table, each
 * under its own header — and searched over those same columns. The cards used
 * to show four chosen fields, so the Trip report hid its customer, vehicle and
 * delivery date, and a search for a place ("Vizag") found nothing. Rows come
 * from `GET /reports/table/:kind` — the same endpoint the web reports read —
 * so the two surfaces can never disagree.
 */

/** Reads a nested value by dotted path without a dependency. */
const at = (record: ReportRow, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (acc, key) => (acc as Record<string, unknown> | undefined)?.[key],
      record,
    );

const text = (v: unknown): string =>
  v == null || v === '' ? '—' : String(v);

/** `₹1,23,456` from a numeric-ish value, else `—`. */
export const rupee = (v: unknown): string => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n)
    ? `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(
        Math.round(n),
      )}`
    : '—';
};

export type ReportDef = {
  kind: string;
  /** Kept defined but off the list and "export all" — the office has hidden it. */
  hidden?: boolean;
  title: string;
  blurb: string;
  icon: IconName;
  /** The row's headline. */
  primary: (r: ReportRow) => string;
  /** The money the report turns on, right-aligned; null hides the chip. */
  value: ((r: ReportRow) => string) | null;
  /**
   * The web table's columns — its headings, and one row's cells under them.
   * The card shows every one (`cardFields`), the search matches every one,
   * and an export carries them, so a workbook written from the phone and one
   * written from the browser are the same file.
   */
  headers: string[];
  row: (r: ReportRow) => string[];
  /**
   * The columns the card's headline and money chip already show, so the grid
   * under them does not repeat them.
   */
  cardSkip: string[];
  /**
   * The trip this row is about, for the per-row document downloads — the trip
   * report, and the invoice on the reports that bill one. Absent on the
   * reports whose rows are not trips (a lorry, a driver, an account), which is
   * what hides those buttons there.
   */
  tripRef?: (r: ReportRow) => string;
  /**
   * The date the date filter narrows on — Delivered, Joined, Added, Since —
   * as the raw ISO string, and what the filter calls it. The web report screen
   * filters on the same field of the same row.
   */
  date?: (r: ReportRow) => string | null;
  dateLabel?: string;
  /** The row's status, on the reports the web panel offers a status filter for. */
  status?: (r: ReportRow) => string;
};

/** The raw ISO date at a path, or null — never a formatted one. */
const isoAt = (record: ReportRow, path: string): string | null => {
  const value = at(record, path);
  return typeof value === 'string' && value ? value : null;
};

/** `2026-09-08T…` → `08 Sep 2026`, or a dash. */
const dateCol = (v: unknown): string => {
  if (v == null || v === '') {
    return '—';
  }
  const when = new Date(String(v));
  return Number.isNaN(when.getTime())
    ? '—'
    : when.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
};

export const REPORT_DEFS: ReportDef[] = [
  {
    kind: 'trips',
    title: 'Trip Report',
    // The blurbs are the web report cards' descriptions, word for word.
    blurb: 'Every completed trip — route, driver, vehicle, revenue and date',
    icon: 'package-search',
    primary: r => `#${text(at(r, 'reference'))}`,
    value: r => rupee(at(r, 'booking.fareEstimate')),
    headers: [
      'Trip ID',
      'Customer',
      'Vehicle',
      'Route',
      'Driver',
      'Revenue',
      'Delivered',
    ],
    row: r => [
      text(at(r, 'reference')),
      text(at(r, 'booking.customer.company')),
      text(at(r, 'vehicle.registration')),
      `${text(at(r, 'booking.pickupPlace'))} → ${text(at(r, 'booking.dropPlace'))}`,
      text(at(r, 'driver.user.name')),
      rupee(at(r, 'booking.fareEstimate')),
      dateCol(at(r, 'deliveredAt')),
    ],
    cardSkip: ['Trip ID', 'Revenue'],
    tripRef: r => String(at(r, 'reference') ?? ''),
    date: r => isoAt(r, 'deliveredAt'),
    dateLabel: 'Delivered',
  },
  {
    kind: 'invoice',
    // Hidden by the office (5 Oct 2026), as on the web; defined still.
    hidden: true,
    title: 'Invoice Report',
    blurb: 'Billed invoices — one per delivered trip, fare and GST',
    icon: 'file-text',
    primary: r => `#${text(at(r, 'booking.reference'))}`,
    value: r => rupee(at(r, 'booking.fareEstimate')),
    headers: ['Invoice No', 'Trip ID', 'Customer', 'Amount', 'GST', 'Delivered'],
    row: r => [
      text(at(r, 'booking.reference')),
      text(at(r, 'reference')),
      text(at(r, 'booking.customer.company')),
      rupee(at(r, 'booking.fareEstimate')),
      rupee(at(r, 'booking.gstAmount')),
      dateCol(at(r, 'deliveredAt')),
    ],
    cardSkip: ['Invoice No', 'Amount'],
    tripRef: r => String(at(r, 'reference') ?? ''),
    date: r => isoAt(r, 'deliveredAt'),
    dateLabel: 'Delivered',
  },
  {
    kind: 'vehicles',
    title: 'Vehicle Report',
    blurb: 'Fleet performance — trips run, revenue billed and costs per lorry',
    icon: 'package-check',
    primary: r => text(at(r, 'registration')),
    value: r => rupee(at(r, 'revenue')),
    headers: [
      'Reg Number',
      'Type',
      'Driver',
      'Trips',
      'Revenue',
      'Expenses',
      'Status',
      'Added',
    ],
    row: r => [
      text(at(r, 'registration')),
      text(at(r, 'type')),
      text(at(r, 'driver.user.name')),
      text(at(r, 'tripCount')),
      rupee(at(r, 'revenue')),
      rupee(at(r, 'expenses')),
      text(at(r, 'status')),
      dateCol(at(r, 'createdAt')),
    ],
    cardSkip: ['Reg Number', 'Revenue'],
    date: r => isoAt(r, 'createdAt'),
    dateLabel: 'Added',
    status: r => text(at(r, 'status')),
  },
  {
    kind: 'drivers',
    title: 'Driver Report',
    blurb: 'Roster & performance — trips run, expenses, rating and status',
    icon: 'user-cog',
    primary: r => text(at(r, 'user.name')),
    value: r => rupee(at(r, 'expenses')),
    headers: [
      'Driver',
      'Mobile',
      'Vehicle',
      'Trips',
      'Expenses',
      'Rating',
      'Status',
      'Joined',
    ],
    row: r => [
      text(at(r, 'user.name')),
      text(at(r, 'user.mobile')),
      text(at(r, 'vehicle.registration')),
      text(at(r, 'totalTrips')),
      rupee(at(r, 'expenses')),
      text(at(r, 'rating')),
      text(at(r, 'status')),
      dateCol(at(r, 'joinedAt')),
    ],
    cardSkip: ['Driver', 'Expenses'],
    date: r => isoAt(r, 'joinedAt'),
    dateLabel: 'Joined',
    status: r => text(at(r, 'status')),
  },
  {
    kind: 'customers',
    title: 'Customer Report',
    blurb: 'Accounts — contact, location, bookings placed and revenue billed',
    icon: 'building-2',
    primary: r => text(at(r, 'company')),
    value: r => rupee(at(r, 'revenue')),
    headers: ['Company', 'Contact', 'Location', 'Bookings', 'Revenue', 'Since'],
    row: r => [
      text(at(r, 'company')),
      text(at(r, 'contactName')),
      `${text(at(r, 'city'))}, ${text(at(r, 'state'))}`,
      text(at(r, '_count.bookings')),
      rupee(at(r, 'revenue')),
      dateCol(at(r, 'since')),
    ],
    cardSkip: ['Company', 'Revenue'],
    date: r => isoAt(r, 'since'),
    dateLabel: 'Since',
  },
];

/** The reports the office sees — listed, and in "export all". */
export const VISIBLE_REPORT_DEFS: ReportDef[] = REPORT_DEFS.filter(d => !d.hidden);

export const reportDefByKind = (kind: string): ReportDef | undefined =>
  REPORT_DEFS.find(d => d.kind === kind);

/**
 * The columns a card shows under its headline — every web column but the
 * ones the headline and chip already carry, each as its header and cell. A
 * dash stays a dash, so a missing value reads as missing rather than leaving
 * the column out (and the grid's columns shifting from card to card).
 */
export function cardFields(def: ReportDef, r: ReportRow): Array<{ label: string; value: string }> {
  const cells = def.row(r);
  return def.headers
    .map((label, i) => ({ label, value: cells[i] ?? '—' }))
    .filter(field => !def.cardSkip.includes(field.label));
}
