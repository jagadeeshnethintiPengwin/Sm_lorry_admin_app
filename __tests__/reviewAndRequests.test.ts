/**
 * Two office verdicts: a paper's review (who decided, when, why — and a reason
 * required to reject an expired one), and the answer to a customer's vehicle
 * request (which answers are allowed, the note the DTO will accept, and the
 * per-status counts behind the tabs).
 */
import {
  REVIEW_NOTE_MAX,
  rejectNoteRequired,
  rejectionReason,
  reviewLine,
  suggestedRejectNote,
  validateRejectNote,
} from '../src/utils/docReview';
import {
  NOTE_MAX,
  answerBody,
  answersFor,
  canAnswer,
  companyBadge,
  defaultAnswer,
  requestCompanyOf,
  requestCounts,
  statusLabel,
} from '../src/utils/vehicleRequests';

describe('reviewLine', () => {
  it('names the verdict, the reviewer and the day', () => {
    expect(
      reviewLine({
        reviewStatus: 'APPROVED',
        reviewedBy: 'Ravi',
        reviewedAt: '2026-09-12T06:00:00Z',
      }),
    ).toBe('Approved by Ravi · 12 Sep 2026');
    expect(reviewLine({ reviewStatus: 'REJECTED' })).toBe('Rejected');
  });

  it('says nothing about a paper still waiting', () => {
    expect(reviewLine({ reviewStatus: 'PENDING', reviewedBy: 'Ravi' })).toBeNull();
    expect(reviewLine(null)).toBeNull();
  });

  it('keeps the reason only with a rejection', () => {
    expect(rejectionReason({ reviewStatus: 'REJECTED', reviewNote: ' Blurred ' })).toBe('Blurred');
    expect(rejectionReason({ reviewStatus: 'APPROVED', reviewNote: 'ok' })).toBeNull();
  });
});

describe('rejecting', () => {
  const blocker = 'This insurance expired on 01 Sep 2026 — ask for the renewed one instead of approving it.';

  it('insists on a reason for an expired paper only', () => {
    expect(rejectNoteRequired(blocker)).toBe(true);
    expect(rejectNoteRequired(null)).toBe(false);
    expect(validateRejectNote('  ', true)).toBeTruthy();
    expect(validateRejectNote('', false)).toBeUndefined();
    expect(validateRejectNote('x'.repeat(REVIEW_NOTE_MAX + 1), false)).toBeTruthy();
  });

  it('starts an expired paper’s reason with the fix', () => {
    expect(suggestedRejectNote('insurance', blocker)).toBe(
      'Insurance has expired — please upload the renewed one.',
    );
    expect(suggestedRejectNote('insurance', null)).toBe('');
  });
});

describe('answering a vehicle request', () => {
  it('only while the request is still open to one', () => {
    expect(canAnswer('OPEN')).toBe(true);
    expect(canAnswer('QUOTED')).toBe(true);
    expect(canAnswer('CLOSED')).toBe(false);
    expect(canAnswer('CANCELLED')).toBe(false);
  });

  it('opens on the likely next step', () => {
    expect(defaultAnswer('OPEN')).toBe('QUOTED');
    expect(defaultAnswer('QUOTED')).toBe('CONFIRMED');
  });

  it('does not offer Cancel once the request is a booking', () => {
    expect(answersFor('bk_1').map(a => a.value)).not.toContain('CANCELLED');
    expect(answersFor(null).map(a => a.value)).toContain('CANCELLED');
  });

  it('builds the PATCH body, leaving a blank note out', () => {
    expect(answerBody('QUOTED', '  ')).toEqual({ body: { status: 'QUOTED' } });
    expect(answerBody('QUOTED', ' ₹48,000 Thursday ')).toEqual({
      body: { status: 'QUOTED', note: '₹48,000 Thursday' },
    });
    expect(answerBody('CLOSED', 'x').error).toBeTruthy();
    expect(answerBody('CLOSED', 'x'.repeat(NOTE_MAX + 1)).error).toBeTruthy();
  });

  it('counts each state for the tabs', () => {
    const items = [{ status: 'OPEN' }, { status: 'OPEN' }, { status: 'QUOTED' }];
    expect(requestCounts(items)).toEqual({ ALL: 3, OPEN: 2, QUOTED: 1 });
    expect(requestCounts(items, { OPEN: 5 })).toEqual({ OPEN: 5, ALL: 3 });
    expect(statusLabel('CONFIRMED')).toBe('Confirmed');
  });
});

describe('a request filed for a company', () => {
  const filed = {
    bookedFor: 'COMPANY',
    companyName: ' Sri Sai Traders ',
    companyGstin: '36ABCDE1234F1Z5',
    companyAddress: 'Plot 12, Kukatpally, Hyderabad',
    senderName: 'Ravi',
    senderPhone: '9876543210',
  };

  it('maps the company and the person handing the load over', () => {
    expect(requestCompanyOf(filed)).toEqual({
      companyName: 'Sri Sai Traders',
      gstin: '36ABCDE1234F1Z5',
      address: 'Plot 12, Kukatpally, Hyderabad',
      senderName: 'Ravi',
      senderPhone: '9876543210',
    });
    expect(companyBadge(filed)).toBe('Company · Sri Sai Traders');
  });

  it('says nothing for a request the customer filed for themselves', () => {
    expect(requestCompanyOf({ ...filed, bookedFor: 'SELF' })).toBeNull();
    expect(requestCompanyOf({ companyName: 'Stale' })).toBeNull();
    expect(companyBadge({ bookedFor: 'SELF' })).toBeNull();
    expect(companyBadge(null)).toBeNull();
  });

  it('badges a company request even when the name is missing', () => {
    expect(companyBadge({ bookedFor: 'COMPANY' })).toBe('Company · name not given');
  });
});
