/**
 * Settings → Security → the app-review number, the test numbers, where
 * two-step codes go, and the session rules — the web panel's section
 * (`settings/ReviewSignIn.tsx`, `lib/settings.ts`).
 *
 * One customer or driver mobile signs in to the apps with a fixed code instead
 * of a texted one — what Play Store and App Store reviewers need, since they
 * cannot receive an Indian SMS — and up to ten more test numbers do the same
 * with a code each, for the office's own test logins.
 *
 * A simple code (a run or a repeat — 123456, 111111) is allowed: the owner
 * decided on 2026-10-10 that a test account may use one, and the API takes it.
 * This file used to refuse one as "too easy to guess", which blocked a save
 * the server would have accepted. Now the screen says what a simple code
 * means, as the web card does, and leaves the choice to the office. The
 * generator still never offers one.
 */

/** Where two-step sign-in codes go — `TWO_STEP_DELIVERIES` on the server. */
export type TwoStepDelivery = 'phone' | 'own-mobile' | 'email';

export const TWO_STEP_DELIVERIES: ReadonlyArray<{
  value: TwoStepDelivery;
  label: string;
}> = [
  { value: 'phone', label: 'The security phone' },
  { value: 'own-mobile', label: "Each admin's own mobile" },
  { value: 'email', label: "Each admin's email" },
];

/** The office security phone until Settings says otherwise — the server's default. */
export const DEFAULT_TWO_STEP_PHONE = '+919704563679';

/** A whole number in `[0, max)`. */
export type RandomIndex = (max: number) => number;

/**
 * A run, a repeat, or a straight sequence (123456, 111111, 987654) —
 * anybody's first guess. Allowed, but said: see `SIMPLE_CODE_NOTE`.
 */
export function guessableCode(code: string): boolean {
  return (
    /^\d{6}$/.test(code) &&
    (/^(\d)\1{5}$/.test(code) ||
      '0123456789'.includes(code) ||
      '9876543210'.includes(code))
  );
}

/** Six digits — all the API asks of a fixed code. */
export function isReviewCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

/** What a simple code costs, said where it is chosen — the web card's words. */
export const SIMPLE_CODE_NOTE =
  'Simple code — anyone who tries this number with it can open the account. Use it only for a test account with no real customer data.';

/**
 * The platform's secure generator when it has one, `Math.random` otherwise —
 * the same trade-off the starting-password generator makes: Hermes installs no
 * `crypto.getRandomValues`, and a native module for one button is more than it
 * is worth. The server still refuses any code that is easy to guess.
 */
const defaultRandom: RandomIndex = max => {
  const cryptoApi = (
    globalThis as {
      crypto?: { getRandomValues?: (array: Uint32Array) => Uint32Array };
    }
  ).crypto;
  if (cryptoApi?.getRandomValues) {
    const buffer = new Uint32Array(1);
    cryptoApi.getRandomValues(buffer);
    return buffer[0] % max;
  }
  return Math.floor(Math.random() * max);
};

/** A fresh six-digit code, drawn again until it is not a simple one. */
export function randomReviewCode(random: RandomIndex = defaultRandom): string {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = String(random(1_000_000)).padStart(6, '0');
    if (!guessableCode(code)) {
      return code;
    }
  }
  /* Only a broken random source gets here; this one passes the rules. */
  return '480173';
}

/** The ten national digits of an Indian mobile, or '' if it is not one. */
export function nationalMobile(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const national = digits.length > 10 ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(national) ? national : '';
}

/** `9912652752` → `+91 99126 52752`. */
export function displayMobile(national: string): string {
  return /^\d{10}$/.test(national)
    ? `+91 ${national.slice(0, 5)} ${national.slice(5)}`
    : national;
}

export type ReviewState =
  | { on: true; problem: null }
  | { on: false; problem: string | null };

/**
 * Whether the review number is set up, and what is wrong if it is half done.
 *
 * Nothing typed is simply off — not a problem. A number with no 6-digit code
 * is named so the owner can fix it before Save is refused. A simple code is
 * on — the screen shows `SIMPLE_CODE_NOTE` beside it, it does not refuse it.
 */
export function reviewState(phoneDigits: string, code: string): ReviewState {
  if (!phoneDigits && !code) {
    return { on: false, problem: null };
  }
  if (!nationalMobile(phoneDigits)) {
    return { on: false, problem: 'Enter a 10-digit mobile number.' };
  }
  if (!isReviewCode(code)) {
    return { on: false, problem: 'The code must be 6 digits.' };
  }
  return { on: true, problem: null };
}

// ------------------------------------------------------------ test numbers

/** How many test numbers the API keeps — `MAX_REVIEW_ACCOUNTS` on the server. */
export const MAX_TEST_NUMBERS = 10;

/** One test number as the screen holds it: ten national digits and a code. */
export type TestNumberRow = { phone: string; code: string };

/** As stored and sent: the phone canonical, `+919876543211`. */
export type ReviewAccount = { phone: string; code: string };

/** The stored list → the screen's rows, ignoring anything malformed. */
export function testNumbersOf(stored: unknown): TestNumberRow[] {
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map(row => ({
      phone: nationalMobile(typeof row.phone === 'string' ? row.phone : ''),
      code: typeof row.code === 'string' ? row.code.replace(/\D/g, '').slice(0, 6) : '',
    }))
    .slice(0, MAX_TEST_NUMBERS);
}

/**
 * What is wrong with one row, in the web card's words, or null when it signs
 * in. A blank row is not a problem — it is dropped on save, as the API drops
 * it. A number already listed (here, or as the review number) is named.
 */
