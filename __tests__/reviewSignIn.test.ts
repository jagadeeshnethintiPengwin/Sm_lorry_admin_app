/**
 * Settings → Security: the review number's code rules (mirroring the API's, so
 * the generator never offers one the server refuses), the body sent to
 * `PUT /settings/security`, and what the two-step note says.
 */
import {
  guessableCode,
  isReviewCode,
  nationalMobile,
  randomReviewCode,
  reviewState,
  reviewerNote,
  securityBody,
  twoStepNote,
} from '../src/utils/reviewSignIn';

describe('review codes', () => {
  it('refuses a repeat, a straight run either way, and the log mode code', () => {
    for (const code of [
      '000000',
      '777777',
      '123456',
      '345678',
      '987654',
      '654321',
    ]) {
      expect(guessableCode(code)).toBe(true);
      expect(isReviewCode(code)).toBe(false);
    }
    expect(isReviewCode('480173')).toBe(true);
    expect(isReviewCode('48017')).toBe(false);
  });

  it('draws again until it has a code the server will take', () => {
    const draws = [111111, 123456, 480173];
    const code = randomReviewCode(() => draws.shift() ?? 0);
    expect(code).toBe('480173');
  });

  it('pads a small draw to six digits', () => {
    expect(randomReviewCode(() => 4213)).toBe('004213');
  });

  it('always answers something acceptable, even from a stuck source', () => {
    expect(isReviewCode(randomReviewCode(() => 111111))).toBe(true);
  });
});

describe('nationalMobile', () => {
  it('reads a pasted number however it was written', () => {
    expect(nationalMobile('+91 99126 52752')).toBe('9912652752');
    expect(nationalMobile('09912652752')).toBe('9912652752');
    expect(nationalMobile('12345')).toBe('');
    expect(nationalMobile(undefined)).toBe('');
  });
});

describe('reviewState', () => {
  it('is simply off with nothing typed', () => {
    expect(reviewState('', '')).toEqual({ on: false, problem: null });
  });

  it('names what is wrong with a half-done setup', () => {
    expect(reviewState('99126', '480173').problem).toMatch(/10-digit/);
    expect(reviewState('9912652752', '48').problem).toMatch(/6 digits/);
    expect(reviewState('9912652752', '123456').problem).toMatch(
      /easy to guess/,
    );
  });

  it('is on with a real number and a good code', () => {
    expect(reviewState('9912652752', '480173')).toEqual({
      on: true,
      problem: null,
    });
  });
});

describe('securityBody', () => {
  const input = {
    twoFactor: true,
    twoStepDelivery: 'phone' as const,
    twoStepPhone: '97045 63679',
    reviewPhone: '9912652752',
    reviewCode: '480173',
  };

  it('sends numbers canonical and the review pair together', () => {
    expect(securityBody(input)).toEqual({
      twoFactor: true,
      twoStepDelivery: 'phone',
      twoStepPhone: '+919704563679',
      reviewPhone: '+919912652752',
      reviewCode: '480173',
    });
  });

  it('clears the code with the number — never a number without its code', () => {
    const body = securityBody({ ...input, reviewPhone: '' });
    expect(body.reviewPhone).toBe('');
    expect(body.reviewCode).toBe('');
  });

  it('sends a blank security phone as blank, the server’s default', () => {
    expect(securityBody({ ...input, twoStepPhone: '' }).twoStepPhone).toBe('');
  });

  it('leaves the review pair out for an account that is not shown it', () => {
    const body = securityBody(input, { review: false });
    expect(body).not.toHaveProperty('reviewPhone');
    expect(body).not.toHaveProperty('reviewCode');
  });

  it('never carries the fields the phone does not edit', () => {
    const body = securityBody(input) as Record<string, unknown>;
    expect(body).not.toHaveProperty('sessionTimeout');
    expect(body).not.toHaveProperty('ipAllowlist');
  });
});

describe('reviewerNote', () => {
  it('is the web panel’s copy text', () => {
    expect(reviewerNote('9912652752', '480173')).toBe(
      'Mobile: 9912652752\nOTP: 480173',
    );
  });
});

describe('twoStepNote', () => {
  it('says off when it is off, whatever the server reports', () => {
    expect(twoStepNote(false, { twoStep: true }).tone).toBe('grey');
  });

  it('reports the server override first', () => {
    expect(twoStepNote(true, { twoStepServerOff: true }).tone).toBe('red');
  });

  it('says where codes go when active', () => {
    expect(
      twoStepNote(true, { twoStep: true, twoStepToPhone: true }).text,
    ).toMatch(/security phone/);
    expect(twoStepNote(true, { twoStep: true, twoStepSms: true }).text).toMatch(
      /own mobile/,
    );
    expect(twoStepNote(true, { twoStep: true }).text).toMatch(/emailed/);
  });

  it('warns when nothing can deliver a code', () => {
    expect(twoStepNote(true, {}).tone).toBe('amber');
  });
});
