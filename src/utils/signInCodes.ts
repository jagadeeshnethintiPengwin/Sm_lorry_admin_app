import type { SignInCode, SignInCodeStatus } from '@services/staff.service';

/**
 * The wording and colours behind the SIGN-IN CODES card on Admins & access,
 * with no React Native in them — the same rules as the web panel's card.
 *
 * Times are India time whatever the handset's zone, worked out by hand rather
 * than through `Intl`, so "Sent 7:15 pm" reads the same on every phone and in
 * the tests.
 */

/** How often the card asks again while the screen is in view. */
export const CODES_REFRESH_MS = 5000;

const IST_OFFSET_MS = 330 * 60_000;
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

const instant = (iso: string | null | undefined): number =>
  typeof iso === 'string' && iso ? Date.parse(iso) : NaN;

/** The instant shifted to India time, so its UTC fields read as IST. */
const inIndia = (at: number): Date => new Date(at + IST_OFFSET_MS);

/** `2026-10-05T13:45:00Z` → `7:15 pm`; blank if unreadable. */
export function istClock(iso: string | null | undefined): string {
  const at = instant(iso);
  if (!Number.isFinite(at)) {
    return '';
  }
  const d = inIndia(at);
  const hour = d.getUTCHours();
  const minute = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'}`;
}

/** The India calendar day of an instant, `2026-10-05`. */
const istDayKey = (at: number): string =>
  inIndia(at).toISOString().slice(0, 10);

/** `4 Oct`, the India day. */
const istDayLabel = (at: number): string => {
  const d = inIndia(at);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/** "Sent 7:15 pm", or "Sent 4 Oct, 7:15 pm" for one sent on an earlier day. */
export function sentLabel(iso: string, now: number): string {
  const at = instant(iso);
  if (!Number.isFinite(at)) {
    return '';
  }
  const sameDay = istDayKey(at) === istDayKey(now);
  return `Sent ${sameDay ? '' : `${istDayLabel(at)}, `}${istClock(iso)}`;
}

/** Milliseconds until the code stops working; zero or less once it has. */
export function msLeft(code: Pick<SignInCode, 'expiresAt'>, now: number): number {
  const at = instant(code.expiresAt);
  return Number.isFinite(at) ? at - now : 0;
}

/**
 * The status to draw. A live code the clock has run past shows as expired
 * until the next refresh says so.
 */
export function statusAt(
  code: Pick<SignInCode, 'status' | 'expiresAt'>,
  now: number,
): SignInCodeStatus {
  return code.status === 'live' && msLeft(code, now) <= 0
    ? 'expired'
    : code.status;
}

/** Whether any code is still counting down — the 1 s tick runs only then. */
export const anyLive = (codes: readonly SignInCode[], now: number): boolean =>
  codes.some(code => statusAt(code, now) === 'live');

/** `65_000` → `1:05`; never below `0:00`. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** What a screen reader says for the code: one digit at a time. */
export const codeA11yLabel = (code: string): string =>
  `Code ${code.split('').join(' ')}`;

/**
 * Per-digit `letterSpacing` that opens a gap after the third digit without a
 * space character in the text.
 *
 * The live code is `selectable` — the app has no clipboard module, so holding
 * it is how it is copied — and what is copied is the text itself. A literal
 * space would paste as `716 934`, which the web's six-character code box cuts
 * to `716 93`, and a long-press on Android would pick only the half under the
 * finger. So the text stays `716934` and the gap is drawn as spacing:
 *
 *  - iOS adds a character's spacing after it, so the third digit carries it.
 *  - Android splits it half before and half after each character, so the
 *    digits either side of the gap carry it and the ones beyond alternate
 *    against them, cancelling out every other join.
 */
export function digitSpacing(
  length: number,
  gap: number,
  platform: string,
): number[] {
  const split = 3;
  return Array.from({ length }, (_, index) => {
    if (length <= split) {
      return 0;
    }
    if (platform !== 'android') {
      return index === split - 1 ? gap : 0;
    }
    const away = index < split ? split - 1 - index : index - split;
    return away % 2 === 0 ? gap : -gap;
  });
}

export type CodePill = { text: string; bg: string; fg: string };

/** The status pill under the name, in the web panel's colours. */
export function pillFor(
  code: Pick<SignInCode, 'expiresAt' | 'usedAt'>,
  status: SignInCodeStatus,
  now: number,
): CodePill {
  switch (status) {
    case 'live':
      return {
        text: `Live · ${countdown(msLeft(code, now))} left`,
        bg: '#dcfce7',
        fg: '#166534',
      };
    case 'used':
      return {
        text: `Entered ${istClock(code.usedAt)}`.trim(),
        bg: '#e2e8f0',
        fg: '#334155',
      };
    case 'locked':
      return {
        text: 'Locked — too many wrong tries',
        bg: '#fee2e2',
        fg: '#991b1b',
      };
    default:
      return { text: 'Expired', bg: '#e2e8f0', fg: '#475569' };
  }
}

/**
 * The grey line under the name:
 * "+91 98765 00001 · Sent 7:15 pm · 2 wrong tries". Wrong tries are left off a
 * locked code, whose pill already says why.
 */
export function metaLine(
  code: Pick<SignInCode, 'mobile' | 'sentAt' | 'wrongTries'>,
  status: SignInCodeStatus,
  now: number,
): string {
  const tries = Number(code.wrongTries) || 0;
  return [
    code.mobile,
    sentLabel(code.sentAt, now),
    tries > 0 && status !== 'locked'
      ? `${tries} wrong ${tries === 1 ? 'try' : 'tries'}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * What stands where the digits would, when there are none to show: a code
 * that was entered signed someone in; a dead one needs a new code; a live one
 * without digits was sent before codes were kept.
 */
export function noCodeLabel(status: SignInCodeStatus): string {
  return status === 'live'
    ? 'Code not kept'
    : status === 'used'
    ? 'Signed in'
    : 'Ask for a new code';
}

/** The small tag beside the name: which sign-in the code was for. */
export const viaLabel = (via: SignInCode['via']): string | null =>
  via === 'app' ? 'Admin app' : via === 'web' ? 'Web panel' : null;
