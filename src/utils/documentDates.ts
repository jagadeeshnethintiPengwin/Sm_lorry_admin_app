/**
 * The dates on a driver's or a vehicle's paper — when it was issued, when it
 * runs out — and how the office reads them while reviewing.
 *
 * The rules are the server's (`smt-backend/src/common/document-dates.ts`),
 * mirrored rather than reinvented: the review screens grey out Approve on a
 * paper the API would refuse, and a date check here that disagreed with the
 * API would either block a save the server accepts or let one through that it
 * then rejects. The server stays the authority — its sentence is still shown
 * verbatim whenever it says no — this only lets the screen say so first.
 *
 * Pure: no React, no clock of its own. Every function that depends on "today"
 * takes `now`, so the tests can pin it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * India Standard Time, fixed (no daylight saving). Dates are shown and typed
 * as the IST day they name — the same calendar the server formats its
 * "expired on …" sentence in — whatever zone the handset happens to be set to.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Papers that carry an expiry printed on them. Aadhaar, PAN and photos do not. */
export const EXPIRING_KINDS: ReadonlySet<string> = new Set([
  'DL',
  'RC',
  'INS',
  'FIT',
  'PUC',
]);

/** A paper this close to its expiry reads amber — the server's EXPIRING window. */
export const EXPIRING_WITHIN_DAYS = 30;

/** The server's own sentences, word for word, so the form and the API agree. */
export const ISSUE_DATE_IN_FUTURE =
  'The issue date cannot be in the future — use the date printed on the document';
export const EXPIRY_NOT_AFTER_ISSUE = 'The expiry date must be after the issue date';

export type DateLike = string | Date | null | undefined;

/** Milliseconds since the epoch, or null for a missing or unreadable date. */
const timeOf = (value: DateLike): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const at = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(at) ? null : at;
};

/**
 * The kind as the rules key it: upper-cased, with the legacy `LICENCE` rows
 * (filed before the driver app standardised on `DL`) read as the licence they
 * are.
 */
export const canonicalKind = (kind: string | null | undefined): string => {
  const upper = String(kind ?? '').trim().toUpperCase();
  return upper === 'LICENCE' ? 'DL' : upper;
};

/** Whether this kind of paper has an expiry the office must record. */
export const carriesExpiry = (kind: string | null | undefined): boolean =>
  EXPIRING_KINDS.has(canonicalKind(kind));

/**
 * Whether this kind of paper has dates of its own at all.
 *
 * A photograph of the truck has none, and the back of a card shares the
 * front's — so neither gets an "Issue date not recorded" line nagging for
 * something that does not exist.
 */
export const carriesDates = (kind: string | null | undefined): boolean => {
  const upper = canonicalKind(kind);
  return Boolean(upper) && !upper.startsWith('PHOTO') && !upper.endsWith('_BACK');
};

/**
 * Whether a paper has run out — the server's rule exactly.
 *
 * "Valid till 12 Mar" means valid through that day, so a date-only expiry
 * (midnight UTC of the 12th) only counts as expired once the whole day has
 * passed: `expiresAt + 24h <= now`.
 */
export function isExpired(expiresAt: DateLike, now: Date = new Date()): boolean {
  const at = timeOf(expiresAt);
  return at !== null && at + DAY_MS <= now.getTime();
}

/** `12 Mar 2026`, the IST day — the way the office (and the server) reads dates. */
export function formatDate(value: DateLike): string | null {
  const at = timeOf(value);
  if (at === null) {
    return null;
  }
  const ist = new Date(at + IST_OFFSET_MS);
  return `${String(ist.getUTCDate()).padStart(2, '0')} ${
    MONTHS[ist.getUTCMonth()]
  } ${ist.getUTCFullYear()}`;
}

/**
 * A stored date as the `YYYY-MM-DD` a DateField speaks, or `''` when there is
 * none.
 *
 * Read as the IST day rather than by cutting the string at the `T`: a date the
 * driver app saved as IST midnight arrives as `…-11T18:30:00Z`, and slicing
 * that would prefill the form one day early.
 */
