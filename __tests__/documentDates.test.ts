/**
 * Document dates: which papers carry an expiry, the server's "expired" rule
 * (the whole expiry day has passed), how dates are written ('12 Mar 2026', the
 * IST day), the validity chip's words and tone at every boundary, the dates
 * line, the approval blocker's sentence, the pair checks a form runs before
 * saving, and what "Approve all" reports.
 *
 * Every clock is pinned. Nothing here depends on the machine's time zone —
 * the helper does its own IST arithmetic, as the server formats in IST.
 */
import {
  EXPIRING_KINDS,
  EXPIRY_NOT_AFTER_ISSUE,
  ISSUE_DATE_IN_FUTURE,
  approvalBlocker,
  approveAllQueue,
  approveAllSummary,
  canonicalKind,
  carriesDates,
  carriesExpiry,
  checkDocumentDates,
  compactDateParts,
  dateParts,
  datesLine,
  dayAfter,
  daysLeft,
  documentLabel,
  formatDate,
  isExpired,
  liveHealth,
  needsExpiry,
  nothingOnFileLine,
  storedHealthWithoutDate,
  toDateInput,
  validity,
} from '../src/utils/documentDates';

/** 29 Sep 2026, noon in India. */
const NOW = new Date('2026-09-29T06:30:00.000Z');

describe('which papers carry dates', () => {
  it('matches the server list of papers with an expiry', () => {
    expect([...EXPIRING_KINDS].sort()).toEqual(['DL', 'FIT', 'INS', 'PUC', 'RC']);
  });

  it('knows the expiring kinds, in any case, and the legacy LICENCE rows', () => {
    for (const kind of ['DL', 'RC', 'INS', 'FIT', 'PUC', 'ins', ' puc ', 'LICENCE']) {
      expect(carriesExpiry(kind)).toBe(true);
    }
    expect(canonicalKind('licence')).toBe('DL');
  });

  it('gives Aadhaar, PAN, photos and card backs no expiry', () => {
    for (const kind of ['AADHAAR', 'PAN', 'PHOTO_FRONT', 'RC_BACK', 'INS_BACK', '', null, undefined]) {
      expect(carriesExpiry(kind)).toBe(false);
    }
  });

  it('gives photos and the back of a card no dates of their own', () => {
    expect(carriesDates('AADHAAR')).toBe(true);
    expect(carriesDates('DL')).toBe(true);
    expect(carriesDates('PHOTO_1')).toBe(false);
    expect(carriesDates('AADHAAR_BACK')).toBe(false);
    expect(carriesDates('')).toBe(false);
  });
});

describe('isExpired — the server rule (expiresAt + 24h <= now)', () => {
  const expiry = '2026-03-12'; // midnight UTC, as a date-only expiry is stored

  it('is still valid through the whole expiry day', () => {
    expect(isExpired(expiry, new Date('2026-03-12T00:00:00.000Z'))).toBe(false);
    expect(isExpired(expiry, new Date('2026-03-12T23:59:59.999Z'))).toBe(false);
  });

  it('expires the moment that day is over', () => {
    expect(isExpired(expiry, new Date('2026-03-13T00:00:00.000Z'))).toBe(true);
    expect(isExpired(expiry, NOW)).toBe(true);
  });

  it('treats a missing or unreadable expiry as not expired', () => {
    expect(isExpired(null, NOW)).toBe(false);
    expect(isExpired(undefined, NOW)).toBe(false);
    expect(isExpired('', NOW)).toBe(false);
    expect(isExpired('not a date', NOW)).toBe(false);
  });
});

