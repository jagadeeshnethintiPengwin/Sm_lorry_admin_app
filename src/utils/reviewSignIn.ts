/**
 * Settings → Security → the app-review number, and where two-step codes go.
 *
 * One customer or driver mobile signs in to the apps with a fixed code instead
 * of a texted one — what Play Store and App Store reviewers need, since they
 * cannot receive an Indian SMS. The API refuses a code anybody would try first,
 * so the rules are mirrored here and the generator never offers one it would
 * refuse.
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
 * A run, a repeat, or a straight sequence — the API's `guessableCode`, which
 * also refuses the "log" SMS mode's fixed 123456.
 */
export function guessableCode(code: string): boolean {
  return (
    /^(\d)\1{5}$/.test(code) ||
    '0123456789'.includes(code) ||
    '9876543210'.includes(code)
  );
}

/** Six digits the API will accept. */
export function isReviewCode(code: string): boolean {
  return /^\d{6}$/.test(code) && !guessableCode(code);
}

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

/** A fresh six-digit code, drawn again until it is not guessable. */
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
 * Nothing typed is simply off — not a problem. A number with no valid code, or
 * a code the server would refuse, is named so the owner can fix it before Save
 * is refused.
 */
export function reviewState(phoneDigits: string, code: string): ReviewState {
  if (!phoneDigits && !code) {
    return { on: false, problem: null };
  }
  if (!nationalMobile(phoneDigits)) {
    return { on: false, problem: 'Enter a 10-digit mobile number.' };
  }
  if (!/^\d{6}$/.test(code)) {
    return { on: false, problem: 'The code must be 6 digits.' };
  }
  if (guessableCode(code)) {
    return {
      on: false,
      problem:
        'That code is too easy to guess — press Generate for a random one.',
    };
  }
  return { on: true, problem: null };
}

/** What the "Share with reviewers" sheet carries — the web panel's copy text. */
export const reviewerNote = (national: string, code: string): string =>
  `Mobile: ${national}\nOTP: ${code}`;

/**
 * The security section's body for `PUT /settings/security`.
 *
 * Only the fields this screen owns. The server merges a section field by
 * field, so session timeout and the IP allowlist — which the phone does not
 * edit — keep whatever the panel stored. The review pair travels together
 * because the server refuses a number without its code in the same request,
 * and is left out entirely for an account that is not shown it (`review:
 * false`), so saving two-step from such an account cannot clear it.
 */
export function securityBody(
  input: {
    twoFactor: boolean;
    twoStepDelivery: TwoStepDelivery;
    twoStepPhone: string;
    reviewPhone: string;
    reviewCode: string;
  },
  options: { review: boolean } = { review: true },
): {
  twoFactor: boolean;
  twoStepDelivery: TwoStepDelivery;
  twoStepPhone: string;
  reviewPhone?: string;
  reviewCode?: string;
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
        }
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