export function toDateInput(value: DateLike): string {
  const at = timeOf(value);
  return at === null ? '' : new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The `YYYY-MM-DD` after this one — the earliest expiry a given issue date allows. */
export function dayAfter(isoDay: string): string {
  const at = timeOf(isoDay);
  return at === null ? '' : new Date(at + DAY_MS).toISOString().slice(0, 10);
}

/**
 * Whole days of validity left after today: 0 on the last valid day, -1 the day
 * after it lapses, and null when no expiry is recorded.
 *
 * Counted to the instant the paper lapses (`expiresAt + 24h`, as `isExpired`
 * has it), so the count and the expired/not-expired verdict can never
 * disagree on the boundary.
 */
export function daysLeft(expiresAt: DateLike, now: Date = new Date()): number | null {
  const at = timeOf(expiresAt);
  if (at === null) {
    return null;
  }
  const lapses = at + DAY_MS;
  const t = now.getTime();
  return t < lapses
    ? Math.ceil((lapses - t) / DAY_MS) - 1
    : -(Math.floor((t - lapses) / DAY_MS) + 1);
}

/** The average month — so 1 Jun to 29 Sep reads 3 months, not 4. */
const MONTH_DAYS = 365.25 / 12;

/**
 * `4 yrs`, `5 months`, `45 days` — a span said the way a person would. Days
 * up to two months (where "1 month" would hide weeks), whole months after.
 */
function spanOf(days: number): string {
  if (days >= 365) {
    const years = Math.floor(days / 365);
    return `${years} yr${years === 1 ? '' : 's'}`;
  }
  if (days > 2 * MONTH_DAYS) {
    return `${Math.floor(days / MONTH_DAYS)} months`;
  }
  return `${days} day${days === 1 ? '' : 's'}`;
}

export type ValidityTone = 'ok' | 'warn' | 'bad';
export type Validity = { tone: ValidityTone; label: string };

/**
 * The chip beside a paper: how long it has left, in words, and a tone.
 *
 *   ok   · `Valid · 4 yrs left`
 *   warn · `Expiring in 23 days`, `Expires tomorrow`, `Expires today`, and
 *          `No expiry date` for a paper that should carry one
 *   bad  · `Expired yesterday`, `Expired 12 days ago`
 *
 * Null for a paper that carries no expiry (Aadhaar, PAN, photos) and has none
 * recorded — there is nothing to say. One that has an expiry recorded anyway
 * still gets its chip: the server refuses to approve an expired paper of any
 * kind, so the chip has to say why Approve is greyed out.
 */
export function validity(
  expiresAt: DateLike,
  kind: string | null | undefined,
  now: Date = new Date(),
): Validity | null {
  const left = daysLeft(expiresAt, now);
  if (left === null) {
    return carriesExpiry(kind) ? { tone: 'warn', label: 'No expiry date' } : null;
  }
  if (left < 0) {
    const ago = -left;
    return {
      tone: 'bad',
      label: ago === 1 ? 'Expired yesterday' : `Expired ${spanOf(ago)} ago`,
    };
  }
  if (left === 0) {
    return { tone: 'warn', label: 'Expires today' };
  }
  if (left === 1) {
    return { tone: 'warn', label: 'Expires tomorrow' };
  }
  if (left <= EXPIRING_WITHIN_DAYS) {
    return { tone: 'warn', label: `Expiring in ${left} days` };
  }
  return { tone: 'ok', label: `Valid · ${spanOf(left)} left` };
}

/**
 * The health the server would compute *today*.
 *
 * The API stores `health` when a paper is saved and nothing recomputes it, so
 * an insurance filed as VALID last year still says VALID the week after it
 * lapsed. Wherever an expiry is on file the live reading wins; without one
 * the caller falls back to what was stored.
 */
export function liveHealth(
  expiresAt: DateLike,
  now: Date = new Date(),
): 'VALID' | 'EXPIRING' | 'EXPIRED' | null {
  const left = daysLeft(expiresAt, now);
  if (left === null) {
    return null;
  }
  if (left < 0) {
    return 'EXPIRED';
  }
  return left <= EXPIRING_WITHIN_DAYS ? 'EXPIRING' : 'VALID';
}

/**
 * What a paper's stored `health` is worth when it has no expiry date on file.
 *
 * The server stamps every placeholder a new lorry starts with as EXPIRING — a
 * paper nobody has filed yet — and only ever changes the stamp when a date
 * arrives. So a dateless EXPIRING is that default, not a paper running out: a
 * lorry added a minute ago read "Insurance is expiring · Fitness is expiring ·
 * …" under its plate and in its chips (the web shows the same, its bug B11).
 * Any other stamp (a dateless EXPIRED or VALID from older records) is kept.
 */
export function storedHealthWithoutDate(
  stored: string | null | undefined,
): 'VALID' | 'EXPIRED' | null {
  const value = String(stored ?? '').toUpperCase();
  return value === 'VALID' || value === 'EXPIRED' ? value : null;
}

/** Whether a paper that should carry an expiry has none on file yet. */
export const needsExpiry = (
  kind: string | null | undefined,
  expiresAt: DateLike,
): boolean => carriesExpiry(kind) && timeOf(expiresAt) === null;

export type DatePart = { label: string; value: string | null };

/**
 * The dates line as parts, so a row can set the dates in a heavier weight than
 * the words around them.
 *
 * Always leads with the issue date — "not recorded" when missing, because that
 * is information the office can act on — then the expiry when there is one.
 * Null for a paper with no dates of its own and none recorded.
 */
export function dateParts(
  kind: string | null | undefined,
  issuedAt: DateLike,
  expiresAt: DateLike,
): DatePart[] | null {
  const issued = formatDate(issuedAt);
  const expires = formatDate(expiresAt);
  if (!carriesDates(kind) && !issued && !expires) {
    return null;
  }
  const parts: DatePart[] = [
    issued
      ? { label: 'Issued', value: issued }
      : { label: 'Issue date not recorded', value: null },
  ];
  if (expires) {
    parts.push({ label: 'Valid till', value: expires });
  }
  return parts;
}

/**
 * The dates as a list row or a picker option shows them — the short form.
 *
 * Both labels always, so every row in a column reads `Issued … · Valid till …`
 * in the same place: a missing date is a null value (drawn as a dash) rather
 * than the review screens' "Issue date not recorded" sentence, which is too
 * long for a row. `Valid till` is left off only for a paper that carries no
 * expiry (Aadhaar, PAN) and has none recorded. Null for a paper with no dates
 * of its own and none recorded.
 */
export function compactDateParts(
  kind: string | null | undefined,
  issuedAt: DateLike,
  expiresAt: DateLike,
): DatePart[] | null {
  const issued = formatDate(issuedAt);
  const expires = formatDate(expiresAt);
  if (!carriesDates(kind) && !issued && !expires) {
    return null;
  }
  const parts: DatePart[] = [{ label: 'Issued', value: issued }];
  if (expires || carriesExpiry(kind)) {
    parts.push({ label: 'Valid till', value: expires });
  }
  return parts;
}

/** `Issued 12 Mar 2021 · Valid till 11 Mar 2041`, as one string. */
export function datesLine(
  kind: string | null | undefined,
  issuedAt: DateLike,
  expiresAt: DateLike,
): string | null {
  const parts = dateParts(kind, issuedAt, expiresAt);
  return parts
    ? parts.map(part => (part.value ? `${part.label} ${part.value}` : part.label)).join(' · ')
    : null;
}

const LABELS: Record<string, string> = {
  DL: 'driving licence',
  RC: 'registration certificate',
  INS: 'insurance',
  FIT: 'fitness certificate',
  PUC: 'pollution certificate',
  AADHAAR: 'Aadhaar',
  PAN: 'PAN card',
};

/** How the server names a kind in a sentence — `insurance`, `driving licence`. */
export const documentLabel = (kind: string | null | undefined): string =>
  LABELS[canonicalKind(kind).replace(/_BACK$/, '')] ?? 'document';

/**
 * Why a paper cannot be approved, or null when it can — the server's
 * `approvalBlocker`, sentence and all.
 *
 * Only an expired paper is refused. A missing expiry is a warning on the
 * review screens rather than a block: plenty of papers were filed before
 * dates were asked for, and the office fills them in from the scan.
 */
export function approvalBlocker(
  document: { kind: string | null | undefined; expiresAt: DateLike },
  now: Date = new Date(),
): string | null {
  if (!isExpired(document.expiresAt, now)) {
    return null;
  }
  return `This ${documentLabel(document.kind)} expired on ${formatDate(
    document.expiresAt,
  )} — ask for the renewed one instead of approving it.`;
}

export type DateErrors = { issuedAt?: string; expiresAt?: string };

/**
 * The two rules the server applies to a pair of dates, checked as the operator
 * picks them.
 *
 * Issued no later than today (the IST day — the server allows a day's grace
 * for zones, so this is never the stricter of the two by more than that), and
 * an expiry strictly after the issue. Either date may be empty; whether one is
 * *required* depends on the form and is left to it.
 */
export function checkDocumentDates(
  dates: { issuedAt?: string; expiresAt?: string },
  now: Date = new Date(),
): DateErrors {
  const issued = toDateInput(dates.issuedAt);
  const expires = toDateInput(dates.expiresAt);
  const errors: DateErrors = {};
  if (issued && issued > toDateInput(now)) {
    errors.issuedAt = ISSUE_DATE_IN_FUTURE;
  }
  if (issued && expires && expires <= issued) {
    errors.expiresAt = EXPIRY_NOT_AFTER_ISSUE;
  }
  return errors;
}

const plural = (n: number, one: string, many: string): string =>
  n === 1 ? one : many;

/**
 * What "Approve all" will actually approve, from the rows a screen already has
 * — the server's rule, row by row, so the button never offers more than it
 * does.
 *
 * Only PENDING papers are touched (a rejected one waits for a new scan). Of
 * those, an expired one is left pending (`blocked`), and so is one with
 * nothing on file at all — no scan and no number, the placeholders a new lorry
 * or driver starts with (`empty`). Approving those made a lorry with no papers
 * assignable, which is why the server now leaves them, and the button must not
 * count them.
 */
export function approveAllQueue(
  rows: ReadonlyArray<{
    reviewStatus?: string | null;
    hasFile: boolean;
    number?: string | null;
    blocker?: string | null;
  }>,
): { approvable: number; empty: number } {
  let approvable = 0;
  let empty = 0;
  for (const row of rows) {
    if (String(row.reviewStatus ?? 'PENDING').toUpperCase() !== 'PENDING') {
      continue;
    }
    if (row.blocker) {
      continue;
    }
    if (!row.hasFile && !String(row.number ?? '').trim()) {
      empty += 1;
      continue;
    }
    approvable += 1;
  }
  return { approvable, empty };
}

/** The queue line's warning for papers "Approve all" will leave behind. */
export function nothingOnFileLine(empty: number): string {
  return empty > 0
    ? `${empty} ${plural(empty, 'has', 'have')} nothing on file yet — upload the scan or enter the number first.`
    : '';
}

/**
 * What to tell the office after "Approve all".
 *
 * The server approves every pending paper that is still in date and has
 * something on file, and leaves the expired ones — and the empty placeholders
 * — pending, returning how many of each. A result that skipped some is a
 * warning, not a success: those papers still hold the driver or the truck off
 * the road until a renewed one (or the scan) is filed.
 */
export function approveAllSummary(
  result:
    | { approved?: number; skippedExpired?: number; skippedEmpty?: number }
    | null
    | undefined,
): { tone: 'ok' | 'warn'; title: string; message: string } {
  const approved = Number(result?.approved);
  const skipped = Number(result?.skippedExpired ?? 0);
  // `?? 0` for an API from before the rule — then there is nothing to say.
  const empty = Number(result?.skippedEmpty ?? 0);
  if (!Number.isFinite(approved)) {
    // A reply without the counts — say what was asked for, and no more.
    return {
      tone: 'ok',
      title: 'Documents approved',
      message: 'Every pending document that is still in date has been approved.',
    };
  }

  const skippedLine =
    skipped > 0
      ? `${skipped} ${plural(skipped, 'document has', 'documents have')} expired and ${plural(
          skipped,
          'was',
          'were',
        )} left pending — ask for the renewed ${plural(
          skipped,
          'one',
          'ones',
        )} instead of approving ${plural(skipped, 'it', 'them')}.`
      : '';
  const emptyLine =
    empty > 0
      ? `${empty} ${plural(empty, 'document', 'documents')} with nothing on file left pending — upload the scan or enter the number, then approve.`
      : '';

  if (skipped > 0 || empty > 0) {
    const left = skipped + empty;
    return {
      tone: 'warn',
      title:
        approved > 0
          ? `${approved} approved · ${left} left pending`
          : 'Nothing approved',
      message: [skippedLine, emptyLine].filter(Boolean).join('\n\n'),
    };
  }
  if (approved === 0) {
    return {
      tone: 'ok',
      title: 'Nothing to approve',
      message: 'There were no pending documents left to approve.',
    };
  }
  return {
    tone: 'ok',
    title: `${approved} ${plural(approved, 'document', 'documents')} approved`,
    message:
      approved === 1
        ? 'The pending document is now approved.'
        : 'Every pending document is now approved.',
  };
}