describe('formatDate / toDateInput / dayAfter', () => {
  it("writes '12 Mar 2026', two-digit day, as the server does", () => {
    expect(formatDate('2026-03-12')).toBe('12 Mar 2026');
    expect(formatDate('2026-03-05T00:00:00.000Z')).toBe('05 Mar 2026');
    expect(formatDate(new Date('2041-03-11T00:00:00.000Z'))).toBe('11 Mar 2041');
  });

  it('reads a stored instant as the IST day it names', () => {
    // IST midnight of 12 Mar, as the driver app stores a picked date.
    expect(formatDate('2026-03-11T18:30:00.000Z')).toBe('12 Mar 2026');
    expect(toDateInput('2026-03-11T18:30:00.000Z')).toBe('2026-03-12');
    expect(toDateInput('2026-03-12T00:00:00.000Z')).toBe('2026-03-12');
    expect(toDateInput('2026-03-12')).toBe('2026-03-12');
  });

  it('returns nothing for a missing or unreadable date', () => {
    expect(formatDate(null)).toBeNull();
    expect(formatDate('garbage')).toBeNull();
    expect(toDateInput(undefined)).toBe('');
    expect(toDateInput('garbage')).toBe('');
  });

  it('finds the day after, across months and leap days', () => {
    expect(dayAfter('2026-02-28')).toBe('2026-03-01');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('')).toBe('');
  });
});

describe('validity — the chip', () => {
  const at = (expiresAt: string | null, kind = 'INS') => validity(expiresAt, kind, NOW);

  it('reads years, months and days left while comfortably valid', () => {
    expect(at('2030-09-29')).toEqual({ tone: 'ok', label: 'Valid · 4 yrs left' });
    expect(at('2027-09-29')).toEqual({ tone: 'ok', label: 'Valid · 1 yr left' });
    expect(at('2027-03-01')).toEqual({ tone: 'ok', label: 'Valid · 5 months left' });
    expect(at('2026-10-30')).toEqual({ tone: 'ok', label: 'Valid · 31 days left' });
    expect(at('2026-11-28')).toEqual({ tone: 'ok', label: 'Valid · 60 days left' });
    expect(at('2026-12-01')).toEqual({ tone: 'ok', label: 'Valid · 2 months left' });
    expect(at('2027-09-28')).toEqual({ tone: 'ok', label: 'Valid · 11 months left' });
  });

  it('turns amber inside the 30-day window', () => {
    expect(at('2026-10-29')).toEqual({ tone: 'warn', label: 'Expiring in 30 days' });
    expect(at('2026-10-22')).toEqual({ tone: 'warn', label: 'Expiring in 23 days' });
    expect(at('2026-09-30')).toEqual({ tone: 'warn', label: 'Expires tomorrow' });
    expect(at('2026-09-29')).toEqual({ tone: 'warn', label: 'Expires today' });
  });

  it('turns red once expired, counting from the day after the expiry', () => {
    expect(at('2026-09-28')).toEqual({ tone: 'bad', label: 'Expired yesterday' });
    expect(at('2026-09-17')).toEqual({ tone: 'bad', label: 'Expired 12 days ago' });
    expect(at('2026-06-01')).toEqual({ tone: 'bad', label: 'Expired 3 months ago' });
    expect(at('2024-01-01')).toEqual({ tone: 'bad', label: 'Expired 2 yrs ago' });
  });

  it('asks for an expiry on a paper that should carry one', () => {
    expect(at(null, 'DL')).toEqual({ tone: 'warn', label: 'No expiry date' });
    expect(at(null, 'LICENCE')).toEqual({ tone: 'warn', label: 'No expiry date' });
    expect(at('', 'PUC')).toEqual({ tone: 'warn', label: 'No expiry date' });
  });

  it('says nothing for a paper with no expiry to carry', () => {
    expect(at(null, 'AADHAAR')).toBeNull();
    expect(at(null, 'PAN')).toBeNull();
    expect(at(null, 'PHOTO_FRONT')).toBeNull();
    expect(at(null, 'RC_BACK')).toBeNull();
  });

  it('still reads an expiry recorded on a non-expiring kind (the server blocks it too)', () => {
    expect(at('2026-09-17', 'AADHAAR')).toEqual({ tone: 'bad', label: 'Expired 12 days ago' });
  });

  it('never disagrees with isExpired at the boundary', () => {
    const expiry = '2026-03-12';
    const start = Date.parse('2026-03-11T00:00:00.000Z');
    for (let hour = 0; hour <= 72; hour += 1) {
      const now = new Date(start + hour * 3_600_000);
      const chip = validity(expiry, 'INS', now);
      expect(chip?.tone === 'bad').toBe(isExpired(expiry, now));
      expect((daysLeft(expiry, now) ?? 0) < 0).toBe(isExpired(expiry, now));
    }
  });

  it('counts an IST-midnight expiry to the IST day', () => {
    // Valid till 12 Mar (IST), read at 10:00 IST on 12 Mar and on 13 Mar.
    const expiry = '2026-03-11T18:30:00.000Z';
    expect(validity(expiry, 'DL', new Date('2026-03-12T04:30:00.000Z'))?.label).toBe(
      'Expires today',
    );
    expect(validity(expiry, 'DL', new Date('2026-03-13T04:30:00.000Z'))?.label).toBe(
      'Expired yesterday',
    );
  });
});

