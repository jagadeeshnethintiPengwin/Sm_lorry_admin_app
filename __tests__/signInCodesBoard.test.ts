/**
 * The Sign-in codes screen's wording, the same as the web panel's page: who a
 * row is (company, name, "New number"), its badges, the grey line, the amber
 * "texts may not be arriving" warning, "Shown by you", the pill, and what the
 * right-hand side offers — Show code, the digits, or what to tell the caller.
 * Also the query sent, the older-server check, the empty text, and the
 * `/sign-in-codes` notification link.
 */
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  createNavigationContainerRef: () => ({
    isReady: () => true,
    // Signed in: a link is followed only once the dashboard is on the stack.
    getRootState: () => ({ routes: [{ name: 'Tabs' }] }),
    navigate: (...a: unknown[]) => mockNavigate(...a),
  }),
}));

import { openNotificationLink } from '../src/navigation/navigationRef';
import type { SentCode } from '../src/services/signInCodes.service';
import { notificationTarget } from '../src/utils/notificationTarget';
import {
  AUDIENCE_BADGE,
  AUDIENCE_FILTERS,
  codeRow,
  codesQuery,
  emptyText,
  hasLive,
  initials,
  isCodesUnavailable,
} from '../src/utils/signInCodesBoard';

// 5 Oct 2026, 7:20 pm IST.
const NOW = Date.parse('2026-10-05T13:50:00Z');

const sent = (over: Partial<SentCode> = {}): SentCode => ({
  id: 'c1',
  mobile: '+91 98765 00001',
  name: 'Ravi Kumar',
  company: 'Sri Lakshmi Traders',
  audience: 'customer',
  purpose: 'sign-in',
  status: 'live',
  kept: true,
  sentAt: '2026-10-05T13:45:00Z', // 7:15 pm IST
  expiresAt: '2026-10-05T13:51:05Z', // 65 s after NOW
  usedAt: null,
  wrongTries: 0,
  sentCount: 1,
  reveals: [],
  ...over,
});

const row = (
  over: Partial<SentCode> = {},
  opts: { myName?: string | null; shown?: Record<string, string>; now?: number } = {},
) =>
  codeRow(sent(over), {
    now: opts.now ?? NOW,
    myName: opts.myName ?? 'Asha Rao',
    shown: opts.shown ?? {},
  });

describe('who a row is', () => {
  it('leads with the company and adds the contact after it', () => {
    const r = row();
    expect(r.who).toBe('Sri Lakshmi Traders');
    expect(r.contact).toBe('Ravi Kumar');
    expect(r.initials).toBe('SL');
  });

  it('uses the name alone when there is no company, with no contact after it', () => {
    const r = row({ company: null });
    expect(r.who).toBe('Ravi Kumar');
    expect(r.contact).toBeNull();
    expect(r.initials).toBe('RK');
  });

  it('calls a number with no account "New number"', () => {
    const r = row({ company: null, name: null });
    expect(r.who).toBe('New number');
    expect(r.contact).toBeNull();
    expect(r.initials).toBe('NN');
  });

  it('takes at most two initials, and # when there is nothing', () => {
    expect(initials('Sri Venkateswara Lorry Service')).toBe('SV');
    expect(initials('  ')).toBe('#');
  });
});

describe('badges', () => {
  it('colours who the code was for as the web does', () => {
    expect(row().badge).toEqual({ label: 'Customer', bg: '#dbeafe', fg: '#1e40af' });
    expect(row({ audience: 'driver' }).badge).toEqual({
      label: 'Driver',
      bg: '#fef3c7',
      fg: '#92400e',
    });
    expect(row({ audience: 'admin' }).badge).toEqual({
      label: 'Admin',
      bg: '#e0e7ff',
      fg: '#3730a3',
    });
    expect(AUDIENCE_BADGE.admin.label).toBe('Admin');
  });

  it('marks an admin second-step code "2-step"', () => {
    expect(row({ audience: 'admin', purpose: 'admin-2fa' }).twoStep).toBe(true);
    expect(row().twoStep).toBe(false);
  });
});

describe('the grey line and the warnings', () => {
  it('says the number, when it was sent, and the wrong tries', () => {
    expect(row().meta).toBe('+91 98765 00001 · Sent 7:15 pm');
    expect(row({ wrongTries: 1 }).meta).toBe('+91 98765 00001 · Sent 7:15 pm · 1 wrong try');
    expect(row({ wrongTries: 2 }).meta).toBe('+91 98765 00001 · Sent 7:15 pm · 2 wrong tries');
  });

  it('puts the day in front of a code sent on an earlier day', () => {
    expect(row({ sentAt: '2026-10-04T13:45:00Z', status: 'expired' }).meta).toBe(
      '+91 98765 00001 · Sent 4 Oct, 7:15 pm',
    );
  });

  it('leaves the wrong tries off a locked code — the pill says why', () => {
    expect(row({ status: 'locked', wrongTries: 5 }).meta).toBe(
      '+91 98765 00001 · Sent 7:15 pm',
    );
  });

  it('warns in amber from three codes in a day, and counts two in grey', () => {
    expect(row({ sentCount: 3 }).warning).toEqual({
      text: '3 codes in 24 h — their texts may not be arriving',
      tone: 'amber',
    });
    expect(row({ sentCount: 2 }).warning).toEqual({
      text: '2 codes in 24 h',
      tone: 'muted',
    });
    expect(row({ sentCount: 1 }).warning).toBeNull();
  });

  it('says who showed the code — "you" for this admin — and how often', () => {
    expect(row({ reveals: [{ by: 'Asha Rao', at: '2026-10-05T13:46:00Z' }] }).shownBy).toBe(
      'Shown by you at 7:16 pm',
    );
    expect(
      row({
        reveals: [
          { by: 'Suresh', at: '2026-10-05T13:48:00Z' },
          { by: 'Asha Rao', at: '2026-10-05T13:46:00Z' },
        ],
      }).shownBy,
    ).toBe('Shown by Suresh at 7:18 pm · 2 times');
    expect(row().shownBy).toBeNull();
  });
});

