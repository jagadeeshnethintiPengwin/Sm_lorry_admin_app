/**
 * The papers that decide whether a driver or a lorry can go out — picked off
 * the record, dated, and read the way the office reads them.
 *
 * The profiles review every paper in full. Everywhere else a driver or a truck
 * appears — the roster, the fleet list, the assign pickers, a trip — shows the
 * few papers that expire, with their Issued / Valid till dates and a colour
 * worked out from those dates today (`utils/documentDates`), never from the
 * `health` the server stored when the paper was saved.
 *
 * Pure: no React, no clock of its own — everything that depends on "today"
 * takes `now`, so the tests can pin it.
 */
import {
  canonicalKind,
  validity,
  type DateLike,
  type Validity,
} from './documentDates';

/** A driver's paper that runs out: the driving licence. */
export const DRIVER_KEY_PAPERS: readonly string[] = ['DL'];

/** A truck's papers that run out: RC, insurance, fitness and pollution. */
export const VEHICLE_KEY_PAPERS: readonly string[] = ['RC', 'INS', 'FIT', 'PUC'];

/** One document as the driver and vehicle endpoints send it. */
export type PaperRecord = {
  kind?: string | null;
  number?: string | null;
  fileUrl?: string | null;
  issuedAt?: DateLike;
  expiresAt?: DateLike;
  reviewStatus?: string | null;
};

export type ReviewState = 'APPROVED' | 'PENDING' | 'REJECTED';

/** One key paper, ready to draw. */
export type KeyPaper = {
  /** The canonical kind — `DL`, `RC`, `INS`, `FIT`, `PUC`. */
  kind: string;
  /**
   * Whether there is anything on file for it at all — a scan, a number or a
   * date. A truck is created with an empty row per paper, and an empty row is
   * "not on file", not "no expiry date".
   */
  recorded: boolean;
  issuedAt: DateLike;
  expiresAt: DateLike;
  /** The chip — how long it has left, and a tone. Null when not on file. */
  validity: Validity | null;
  /** The office's verdict on it; null when there is no document row. */
  reviewStatus: ReviewState | null;
};

/** Missing reads as pending, as the server has it: unreviewed is not approved. */
export const reviewOf = (status: unknown): ReviewState => {
  const upper = String(status ?? '').trim().toUpperCase();
  return upper === 'APPROVED'
    ? 'APPROVED'
    : upper === 'REJECTED'
      ? 'REJECTED'
      : 'PENDING';
};

const documentsOf = (value: unknown): PaperRecord[] =>
  Array.isArray(value)
    ? (value.filter(row => row && typeof row === 'object') as PaperRecord[])
    : [];

const present = (value: DateLike): boolean =>
  value !== null && value !== undefined && value !== '';

/**
 * The named papers off a record's `documents`, in the order asked for.
 *
 * A paper with no row is still returned — as not on file — so a truck missing
 * its fitness certificate shows that gap rather than three papers and a
 * silence. The back of a card (`RC_BACK`) is never mistaken for the front.
 * `fallback` fills a date the document row lacks: the licence's expiry is also
 * kept on the driver (`licenceValid`), which is all a driver added before the
 * dates were asked for has.
 */
export function keyPapers(
  documents: unknown,
  kinds: readonly string[],
  now: Date = new Date(),
  fallback: Record<string, { issuedAt?: DateLike; expiresAt?: DateLike }> = {},
): KeyPaper[] {
  const rows = documentsOf(documents);
  return kinds.map(kind => {
    const doc = rows.find(row => canonicalKind(row.kind) === kind);
    const extra = fallback[kind] ?? {};
    const issuedAt = present(doc?.issuedAt)
      ? doc?.issuedAt ?? null
      : present(extra.issuedAt)
        ? extra.issuedAt ?? null
        : null;
    const expiresAt = present(doc?.expiresAt)
      ? doc?.expiresAt ?? null
      : present(extra.expiresAt)
        ? extra.expiresAt ?? null
        : null;
    const recorded =
      Boolean(doc && (doc.fileUrl || doc.number)) ||
      present(issuedAt) ||
      present(expiresAt);
    return {
      kind,
      recorded,
      issuedAt,
      expiresAt,
      validity: recorded ? validity(expiresAt, kind, now) : null,
      reviewStatus: doc ? reviewOf(doc.reviewStatus) : null,
    };
  });
}