describe('liveHealth / needsExpiry', () => {
  it('recomputes the health from the expiry, today', () => {
    expect(liveHealth('2030-01-01', NOW)).toBe('VALID');
    expect(liveHealth('2026-10-10', NOW)).toBe('EXPIRING');
    expect(liveHealth('2026-09-01', NOW)).toBe('EXPIRED');
    expect(liveHealth(null, NOW)).toBeNull();
  });

  it('flags an expiring paper with no expiry on file, and only that', () => {
    expect(needsExpiry('INS', null)).toBe(true);
    expect(needsExpiry('DL', '')).toBe(true);
    expect(needsExpiry('INS', '2030-01-01')).toBe(false);
    expect(needsExpiry('AADHAAR', null)).toBe(false);
  });
});

describe('datesLine', () => {
  it('writes both dates', () => {
    expect(datesLine('DL', '2021-03-12', '2041-03-11')).toBe(
      'Issued 12 Mar 2021 · Valid till 11 Mar 2041',
    );
  });

  it('says when the issue date was never recorded', () => {
    expect(datesLine('INS', null, '2027-03-11')).toBe(
      'Issue date not recorded · Valid till 11 Mar 2027',
    );
    expect(datesLine('AADHAAR', null, null)).toBe('Issue date not recorded');
    expect(datesLine('PAN', '2019-07-01', null)).toBe('Issued 01 Jul 2019');
  });

  it('leaves photos and card backs alone unless they carry dates anyway', () => {
    expect(datesLine('PHOTO_FRONT', null, null)).toBeNull();
    expect(datesLine('RC_BACK', null, null)).toBeNull();
    expect(datesLine('RC_BACK', '2021-01-01', null)).toBe('Issued 01 Jan 2021');
  });

  it('exposes the parts so the dates can be set in a heavier weight', () => {
    expect(dateParts('DL', '2021-03-12', null)).toEqual([
      { label: 'Issued', value: '12 Mar 2021' },
    ]);
  });
});

describe('compactDateParts — the list-row / picker form', () => {
  it('writes both dates, IST days, in the order the profiles use', () => {
    expect(compactDateParts('DL', '2021-03-12', '2041-03-11')).toEqual([
      { label: 'Issued', value: '12 Mar 2021' },
      { label: 'Valid till', value: '11 Mar 2041' },
    ]);
    // IST midnight saved by the driver app reads as the day it names.
    expect(compactDateParts('INS', '2025-10-02T18:30:00.000Z', null)).toEqual([
      { label: 'Issued', value: '03 Oct 2025' },
      { label: 'Valid till', value: null },
    ]);
  });

  it('keeps both labels on an expiring paper, a null value for the missing one', () => {
    expect(compactDateParts('RC', null, '2034-01-03')).toEqual([
      { label: 'Issued', value: null },
      { label: 'Valid till', value: '03 Jan 2034' },
    ]);
    expect(compactDateParts('licence', null, null)).toEqual([
      { label: 'Issued', value: null },
      { label: 'Valid till', value: null },
    ]);
  });

  it('gives Aadhaar and PAN no "Valid till" unless one is recorded anyway', () => {
    expect(compactDateParts('PAN', '2019-07-01', null)).toEqual([
      { label: 'Issued', value: '01 Jul 2019' },
    ]);
    expect(compactDateParts('AADHAAR', null, '2030-01-01')).toEqual([
      { label: 'Issued', value: null },
      { label: 'Valid till', value: '01 Jan 2030' },
    ]);
  });

  it('has nothing to say for photos and card backs without dates', () => {
    expect(compactDateParts('PHOTO_1', null, null)).toBeNull();
    expect(compactDateParts('RC_BACK', null, null)).toBeNull();
  });
});

