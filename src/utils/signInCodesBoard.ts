import type {
  CodeAudience,
  SentCode,
  SentCodesQuery,
} from '@services/signInCodes.service';
import type { SignInCodeStatus } from '@services/staff.service';

import {
  CODES_REFRESH_MS,
  istClock,
  metaLine,
  pillFor,
  statusAt,
  type CodePill,
} from './signInCodes';

/**
 * The wording and colours behind the Sign-in codes screen — every code texted
 * to a customer, driver or admin in the last day — with no React Native in
 * them. The same rules as the web panel's Sign-in codes page.
 *
 * A caller says "the OTP isn't coming". The office finds their number, checks
 * the newest code is still live and reads it out. "3 codes in 24 h" in amber
 * means their texts are probably not getting through (DND, a full inbox, an
 * operator delay) — worth a mention on the call.
 *
 * The times, the pill and the grey line are the Admins & access card's
 * (`signInCodes.ts`), so the two read the same.
 */

/** How often the list asks again while the screen is in view. */
export const BOARD_REFRESH_MS = CODES_REFRESH_MS;
/** Typing settles this long before the list is asked again. */
export const SEARCH_DEBOUNCE_MS = 300;
/** Codes sent to one number in a day before the texts look stuck. */
export const MANY_CODES = 3;
/** The server's limit on the search box. */
export const SEARCH_MAX_LENGTH = 60;

export type AudienceFilter = CodeAudience | 'all';

export const AUDIENCE_FILTERS: ReadonlyArray<{
  key: AudienceFilter;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'customer', label: 'Customers' },
  { key: 'driver', label: 'Drivers' },
  { key: 'admin', label: 'Admins' },
];

export type Badge = { label: string; bg: string; fg: string };

/** Who the code was for, in the web panel's colours. */
export const AUDIENCE_BADGE: Record<CodeAudience, Badge> = {
  customer: { label: 'Customer', bg: '#dbeafe', fg: '#1e40af' },
  driver: { label: 'Driver', bg: '#fef3c7', fg: '#92400e' },
  admin: { label: 'Admin', bg: '#e0e7ff', fg: '#3730a3' },
};

/** An admin's second sign-in step (`bg-slate-100 text-slate-600`). */
export const TWO_STEP_BADGE: Badge = {
  label: '2-step',
  bg: '#f1f5f9',
  fg: '#475569',
};

/** The amber of "their texts may not be arriving". */
export const WARNING_AMBER = '#b45309';
/** The faint green behind a live row. */
export const LIVE_ROW_BG = '#f8fffa';

export const NOT_OWNER_TEXT = 'Only full-access admins can see sign-in codes.';
export const UNAVAILABLE_TEXT =
  'This server doesn’t keep sign-in codes yet — they appear here once it is updated.';
export const REVEAL_FALLBACK = 'Could not show this code';

/** What the list is asked for: the settled search and the chip, when set. */
export function codesQuery(
  search: string,
  audience: AudienceFilter,
): SentCodesQuery {
  const query: SentCodesQuery = {};
  const trimmed = search.trim();
  if (trimmed) {
    query.search = trimmed;
  }
  if (audience !== 'all') {
    query.audience = audience;
  }
  return query;
}

/**
 * An older server has no such route and answers Nest's own `404 Cannot GET …`
 * — not a failure to put in a red box, just a server that has not been
 * updated yet.
 */
export function isCodesUnavailable(error: unknown): boolean {
  return error instanceof Error && /^Cannot GET /.test(error.message);
}

/** The message under an empty list — the hint only when it was narrowed. */
export function emptyText(search: string, audience: AudienceFilter): string {
  return search.trim() || audience !== 'all'
    ? 'No code was sent to a matching number in the last 24 hours. Ask them to tap “Send code” in the app, then look again.'
    : 'No sign-in codes were sent in the last 24 hours.';
}

/** Whether any code is still counting down — the 1 s tick runs only then. */
export const hasLive = (
  codes: ReadonlyArray<Pick<SentCode, 'status' | 'expiresAt'>>,
  now: number,
): boolean => codes.some(code => statusAt(code, now) === 'live');

/** `Sri Lakshmi Traders` → `SL`; `#` when there is nothing to take. */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word => word[0]?.toUpperCase() ?? '')
    .join('') || '#';

/** What the right-hand side of a row offers. */
export type RowAction =
  /** The digits this admin fetched, with Hide. */
  | { kind: 'digits'; code: string }
  /** "Show code" — fetches the digits and records who did. */
  | { kind: 'show' }
  /** Nothing to do here; the line says what to tell the caller. */
  | { kind: 'note'; text: string };

export type CodeRowModel = {
  id: string;
  /** As drawn — a live code the clock has run past is `expired`. */
  status: SignInCodeStatus;
  live: boolean;
  /** Company, else name, else "New number". */
  who: string;
  initials: string;
  /** The contact's name after the company — only when there are both. */
  contact: string | null;
  badge: Badge;
  twoStep: boolean;
  /** `+91 98765 00001 · Sent 10:34 am · 1 wrong try` */
  meta: string;
  warning: { text: string; tone: 'amber' | 'muted' } | null;
  /** `Shown by you at 10:31 am · 2 times` */
  shownBy: string | null;
  pill: CodePill;
  action: RowAction;
};

/**
 * One row of the list, everything it says worked out.
 *
 * `shown` holds the digits this admin has fetched, by code id; they are drawn
 * only while the code is still live, so a countdown reaching zero takes them
 * off the screen without waiting for the next refresh.
 */
export function codeRow(
  code: SentCode,
  {
    now,
    myName,
    shown,
  }: {
    now: number;
    myName: string | null | undefined;
    shown: Readonly<Record<string, string>>;
  },
): CodeRowModel {
  const status = statusAt(code, now);
  const live = status === 'live';
  const who = code.company || code.name || 'New number';
  const count = Number(code.sentCount) || 0;
  const reveals = Array.isArray(code.reveals) ? code.reveals : [];
  const last = reveals[0];
  const digits = live ? shown[code.id] : undefined;

  let action: RowAction;
  if (digits) {
    action = { kind: 'digits', code: digits };
  } else if (live && code.kept) {
    action = { kind: 'show' };
  } else if (live) {
    action = { kind: 'note', text: 'Code not kept — ask for a new one' };
  } else if (status === 'used') {
    action = { kind: 'note', text: 'Signed in' };
  } else {
    action = { kind: 'note', text: 'Ask them to request a new code' };
  }

  return {
    id: code.id,
    status,
    live,
    who,
    initials: initials(who),
    contact: code.company && code.name ? code.name : null,
    badge: AUDIENCE_BADGE[code.audience] ?? AUDIENCE_BADGE.customer,
    twoStep: code.purpose === 'admin-2fa',
    meta: metaLine(code, status, now),
    warning:
      count >= MANY_CODES
        ? {
            text: `${count} codes in 24 h — their texts may not be arriving`,
            tone: 'amber',
          }
        : count > 1
          ? { text: `${count} codes in 24 h`, tone: 'muted' }
          : null,
    shownBy: last
      ? `Shown by ${last.by === myName ? 'you' : last.by} at ${istClock(last.at)}${
          reveals.length > 1 ? ` · ${reveals.length} times` : ''
        }`
      : null,
    pill: pillFor(code, status, now),
    action,
  };
}
