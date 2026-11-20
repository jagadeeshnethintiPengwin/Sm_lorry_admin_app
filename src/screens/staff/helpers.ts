import type { NewStaff, StaffPatch, StaffRow } from '@services/staff.service';

/**
 * The rules and wording behind Admins & access, with no React Native in them.
 *
 * The server decides everything that matters — the last active admin, the
 * password rules, one mobile per account. These only make the forms helpful
 * before a request goes, and turn what comes back into words.
 *
 * There are no roles. Every admin has full access and any admin can manage
 * the others, so nothing here names, ranks or counts a role — the API still
 * sends `role: 'OWNER'` on every row, and it is deliberately ignored.
 */

/** What every account on the roster is called, whatever `role` the API sends. */
export const ADMIN_LABEL = 'Admin';

// ------------------------------------------------------------------ mobile

/**
 * `+919704563679` → `+91 97045 63679`.
 *
 * Ten bare digits are given the country code too, so a number that has not
 * been through the server yet reads the same as one that has. Anything else is
 * returned untouched rather than mangled.
 */
export function formatMobile(mobile: string | null | undefined): string {
  const value = String(mobile ?? '').trim();
  const canonical = /^\+(\d{2})(\d{5})(\d{5})$/.exec(value);
  if (canonical) {
    return `+${canonical[1]} ${canonical[2]} ${canonical[3]}`;
  }
  const bare = /^(\d{5})(\d{5})$/.exec(value);
  return bare ? `+91 ${bare[1]} ${bare[2]}` : value;
}

/**
 * What the mobile box keeps: up to ten national digits.
 *
 * The box sits behind a fixed `+91`, so the country code is never typed —
 * but it is pasted, from a contact card or a message, as `+91 97045 63679`,
 * `919704563679` or `09704563679`. Those shed the prefix and keep the number.
 * A long string that is not one of them is cut at ten digits rather than
 * trimmed from the front, so a mistyped extra digit at the end does not shift
 * every digit before it.
 */
export function mobileInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length <= 10) {
    return digits;
  }
  for (const prefix of ['0091', '091', '91', '0']) {
    if (digits.length === prefix.length + 10 && digits.startsWith(prefix)) {
      return digits.slice(prefix.length);
    }
  }
  return digits.slice(0, 10);
}

/** The ten digits of a stored `+919704563679`, for prefilling the box. */
export const nationalOf = (mobile: string | null | undefined): string =>
  mobileInput(String(mobile ?? ''));

/** Ten national digits → the canonical `+91…` the server stores. */
export const canonicalMobile = (national: string): string =>
  `+91${national.replace(/\D/g, '')}`;

// ------------------------------------------------------------ request body

/** What the add / edit form holds: the mobile as the ten digits in the box. */
export type AdminForm = {
  name: string;
  email: string;
  mobile: string;
  password?: string;
};

/**
 * `POST /staff` from the form: trimmed, the email lower-cased the way the
 * server stores it, the mobile canonical. No `role` — every admin is created
 * with full access, and the server ignores one if sent.
 */
export function newAdminBody(form: AdminForm): NewStaff {
  return {
    name: form.name.trim(),
    email: form.email.trim().toLowerCase(),
    mobile: canonicalMobile(form.mobile),
    password: form.password ?? '',
  };
}

/**
 * `PATCH /staff/:id` from the form — only what changed, so "Save" after a
 * look at the form sends nothing. A blank email on an account that never had
 * one is left alone rather than sent as `''`. Never a role.
 */
export function adminPatch(
  current: Pick<StaffRow, 'name' | 'email' | 'mobile'>,
  form: AdminForm,
): StaffPatch {
  const patch: StaffPatch = {};
  const name = form.name.trim();
  if (name !== current.name) {
    patch.name = name;
  }
  const email = form.email.trim().toLowerCase();
  if (email && email !== (current.email ?? '')) {
    patch.email = email;
  }
  const mobile = canonicalMobile(form.mobile);
  if (mobile !== current.mobile) {
    patch.mobile = mobile;
  }
  return patch;
}

// ---------------------------------------------------------------- password