describe('approvalBlocker — the server sentence', () => {
  it('names the paper and the day it lapsed', () => {
    expect(approvalBlocker({ kind: 'INS', expiresAt: '2026-03-12' }, NOW)).toBe(
      'This insurance expired on 12 Mar 2026 — ask for the renewed one instead of approving it.',
    );
    expect(approvalBlocker({ kind: 'LICENCE', expiresAt: '2026-03-12' }, NOW)).toBe(
      'This driving licence expired on 12 Mar 2026 — ask for the renewed one instead of approving it.',
    );
  });

  it('lets through a paper in date, on its last day, or with no expiry', () => {
    expect(approvalBlocker({ kind: 'INS', expiresAt: '2030-01-01' }, NOW)).toBeNull();
    expect(approvalBlocker({ kind: 'PUC', expiresAt: '2026-09-29' }, NOW)).toBeNull();
    expect(approvalBlocker({ kind: 'DL', expiresAt: null }, NOW)).toBeNull();
  });

  it('names kinds the way the server does', () => {
    expect(documentLabel('RC')).toBe('registration certificate');
    expect(documentLabel('RC_BACK')).toBe('registration certificate');
    expect(documentLabel('FIT')).toBe('fitness certificate');
    expect(documentLabel('PUC')).toBe('pollution certificate');
    expect(documentLabel('PAN')).toBe('PAN card');
    expect(documentLabel('PHOTO_1')).toBe('document');
  });
});

describe('checkDocumentDates — the pair rules, in the server words', () => {
  it('uses the exact server messages', () => {
    expect(ISSUE_DATE_IN_FUTURE).toBe(
      'The issue date cannot be in the future — use the date printed on the document',
    );
    expect(EXPIRY_NOT_AFTER_ISSUE).toBe('The expiry date must be after the issue date');
  });

  it('refuses an issue date after today', () => {
    expect(checkDocumentDates({ issuedAt: '2026-09-30' }, NOW)).toEqual({
      issuedAt: ISSUE_DATE_IN_FUTURE,
    });
  });

  it('accepts today, judged by the IST day even before 05:30 IST', () => {
    // 01:30 IST on 29 Sep is still 28 Sep in UTC.
    const early = new Date('2026-09-28T20:00:00.000Z');
    expect(checkDocumentDates({ issuedAt: '2026-09-29' }, early)).toEqual({});
  });

  it('refuses an expiry on or before the issue date', () => {
    expect(
      checkDocumentDates({ issuedAt: '2021-03-12', expiresAt: '2021-03-12' }, NOW),
    ).toEqual({ expiresAt: EXPIRY_NOT_AFTER_ISSUE });
    expect(
      checkDocumentDates({ issuedAt: '2021-03-12', expiresAt: '2020-01-01' }, NOW),
    ).toEqual({ expiresAt: EXPIRY_NOT_AFTER_ISSUE });
  });

  it('accepts a sound pair, either date alone, or neither', () => {
    expect(
      checkDocumentDates({ issuedAt: '2021-03-12', expiresAt: '2041-03-11' }, NOW),
    ).toEqual({});
    expect(checkDocumentDates({ expiresAt: '2020-01-01' }, NOW)).toEqual({});
    expect(checkDocumentDates({ issuedAt: '2021-03-12' }, NOW)).toEqual({});
    expect(checkDocumentDates({ issuedAt: '', expiresAt: '' }, NOW)).toEqual({});
  });
});

