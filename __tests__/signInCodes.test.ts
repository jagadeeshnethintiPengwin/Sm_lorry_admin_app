/**
 * The SIGN-IN CODES card's wording, the same as the web panel's: what a live
 * code past its expiry shows as, the pill text and colours, "Sent 7:15 pm"
 * (with the day when it is not today, in India time), the countdown, and
 * how the digits are grouped in threes without a space character.
 */
import {
  anyLive,
  codeA11yLabel,
  countdown,
  digitSpacing,
  istClock,
  metaLine,
  msLeft,
  pillFor,
  sentLabel,
  statusAt,
} from '../src/utils/signInCodes';
import type { SignInCode } from '../src/services/staff.service';

// 5 Oct 2026, 7:20 pm IST.
const NOW = Date.parse('2026-10-05T13:50:00Z');

const code = (over: Partial<SignInCode> = {}): SignInCode => ({
  userId: 'u1',
  name: 'Suresh Reddy',
  mobile: '+91 98765 00001',
  code: '716934',
  status: 'live',
  sentAt: '2026-10-05T13:45:00Z', // 7:15 pm IST
  expiresAt: '2026-10-05T13:51:05Z', // 65 s after NOW
  usedAt: null,
  wrongTries: 0,
  ...over,
});

describe('statusAt', () => {
  it('keeps a live code live while its clock runs', () => {
    expect(statusAt(code(), NOW)).toBe('live');
  });

  it('shows a live code whose countdown hit zero as expired', () => {
    expect(statusAt(code(), NOW + 65_000)).toBe('expired');
    expect(statusAt(code(), NOW + 90_000)).toBe('expired');
  });

  it('leaves the other statuses as the server said', () => {
    expect(statusAt(code({ status: 'used' }), NOW)).toBe('used');
    expect(statusAt(code({ status: 'locked' }), NOW + 90_000)).toBe('locked');
    expect(statusAt(code({ status: 'expired' }), NOW)).toBe('expired');
  });

  it('treats an unreadable expiry as run out', () => {
    expect(msLeft(code({ expiresAt: 'nope' }), NOW)).toBe(0);
    expect(statusAt(code({ expiresAt: '' }), NOW)).toBe('expired');
  });

  it('knows whether anything is still counting down', () => {
    expect(anyLive([code({ status: 'used' }), code()], NOW)).toBe(true);
    expect(anyLive([code()], NOW + 70_000)).toBe(false);
    expect(anyLive([], NOW)).toBe(false);
  });
});

describe('countdown', () => {
  it('formats m:ss, rounding up and never below zero', () => {
    expect(countdown(65_000)).toBe('1:05');
    expect(countdown(299_001)).toBe('5:00');
    expect(countdown(9_400)).toBe('0:10');
    expect(countdown(0)).toBe('0:00');
    expect(countdown(-5_000)).toBe('0:00');
  });
});

describe('times in India', () => {
  it('reads the clock in IST, en-IN style', () => {
    expect(istClock('2026-10-05T13:45:00Z')).toBe('7:15 pm');
    expect(istClock('2026-10-04T18:35:00Z')).toBe('12:05 am');
    expect(istClock('2026-10-05T06:30:00Z')).toBe('12:00 pm');
    expect(istClock('2026-10-05T03:31:00Z')).toBe('9:01 am');
    expect(istClock(null)).toBe('');
    expect(istClock('garbage')).toBe('');
  });

  it('says "Sent 7:15 pm" for today and adds the day otherwise', () => {
    expect(sentLabel('2026-10-05T13:45:00Z', NOW)).toBe('Sent 7:15 pm');
    expect(sentLabel('2026-10-04T13:45:00Z', NOW)).toBe('Sent 4 Oct, 7:15 pm');
    expect(sentLabel('nope', NOW)).toBe('');
  });

  it('uses the India day, not the UTC one', () => {
    // 4 Oct 19:00 UTC is already 5 Oct 12:30 am in India — today.
    expect(sentLabel('2026-10-04T19:00:00Z', NOW)).toBe('Sent 12:30 am');
    // Both on 5 Oct in UTC, but India has moved on to 6 Oct by 19:00 UTC.
    expect(
      sentLabel('2026-10-05T18:00:00Z', Date.parse('2026-10-05T19:00:00Z')),
    ).toBe('Sent 5 Oct, 11:30 pm');
  });
});

describe('pillFor', () => {
  it('counts a live code down in green', () => {
    expect(pillFor(code(), 'live', NOW)).toEqual({
      text: 'Live · 1:05 left',
      bg: '#dcfce7',
      fg: '#166534',
    });
  });

  it('says when a used code was used', () => {
    expect(
      pillFor(code({ usedAt: '2026-10-05T13:47:00Z' }), 'used', NOW),
    ).toEqual({ text: 'Entered 7:17 pm', bg: '#e2e8f0', fg: '#334155' });
    expect(pillFor(code({ usedAt: null }), 'used', NOW).text).toBe('Entered');
  });

  it('marks a locked code red and an expired one grey', () => {
    expect(pillFor(code(), 'locked', NOW)).toEqual({
      text: 'Locked — too many wrong tries',
      bg: '#fee2e2',
      fg: '#991b1b',
    });
    expect(pillFor(code(), 'expired', NOW)).toEqual({
      text: 'Expired',
      bg: '#e2e8f0',
      fg: '#475569',
    });
  });
});

describe('metaLine', () => {
  it('joins the mobile and when it was sent', () => {
    expect(metaLine(code(), 'live', NOW)).toBe(
      '+91 98765 00001 · Sent 7:15 pm',
    );
  });

  it('adds wrong tries, singular and plural, but not on a locked code', () => {
    expect(metaLine(code({ wrongTries: 1 }), 'live', NOW)).toBe(
      '+91 98765 00001 · Sent 7:15 pm · 1 wrong try',
    );
    expect(metaLine(code({ wrongTries: 3 }), 'expired', NOW)).toBe(
      '+91 98765 00001 · Sent 7:15 pm · 3 wrong tries',
    );
    expect(metaLine(code({ wrongTries: 5 }), 'locked', NOW)).toBe(
      '+91 98765 00001 · Sent 7:15 pm',
    );
  });
});

describe('the digits', () => {
  it('is read digit by digit', () => {
    expect(codeA11yLabel('716934')).toBe('Code 7 1 6 9 3 4');
  });

  it('opens the gap after the third digit on iOS', () => {
    expect(digitSpacing(6, 8, 'ios')).toEqual([0, 0, 8, 0, 0, 0]);
  });

  it('opens the same gap on Android, where spacing straddles a digit', () => {
    const spacing = digitSpacing(6, 8, 'android');
    // Android puts half of a digit's spacing before it and half after, so the
    // extra room between neighbours is the mean of their two values.
    const joins = spacing
      .slice(1)
      .map((value, index) => (spacing[index] + value) / 2);
    expect(joins).toEqual([0, 0, 8, 0, 0]);
  });

  it('adds no gap to a code too short to split', () => {
    expect(digitSpacing(3, 8, 'ios')).toEqual([0, 0, 0]);
    expect(digitSpacing(2, 8, 'android')).toEqual([0, 0]);
  });
});