describe('the pill and the action', () => {
  it('offers Show code on a live kept code, counting down', () => {
    const r = row();
    expect(r.live).toBe(true);
    expect(r.pill).toEqual({ text: 'Live · 1:05 left', bg: '#dcfce7', fg: '#166534' });
    expect(r.action).toEqual({ kind: 'show' });
  });

  it('draws the digits this admin fetched while the code is live', () => {
    expect(row({}, { shown: { c1: '799093' } }).action).toEqual({
      kind: 'digits',
      code: '799093',
    });
    // Another row's digits are not this row's.
    expect(row({}, { shown: { c2: '799093' } }).action).toEqual({ kind: 'show' });
  });

  it('says a live code that was not kept cannot be shown', () => {
    expect(row({ kept: false }).action).toEqual({
      kind: 'note',
      text: 'Code not kept — ask for a new one',
    });
  });

  it('says Signed in for a used code', () => {
    const r = row({ status: 'used', usedAt: '2026-10-05T13:47:00Z' }, { shown: { c1: '1' } });
    expect(r.pill).toEqual({ text: 'Entered 7:17 pm', bg: '#e2e8f0', fg: '#334155' });
    expect(r.action).toEqual({ kind: 'note', text: 'Signed in' });
  });

  it('asks for a new code once a code is expired or locked', () => {
    const expired = row({ status: 'expired' });
    expect(expired.pill).toEqual({ text: 'Expired', bg: '#e2e8f0', fg: '#475569' });
    expect(expired.action).toEqual({ kind: 'note', text: 'Ask them to request a new code' });

    const locked = row({ status: 'locked', wrongTries: 5 });
    expect(locked.pill).toEqual({
      text: 'Locked — too many wrong tries',
      bg: '#fee2e2',
      fg: '#991b1b',
    });
    expect(locked.action).toEqual({ kind: 'note', text: 'Ask them to request a new code' });
  });

  it('shows a live code the clock has run past as Expired, and drops its digits', () => {
    const r = row({}, { shown: { c1: '799093' }, now: NOW + 65_000 });
    expect(r.status).toBe('expired');
    expect(r.live).toBe(false);
    expect(r.pill.text).toBe('Expired');
    expect(r.action).toEqual({ kind: 'note', text: 'Ask them to request a new code' });
  });

  it('knows whether anything is still counting down', () => {
    expect(hasLive([sent()], NOW)).toBe(true);
    expect(hasLive([sent()], NOW + 65_000)).toBe(false);
    expect(hasLive([sent({ status: 'used' })], NOW)).toBe(false);
  });
});

describe('the list asked for', () => {
  it('sends the trimmed search and the chip only when set', () => {
    expect(codesQuery('', 'all')).toEqual({});
    expect(codesQuery('  98765 ', 'all')).toEqual({ search: '98765' });
    expect(codesQuery('', 'driver')).toEqual({ audience: 'driver' });
    expect(codesQuery('ravi', 'customer')).toEqual({ search: 'ravi', audience: 'customer' });
  });

  it('has the web chips in order', () => {
    expect(AUDIENCE_FILTERS.map(f => f.label)).toEqual(['All', 'Customers', 'Drivers', 'Admins']);
  });

  it('tells an older server apart from a real failure', () => {
    expect(isCodesUnavailable(new Error('Cannot GET /admin/v1/sign-in-codes'))).toBe(true);
    expect(isCodesUnavailable(new Error('Forbidden resource'))).toBe(false);
    expect(isCodesUnavailable('Cannot GET /x')).toBe(false);
  });

  it('hints at "Send code" only when the list was narrowed', () => {
    expect(emptyText('', 'all')).toBe('No sign-in codes were sent in the last 24 hours.');
    const hint =
      'No code was sent to a matching number in the last 24 hours. Ask them to tap “Send code” in the app, then look again.';
    expect(emptyText('98765', 'all')).toBe(hint);
    expect(emptyText('', 'admin')).toBe(hint);
  });
});

describe('the /sign-in-codes notification link', () => {
  it('opens the Sign-in codes screen', () => {
    expect(notificationTarget('/sign-in-codes')).toEqual({
      screen: 'SignInCodes',
      params: undefined,
    });
    expect(notificationTarget('https://admin.example.com/sign-in-codes/')).toEqual({
      screen: 'SignInCodes',
      params: undefined,
    });
  });

  it('is followed from a push tap', () => {
    expect(openNotificationLink('/sign-in-codes')).toBe(true);
    expect(mockNavigate).toHaveBeenCalledWith('SignInCodes');
  });
});
