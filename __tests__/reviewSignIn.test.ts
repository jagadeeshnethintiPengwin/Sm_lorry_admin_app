/**
 * Settings → Security: the fixed-code rules (the API's — six digits, a simple
 * code allowed and said, the generator never offering one), the test numbers,
 * the body sent to `PUT /settings/security`, and what the two-step note says.
 */
import {
  MAX_TEST_NUMBERS,
  SIMPLE_CODE_NOTE,
  guessableCode,
  isReviewCode,
  nationalMobile,
  randomReviewCode,
  reviewAccountsBody,
  reviewState,
  reviewerNote,
  securityBody,
  testNumberProblem,
  testNumbersOf,
  testNumbersProblem,
  twoStepNote,
} from '../src/utils/reviewSignIn';

describe('review codes', () => {
  it('flags a repeat or a straight run as simple — and still accepts it, as the API now does', () => {
    for (const code of [
      '000000',
      '777777',
      '123456',
      '345678',
      '987654',
      '654321',
    ]) {
      expect(guessableCode(code)).toBe(true);
      expect(isReviewCode(code)).toBe(true);
    }
    expect(guessableCode('480173')).toBe(false);
    expect(isReviewCode('480173')).toBe(true);
    expect(isReviewCode('48017')).toBe(false);
    expect(isReviewCode('48017a')).toBe(false);
  });

  it('says what a simple code means in the web card’s words', () => {
    expect(SIMPLE_CODE_NOTE).toBe(
      'Simple code — anyone who tries this number with it can open the account. Use it only for a test account with no real customer data.',
    );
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
  });

  it('no longer refuses a simple code — the server takes it', () => {
    expect(reviewState('9912652752', '123456')).toEqual({ on: true, problem: null });
    expect(reviewState('9912652752', '111111')).toEqual({ on: true, problem: null });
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

  it('leaves the session fields out when the screen has none to send', () => {
    const body = securityBody(input) as Record<string, unknown>;
    expect(body).not.toHaveProperty('sessionTimeout');
    expect(body).not.toHaveProperty('ipAllowlist');
    expect(body).not.toHaveProperty('reviewAccounts');
  });

  it('carries the test numbers canonical, the session timeout and a trimmed allowlist', () => {
    const body = securityBody({
      ...input,
      testNumbers: [
        { phone: '9876543211', code: '123456' },
        { phone: '', code: '' },
      ],
      sessionTimeout: '2 hours',
      ipAllowlist: ' 103.21.44.0/24 ',
    });
    expect(body.reviewAccounts).toEqual([{ phone: '+919876543211', code: '123456' }]);
    expect(body.sessionTimeout).toBe('2 hours');
    expect(body.ipAllowlist).toBe('103.21.44.0/24');
  });

  it('keeps the test numbers out for an account not shown them', () => {
    const body = securityBody(
      { ...input, testNumbers: [{ phone: '9876543211', code: '123456' }] },
      { review: false },
    );
    expect(body).not.toHaveProperty('reviewAccounts');
  });

  it('sends an emptied list as empty — that is how the last one is removed', () => {
    expect(securityBody({ ...input, testNumbers: [] }).reviewAccounts).toEqual([]);
  });
});

describe('test numbers', () => {
  it('reads the stored list into ten-digit rows, ignoring junk, at most ten', () => {
    expect(
      testNumbersOf([
        { phone: '+919876543211', code: '123456' },
        null,
        'x',
        { phone: 9, code: 12 },
      ]),
    ).toEqual([
      { phone: '9876543211', code: '123456' },
      { phone: '', code: '' },
    ]);
    expect(testNumbersOf(undefined)).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => ({
      phone: `+9198765432${String(i).padStart(2, '0')}`,
      code: '480173',
    }));
    expect(testNumbersOf(many)).toHaveLength(MAX_TEST_NUMBERS);
  });

  it('names a bad number, a short code and a repeat — in the web card’s words', () => {
    const rows = [
      { phone: '98765', code: '480173' },
      { phone: '9876543213', code: '12' },
      { phone: '9876543211', code: '480173' },
      { phone: '9876543212', code: '480173' },
      { phone: '9912652752', code: '111111' },
      { phone: '', code: '' },
    ];
    expect(testNumberProblem(rows, 0, '')).toBe('Enter a 10-digit mobile number.');
    expect(testNumberProblem(rows, 1, '')).toBe('The code must be 6 digits.');
    expect(testNumberProblem(rows, 2, '')).toBeNull();
    expect(testNumberProblem([rows[2], rows[2]], 1, '')).toBe(
      'This number is already listed.',
    );
    // The review number counts as listed.
    expect(testNumberProblem(rows, 4, '+91 99126 52752')).toBe(
      'This number is already listed.',
    );
    // A simple code is fine; a blank row is no problem.
    expect(testNumberProblem(rows, 4, '')).toBeNull();
    expect(testNumberProblem(rows, 5, '')).toBeNull();
  });

  it('reports the first row that cannot be saved, by its number', () => {
    expect(
      testNumbersProblem(
        [
          { phone: '9876543211', code: '480173' },
          { phone: '98765', code: '480173' },
        ],
        '',
      ),
    ).toBe('Test number 2: Enter a 10-digit mobile number.');
    expect(testNumbersProblem([{ phone: '9876543211', code: '123456' }], '')).toBeNull();
  });

  it('drops blank rows and sends the rest canonical', () => {
    expect(
      reviewAccountsBody([
        { phone: '9876543211', code: '123456' },
        { phone: '', code: '' },
      ]),
    ).toEqual([{ phone: '+919876543211', code: '123456' }]);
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