/** A driver's licence, falling back to `licenceValid` for its expiry. */
export function driverPapers(
  driver: { documents?: unknown; licenceValid?: unknown } | null | undefined,
  now: Date = new Date(),
): KeyPaper[] {
  const licenceValid = driver?.licenceValid;
  return keyPapers(driver?.documents, DRIVER_KEY_PAPERS, now, {
    DL: {
      expiresAt:
        typeof licenceValid === 'string' || licenceValid instanceof Date
          ? licenceValid
          : null,
    },
  });
}

/** A truck's RC, insurance, fitness and pollution papers. */
export function vehiclePapers(
  vehicle: { documents?: unknown } | null | undefined,
  now: Date = new Date(),
): KeyPaper[] {
  return keyPapers(vehicle?.documents, VEHICLE_KEY_PAPERS, now);
}

/** How one paper's trouble reads in a sentence — `INS expired 12 days ago`. */
function troubleOf(paper: KeyPaper): string | null {
  if (!paper.recorded) {
    return `${paper.kind} not on file`;
  }
  const chip = paper.validity;
  if (!chip || chip.tone === 'ok') {
    return null;
  }
  if (chip.label === 'No expiry date') {
    return `${paper.kind} has no expiry date`;
  }
  return `${paper.kind} ${chip.label.charAt(0).toLowerCase()}${chip.label.slice(1)}`;
}

/**
 * The papers that need attention, in one line with one tone, or null when
 * every one is in date.
 *
 *   bad  · any paper has expired        — `INS expired 12 days ago · PUC expiring in 5 days`
 *   warn · expiring, undated or missing — `FIT not on file`
 *
 * Expired papers lead: they are what the office is being warned about.
 */
export function papersAlert(
  papers: readonly KeyPaper[],
): { tone: 'warn' | 'bad'; message: string } | null {
  const expired = papers.filter(p => p.recorded && p.validity?.tone === 'bad');
  const others = papers.filter(
    p => !p.recorded || p.validity?.tone === 'warn',
  );
  const lines = [...expired, ...others]
    .map(troubleOf)
    .filter((line): line is string => Boolean(line));
  if (lines.length === 0) {
    return null;
  }
  return { tone: expired.length > 0 ? 'bad' : 'warn', message: lines.join(' · ') };
}

/** Papers welcome on file that never hold a driver back — a lorry has none. */
const OPTIONAL_KINDS: ReadonlySet<string> = new Set(['PAN', 'PAN_BACK']);

/**
 * How many of a record's papers the office has not approved — every paper,
 * not only the key ones, because that is what the server counts when it
 * refuses to dispatch a driver or a truck whose papers are not cleared.
 * Null when there is nothing outstanding (or nothing on file: a record with no
 * papers at all is grandfathered, as the server has it).
 */
export function unapprovedPapers(
  documents: unknown,
): { pending: number; rejected: number } | null {
  const rows = documentsOf(documents);
  let pending = 0;
  let rejected = 0;
  for (const row of rows) {
    /*
     * Except a driver's PAN card: it is optional, and the server never holds a
     * driver back for it (`driverPapersRefusal`). Counted, a rejected PAN put
     * "Documents not approved yet (1 rejected) — approve them … before
     * assigning this trip" under a driver New Trip was happy to assign.
     */
    if (OPTIONAL_KINDS.has(String(row.kind ?? '').toUpperCase())) {
      continue;
    }
    const state = reviewOf(row.reviewStatus);
    if (state === 'REJECTED') {
      rejected += 1;
    } else if (state === 'PENDING') {
      pending += 1;
    }
  }
  return pending + rejected > 0 ? { pending, rejected } : null;
}

/** `2 pending, 1 rejected` — the server's own wording for the count. */
export function unapprovedLine(
  counts: { pending: number; rejected: number } | null,
): string | null {
  if (!counts) {
    return null;
  }
  return [
    counts.pending ? `${counts.pending} pending` : '',
    counts.rejected ? `${counts.rejected} rejected` : '',
  ]
    .filter(Boolean)
    .join(', ');
}
