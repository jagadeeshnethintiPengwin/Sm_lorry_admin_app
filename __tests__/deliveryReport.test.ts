/**
 * The customer's delivery report as the office reads it: labels and tones per
 * condition, "no report" for an office-recorded or older confirmation (so the
 * screen renders as it did), the problem test the backend uses, the rating
 * clamp, and the approve-anyway question.
 */
import {
  CONDITION_LABEL,
  CONDITION_TONE,
  DELIVERY_CONDITIONS,
  approveAnywayQuestion,
  conditionLabel,
  conditionTone,
  deliveryReportOf,
  photoCountText,
  problemLine,
  ratingOf,
  ratingText,
  reportsProblem,
} from '../src/utils/deliveryReport';

describe('condition labels and tones', () => {
  it('uses the backend wording for every condition', () => {
    expect(DELIVERY_CONDITIONS.map(c => CONDITION_LABEL[c])).toEqual([
      'Received in good condition',
      'Minor damage',
      'Goods damaged',
      'Short / missing items',
    ]);
  });

  it('colours good green, minor damage amber, damaged and shortage red', () => {
    expect(CONDITION_TONE).toEqual({
      GOOD: 'good',
      MINOR_DAMAGE: 'warn',
      DAMAGED: 'bad',
      SHORTAGE: 'bad',
    });
  });

  it('reads a condition case-insensitively and names an unknown one in words', () => {
    expect(conditionLabel(' damaged ')).toBe('Goods damaged');
    expect(conditionTone('shortage')).toBe('bad');
    expect(conditionLabel('WET_GOODS')).toBe('Wet goods');
    expect(conditionTone('WET_GOODS')).toBe('warn');
    expect(conditionLabel(null)).toBeNull();
    expect(conditionTone('')).toBeNull();
  });
});

describe('ratingOf', () => {
  it('keeps whole stars from 1 to 5', () => {
    expect(ratingOf(4)).toBe(4);
    expect(ratingOf('5')).toBe(5);
    expect(ratingOf(3.6)).toBe(4);
  });

  it('drops anything outside 1–5 or not a number', () => {
    expect(ratingOf(0)).toBeNull();
    expect(ratingOf(6)).toBeNull();
    expect(ratingOf(null)).toBeNull();
    expect(ratingOf('great')).toBeNull();
    expect(ratingOf(Number.NaN)).toBeNull();
  });
});

describe('deliveryReportOf', () => {
  it('is null for a confirmation the office recorded for the customer', () => {
    expect(
      deliveryReportOf({
        customerConfirmedAt: '2026-09-28T10:00:00.000Z',
        customerConfirmNote: 'Ravi confirmed on a call at 5 PM',
        customerRating: null,
        customerCondition: null,
        customerIssue: null,
        customerReportPhotos: null,
      }),
    ).toBeNull();
  });

  it('is null for an older trip that has no report fields at all', () => {
    expect(deliveryReportOf({ customerConfirmedAt: null })).toBeNull();
    expect(deliveryReportOf(null)).toBeNull();
  });

  it('reads a clean hand-over with a rating and a comment', () => {
    expect(
      deliveryReportOf({
        customerConfirmedAt: '2026-09-28T10:00:00.000Z',
        customerConfirmNote: '  Driver was on time  ',
        customerRating: 5,
        customerCondition: 'GOOD',
        customerIssue: null,
        customerReportPhotos: null,
      }),
    ).toEqual({
      rating: 5,
      condition: 'GOOD',
      conditionLabel: 'Received in good condition',
      tone: 'good',
      problem: false,
      issue: null,
      photos: [],
      comment: 'Driver was on time',
      confirmedAt: '2026-09-28T10:00:00.000Z',
    });
  });

  it('reads a problem with its issue and signed photos, dropping blanks', () => {
    const report = deliveryReportOf({
      customerConfirmedAt: '2026-09-28T10:00:00.000Z',
      customerConfirmNote: null,
      customerRating: 2,
      customerCondition: 'DAMAGED',
      customerIssue: 'Two cartons crushed',
      customerReportPhotos: [
        'https://api.example.com/uploads/a.jpg?e=1&s=x',
        '',
        'https://api.example.com/uploads/b.jpg?e=1&s=y',
      ],
    });
    expect(report).toMatchObject({
      rating: 2,
      conditionLabel: 'Goods damaged',
      tone: 'bad',
      problem: true,
      issue: 'Two cartons crushed',
      comment: null,
    });
    expect(report?.photos).toEqual([
      'https://api.example.com/uploads/a.jpg?e=1&s=x',
      'https://api.example.com/uploads/b.jpg?e=1&s=y',
    ]);
  });

  it('counts a report with only photos or only a rating', () => {
    expect(
      deliveryReportOf({ customerReportPhotos: ['https://x/uploads/a.jpg'] }),
    ).not.toBeNull();
    expect(deliveryReportOf({ customerRating: 3 })?.rating).toBe(3);
  });
});

describe('reportsProblem', () => {
  it('is true for anything but a clean hand-over', () => {
    expect(reportsProblem({ customerCondition: 'MINOR_DAMAGE' })).toBe(true);
    expect(reportsProblem({ customerCondition: 'SHORTAGE' })).toBe(true);
    expect(reportsProblem({ customerCondition: 'GOOD' })).toBe(false);
    expect(reportsProblem({ customerCondition: null })).toBe(false);
    expect(reportsProblem(undefined)).toBe(false);
  });
});

describe('the words the office reads', () => {
  const damaged = deliveryReportOf({
    customerCondition: 'DAMAGED',
    customerIssue: 'Two cartons crushed',
  })!;

  it('puts the problem in one line', () => {
    expect(problemLine(damaged)).toBe('Goods damaged — Two cartons crushed');
    expect(
      problemLine(deliveryReportOf({ customerCondition: 'SHORTAGE' })!),
    ).toBe('Short / missing items');
  });

  it('asks before approving, without doubling a full stop', () => {
    expect(approveAnywayQuestion(damaged)).toBe(
      'The customer reported: Goods damaged — Two cartons crushed. Approve anyway?',
    );
    expect(
      approveAnywayQuestion(
        deliveryReportOf({
          customerCondition: 'SHORTAGE',
          customerIssue: '3 bags missing.',
        })!,
      ),
    ).toBe(
      'The customer reported: Short / missing items — 3 bags missing. Approve anyway?',
    );
  });

  it('says the rating and the photo count', () => {
    expect(ratingText(4)).toBe('4/5');
    expect(ratingText(null)).toBeNull();
    expect(photoCountText(1)).toBe('1 photo');
    expect(photoCountText(3)).toBe('3 photos');
    expect(photoCountText(0)).toBeNull();
  });
});