/*
 * The passwords everybody tries first, as the server lists them — a word from
 * this list with digits after it (`admin123`, `simhadri2026!`) is refused, and
 * so are the digit runs.
 */
const COMMON_WORD =
  /^(password|admin|qwerty|welcome|letmein|simhadri|smt)\d*[!@#]?$/;
const DIGIT_RUN = /^(12345678|123456789|1234567890|87654321)$/;

/** The part of the email before the `@`, lower-cased. */
const emailName = (email: string | null | undefined): string =>
  String(email ?? '')
    .split('@')[0]
    ?.trim()
    .toLowerCase() ?? '';

/**
 * Each rule the server applies to a password, and whether this one passes it.
 *
 * Drawn as the live checklist under a password box, so the rule is visible
 * *before* the request rather than learned from a refusal. Mirrors
 * `assertStrongPassword` on the API: 8 to 72 characters, a letter and a
 * number, not built from the email name (four letters or more) and not one
 * of the common words.
 */
export type PasswordCheck = {
  id: 'length' | 'mix' | 'guessable';
  label: string;
  ok: boolean;
};

export function passwordChecks(
  password: string,
  email?: string | null,
): PasswordCheck[] {
  const lower = password.toLowerCase();
  const local = emailName(email);
  const guessable =
    (local.length >= 4 && lower.includes(local)) ||
    COMMON_WORD.test(lower) ||
    DIGIT_RUN.test(lower);
  return [
    {
      id: 'length',
      label: '8 to 72 characters',
      ok: password.length >= 8 && password.length <= 72,
    },
    {
      id: 'mix',
      label: 'At least one letter and one number',
      ok: /[A-Za-z]/.test(password) && /\d/.test(password),
    },
    {
      id: 'guessable',
      label: 'Not the email name or a common word',
      ok: password.length > 0 && !guessable,
    },
  ];
}

/**
 * The first rule a password breaks, in the words of the field's error — or
 * `''` when the server should accept it.
 */
export function passwordProblem(
  password: string,
  email?: string | null,
): string {
  if (password.length < 8 || password.length > 72) {
    return 'Use 8 to 72 characters';
  }
  const [, mix, guessable] = passwordChecks(password, email);
  if (!mix.ok) {
    return 'Include at least one letter and one number';
  }
  if (!guessable.ok) {
    return 'Too easy to guess — avoid the email name and common words';
  }
  return '';
}

/*
 * No 0/O/o, 1/l/I/i: an admin reads this out or writes it on a slip for
 * somebody, and a password that is misread is one that does not work. The
 * same alphabet as the web panel's generator.
 */
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

/** A whole number in `[0, max)`. */
export type RandomIndex = (max: number) => number;

/**
 * The platform's secure generator when it has one, `Math.random` otherwise.
 *
 * React Native does not install `crypto.getRandomValues` by itself (Hermes has
 * none), and adding a native module for this one button is more than it is
 * worth: the password is a *starting* one, handed over in person, sitting
 * behind a second sign-in step, and meant to be changed. Where a secure source
 * is present — a polyfill, a future runtime, Jest — it is used.
 */
const defaultRandomIndex: RandomIndex = max => {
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

/**
 * A starting password that passes every rule above.
 *
 * Ten characters by default, from the unambiguous alphabet, with at least one
 * letter and two digits, shuffled so they are not always at the front. It is
 * checked against the same rules the server applies and drawn again in the
 * (vanishingly rare) case one fails — `smt` followed by seven digits is a
 * legal draw and a refused password — so the button can never offer something
 * the next request would reject.
 */
export function generatePassword(
  options: {
    length?: number;
    email?: string | null;
    random?: RandomIndex;
  } = {},
): string {
  const length = Math.min(72, Math.max(8, options.length ?? 10));
  const random = options.random ?? defaultRandomIndex;
  const pick = (set: string) => set[random(set.length)] ?? set[0];

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const chars = [pick(LETTERS), pick(DIGITS), pick(DIGITS)];
    while (chars.length < length) {
      chars.push(pick(LETTERS + DIGITS));
    }
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = random(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const password = chars.join('');
    if (!passwordProblem(password, options.email)) {
      return password;
    }
  }
  /* Only a broken random source gets here; this one passes every rule. */
  return `Kq${'7'.repeat(length - 4)}Zm`.slice(0, length);
}

// ------------------------------------------------------------------ people

/** `Lakshmi Narayan` → `LN`. */
export const initialsOf = (name: string | null | undefined): string =>
  String(name ?? '')
    .trim()
    .split(/\s+/)
    .map(part => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?';

/** What the sheets call someone: `Remove Lakshmi's access?` */
export const firstName = (name: string | null | undefined): string =>
  String(name ?? '')
    .trim()
    .split(/\s+/)[0] || 'this admin';

/**
 * Where an account stands, most serious first.
 *
 * Removed access outranks a missing password: an account nobody can use
 * because an admin took it away is a different fact from one that was never
 * finished, and it is the one somebody acted on.
 */
export type MemberStatus = 'active' | 'removed' | 'no-password';

export function memberStatus(row: Pick<StaffRow, 'active' | 'canSignIn'>): {
  key: MemberStatus;
  label: string;
} {
  if (!row.active) {
    return { key: 'removed', label: 'Access removed' };
  }
  if (!row.canSignIn) {
    return { key: 'no-password', label: 'Needs a password' };
  }
  return { key: 'active', label: 'Active' };
}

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

/**
 * `Last sign-in 5 min ago` / `… yesterday` / `… 12 Sep 2026`, or
 * `Never signed in`.
 *
 * The date is spelled out by hand rather than through `toLocaleDateString`,
 * whose output depends on the handset's locale data — the same sign-in read
 * `12/09/2026` on one phone and `9/12/2026` on another.
 */
export function lastSignIn(
  at: string | null | undefined,
  now: number = Date.now(),
): string {
  if (!at) {
    return 'Never signed in';
  }
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) {
    return 'Never signed in';
  }
  const minutes = Math.floor((now - when.getTime()) / 60_000);
  if (minutes < 1) {
    return 'Last sign-in just now';
  }
  if (minutes < 60) {
    return `Last sign-in ${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `Last sign-in ${hours} h ago`;
  }
  if (hours < 48) {
    return 'Last sign-in yesterday';
  }
  return `Last sign-in ${String(when.getDate()).padStart(2, '0')} ${
    MONTHS[when.getMonth()]
  } ${when.getFullYear()}`;
}

/**
 * The roster in reading order: you, then everyone who can sign in, by name,
 * then the accounts whose access was removed.
 *
 * The server sends them oldest first, which mixed removed accounts in with
 * the live ones. A new array; the one passed in is not reordered.
 */
export function sortRoster<T extends Pick<StaffRow, 'id' | 'name' | 'active'>>(
  rows: readonly T[],
  myId?: string | null,
): T[] {
  return [...rows].sort((a, b) => {
    if (myId && (a.id === myId) !== (b.id === myId)) {
      return a.id === myId ? -1 : 1;
    }
    if (a.active !== b.active) {
      return a.active ? -1 : 1;
    }
    // `String(…)`: one row without a name threw here and blanked the roster.
    return String(a.name ?? '').localeCompare(String(b.name ?? ''));
  });
}

/**
 * The roster in numbers, and the one line the header says them in:
 * `3 admins · 2 with access · 1 removed`.
 *
 * `needPassword` counts only accounts that still have access — a removed
 * account without a password is not something anyone needs to fix.
 */
export function rosterSummary(
  rows: ReadonlyArray<Pick<StaffRow, 'active' | 'canSignIn'>>,
): {
  total: number;
  active: number;
  removed: number;
  needPassword: number;
  line: string;
} {
  const total = rows.length;
  const active = rows.filter(row => row.active).length;
  const removed = total - active;
  const needPassword = rows.filter(row => row.active && !row.canSignIn).length;
  return {
    total,
    active,
    removed,
    needPassword,
    line: `${total} ${
      total === 1 ? 'admin' : 'admins'
    } · ${active} with access · ${removed} removed`,
  };
}