export function testNumberProblem(
  rows: readonly TestNumberRow[],
  index: number,
  reviewPhone: string,
): string | null {
  const row = rows[index];
  if (!row || (!row.phone && !row.code)) {
    return null;
  }
  const national = nationalMobile(row.phone);
  if (!national) {
    return 'Enter a 10-digit mobile number.';
  }
  if (!isReviewCode(row.code)) {
    return 'The code must be 6 digits.';
  }
  const duplicate =
    national === nationalMobile(reviewPhone) ||
    rows.some((other, i) => i < index && nationalMobile(other.phone) === national);
  return duplicate ? 'This number is already listed.' : null;
}

/** The first row that cannot be saved, as "Test number 2: …", or null. */
export function testNumbersProblem(
  rows: readonly TestNumberRow[],
  reviewPhone: string,
): string | null {
  for (let i = 0; i < rows.length; i += 1) {
    const problem = testNumberProblem(rows, i, reviewPhone);
    if (problem) {
      return `Test number ${i + 1}: ${problem}`;
    }
  }
  return rows.length > MAX_TEST_NUMBERS
    ? `Up to ${MAX_TEST_NUMBERS} test numbers can sign in with a fixed code.`
    : null;
}

/** The rows as `reviewAccounts`, canonical, blank rows left out. */
export function reviewAccountsBody(rows: readonly TestNumberRow[]): ReviewAccount[] {
  return rows
    .filter(row => row.phone || row.code)
    .map(row => ({ phone: `+91${nationalMobile(row.phone)}`, code: row.code }));
}

// ------------------------------------------------------------ session rules

/** The web panel's `SESSION_TIMEOUTS`, in its words. */
export const SESSION_TIMEOUTS: readonly string[] = [
  '30 minutes',
  '2 hours',
  '8 hours',
  '24 hours',
];

/** The web panel's default session timeout. */
export const DEFAULT_SESSION_TIMEOUT = '8 hours';

/** What the "Share with reviewers" sheet carries — the web panel's copy text. */
export const reviewerNote = (national: string, code: string): string =>
  `Mobile: ${national}\nOTP: ${code}`;

/**
 * The security section's body for `PUT /settings/security` — the web panel's
 * section: two-step sign-in and where its codes go, the review number and the
 * test numbers, the session timeout and the IP allowlist.
 *
 * The review pair travels together because the server refuses a number
 * without its code in the same request; it and the test numbers are left out
 * entirely for an account that is not shown them (`review: false`), so saving
 * two-step from such an account cannot clear them. The session fields are
 * sent only when the screen has them (an older stored section may not), and
 * the server merges the section field by field either way.
 */
export function securityBody(
  input: {
    twoFactor: boolean;
    twoStepDelivery: TwoStepDelivery;
    twoStepPhone: string;
    reviewPhone: string;
    reviewCode: string;
    testNumbers?: readonly TestNumberRow[];
    sessionTimeout?: string;
    ipAllowlist?: string;
  },
  options: { review: boolean } = { review: true },
): {
  twoFactor: boolean;
  twoStepDelivery: TwoStepDelivery;
  twoStepPhone: string;
  reviewPhone?: string;
  reviewCode?: string;
  reviewAccounts?: ReviewAccount[];
  sessionTimeout?: string;
  ipAllowlist?: string;
} {
  const security = nationalMobile(input.twoStepPhone);
  const review = nationalMobile(input.reviewPhone);
  return {
    twoFactor: input.twoFactor,
    twoStepDelivery: input.twoStepDelivery,
    /*
     * Blank is the server's own "use the default phone" — never the default
     * written out, which would pin today's number into the settings. The
     * screen refuses a half-typed number before it gets here.
     */
    twoStepPhone: security ? `+91${security}` : '',
    ...(options.review
      ? {
          reviewPhone: review ? `+91${review}` : '',
          reviewCode: review ? input.reviewCode : '',
          ...(input.testNumbers
            ? { reviewAccounts: reviewAccountsBody(input.testNumbers) }
            : {}),
        }
      : {}),
    ...(input.sessionTimeout !== undefined
      ? { sessionTimeout: input.sessionTimeout }
      : {}),
    ...(input.ipAllowlist !== undefined
      ? { ipAllowlist: input.ipAllowlist.trim() }
      : {}),
  };
}

/**
 * What two-step sign-in is actually doing, in a sentence — from
 * `GET /settings/status`, which answers without any secret leaving the server.
 */
export function twoStepNote(
  enabled: boolean,
  status: Record<string, boolean | undefined> | null,
): { tone: 'green' | 'amber' | 'red' | 'grey'; text: string } {
  if (!enabled) {
    return {
      tone: 'grey',
      text: 'Off — admins sign in with their password alone.',
    };
  }
  if (!status) {
    return { tone: 'grey', text: 'Checking what sign-in does now…' };
  }
  if (status.twoStepServerOff) {
    return {
      tone: 'red',
      text: 'Held off on the server — TWO_STEP_DISABLED is set in the API’s environment, so sign-in is one step.',
    };
  }
  if (status.twoStep) {
    return {
      tone: 'green',
      text: status.twoStepToPhone
        ? 'Active — every sign-in asks for a 6-digit code texted to the security phone. The other admins get an alert saying who asked.'
        : status.twoStepSms
        ? 'Active — every sign-in asks for a 6-digit code texted to that admin’s own mobile.'
        : 'Active — every sign-in needs the code emailed to that admin.',
    };
  }
  return {
    tone: 'amber',
    text: 'Not active yet — nothing can deliver the code. Set up SMS or confirm email in Integrations; it turns on by itself once one works.',
  };
}