describe('approveAllSummary', () => {
  it('reports a clean sweep as a success', () => {
    expect(approveAllSummary({ approved: 3, skippedExpired: 0 })).toEqual({
      tone: 'ok',
      title: '3 documents approved',
      message: 'Every pending document is now approved.',
    });
    expect(approveAllSummary({ approved: 1, skippedExpired: 0 }).title).toBe(
      '1 document approved',
    );
  });

  it('reports expired papers left pending as a warning', () => {
    expect(approveAllSummary({ approved: 2, skippedExpired: 1 })).toEqual({
      tone: 'warn',
      title: '2 approved · 1 left pending',
      message:
        '1 document has expired and was left pending — ask for the renewed one instead of approving it.',
    });
    expect(approveAllSummary({ approved: 0, skippedExpired: 2 })).toEqual({
      tone: 'warn',
      title: 'Nothing approved',
      message:
        '2 documents have expired and were left pending — ask for the renewed ones instead of approving them.',
    });
  });

  it('says when there was nothing to do', () => {
    expect(approveAllSummary({ approved: 0, skippedExpired: 0 }).title).toBe(
      'Nothing to approve',
    );
  });

  /*
   * The server now leaves papers with nothing on file (no scan, no number)
   * pending, and counts them — approving those placeholders made a lorry with
   * no papers assignable (web bug B2, fixed in the backend).
   */
  it('reports papers with nothing on file left pending as a warning', () => {
    expect(
      approveAllSummary({ approved: 0, skippedExpired: 0, skippedEmpty: 4 }),
    ).toEqual({
      tone: 'warn',
      title: 'Nothing approved',
      message:
        '4 documents with nothing on file left pending — upload the scan or enter the number, then approve.',
    });
    expect(
      approveAllSummary({ approved: 2, skippedExpired: 1, skippedEmpty: 1 }),
    ).toEqual({
      tone: 'warn',
      title: '2 approved · 2 left pending',
      message:
        '1 document has expired and was left pending — ask for the renewed one instead of approving it.\n\n' +
        '1 document with nothing on file left pending — upload the scan or enter the number, then approve.',
    });
  });

  it('copes with a reply that carries no counts', () => {
    expect(approveAllSummary(undefined)).toEqual({
      tone: 'ok',
      title: 'Documents approved',
      message: 'Every pending document that is still in date has been approved.',
    });
  });
});

describe('approveAllQueue', () => {
  const row = (
    reviewStatus: string,
    hasFile: boolean,
    number: string | null = null,
    blocker: string | null = null,
  ) => ({ reviewStatus, hasFile, number, blocker });

  it('counts only pending papers that are in date and have a scan or a number', () => {
    expect(
      approveAllQueue([
        row('PENDING', true), // a scan — approvable
        row('PENDING', false, 'AP39TA4521'), // a number only — approvable
        row('PENDING', false, '  '), // a blank number is nothing on file
        row('PENDING', false), // the placeholder a new lorry starts with
        row('PENDING', true, null, 'Expired 2 Oct'), // left for a renewal
        row('APPROVED', true),
        row('REJECTED', true), // waits for a new scan, not "approve all"
      ]),
    ).toEqual({ approvable: 2, empty: 2 });
  });

  it('reads a missing status as pending', () => {
    expect(
      approveAllQueue([{ hasFile: true }, { hasFile: false, number: null }]),
    ).toEqual({ approvable: 1, empty: 1 });
  });

  it('words the queue line for the papers it will leave behind', () => {
    expect(nothingOnFileLine(0)).toBe('');
    expect(nothingOnFileLine(1)).toBe(
      '1 has nothing on file yet — upload the scan or enter the number first.',
    );
    expect(nothingOnFileLine(4)).toBe(
      '4 have nothing on file yet — upload the scan or enter the number first.',
    );
  });
});

describe('storedHealthWithoutDate', () => {
  it('drops the EXPIRING every unfiled placeholder is stamped with', () => {
    expect(storedHealthWithoutDate('EXPIRING')).toBeNull();
    expect(storedHealthWithoutDate('expiring')).toBeNull();
    expect(storedHealthWithoutDate(null)).toBeNull();
    expect(storedHealthWithoutDate('')).toBeNull();
  });

  it('keeps a dateless EXPIRED or VALID from older records', () => {
    expect(storedHealthWithoutDate('EXPIRED')).toBe('EXPIRED');
    expect(storedHealthWithoutDate('valid')).toBe('VALID');
  });
});
