/**
 * Admins & access: the mobile number as it is typed, stored and shown, the
 * request bodies (never a role — every admin has full access), the password
 * rules the server applies (mirrored so the form can say so first), the
 * generator that must always satisfy them, and how the roster is worded,
 * counted and ordered.
 */
import {
  ADMIN_LABEL,
  adminPatch,
  canonicalMobile,
  firstName,
  formatMobile,
  generatePassword,
  initialsOf,
  lastSignIn,
  memberStatus,
  mobileInput,
  nationalOf,
  newAdminBody,
  passwordChecks,
  passwordProblem,
  rosterSummary,
  sortRoster,
} from '../src/screens/staff/helpers';
import type { StaffRow } from '../src/services/staff.service';

const row = (over: Partial<StaffRow> = {}): StaffRow => ({
  id: 'u1',
  name: 'Suresh Reddy',
  email: 'suresh@simhadritransport.in',
  mobile: '+919704563679',
  role: 'OWNER',
  active: true,
  canSignIn: true,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('no roles', () => {
  it('calls every account an Admin', () => {
    expect(ADMIN_LABEL).toBe('Admin');
  });

  it('builds the add-admin body without a role', () => {
    const body = newAdminBody({
      name: '  Lakshmi Narayan ',
      email: ' Lakshmi@SimhadriTransport.in ',
      mobile: '9704563679',
      password: 'Lorry2026',
    });
    expect(body).toEqual({
      name: 'Lakshmi Narayan',
      email: 'lakshmi@simhadritransport.in',
      mobile: '+919704563679',
      password: 'Lorry2026',
    });
    expect(body).not.toHaveProperty('role');
  });

  it('sends only what changed on edit, and never a role', () => {
    const current = row();
    expect(
      adminPatch(current, {
        name: 'Suresh Reddy',
        email: 'SURESH@simhadritransport.in',
        mobile: '9704563679',
      }),
    ).toEqual({});

    const patch = adminPatch(current, {
      name: 'Suresh K Reddy',
      email: 'suresh.k@simhadritransport.in',
      mobile: '87444 44322',
    });
    expect(patch).toEqual({
      name: 'Suresh K Reddy',
      email: 'suresh.k@simhadritransport.in',
      mobile: '+918744444322',
    });
    expect(patch).not.toHaveProperty('role');
  });

  it('leaves a missing email alone rather than sending a blank one', () => {
    expect(
      adminPatch(row({ email: null }), {
        name: 'Suresh Reddy',
        email: '  ',
        mobile: '9704563679',
      }),
    ).toEqual({});
  });
});

describe('mobile numbers', () => {
  it('spaces a canonical number for display', () => {
    expect(formatMobile('+919704563679')).toBe('+91 97045 63679');
  });

  it('gives ten bare digits the country code', () => {
    expect(formatMobile('9704563679')).toBe('+91 97045 63679');
  });

  it('leaves anything else as it is', () => {
    expect(formatMobile('+1 555 0100')).toBe('+1 555 0100');
    expect(formatMobile(null)).toBe('');
  });

  it('keeps only national digits as they are typed', () => {
    expect(mobileInput('97045 63679')).toBe('9704563679');
    expect(mobileInput('97045-6')).toBe('970456');
    expect(mobileInput('')).toBe('');
  });

  it('sheds a pasted country code or trunk zero', () => {
    expect(mobileInput('+91 97045 63679')).toBe('9704563679');
    expect(mobileInput('919704563679')).toBe('9704563679');
    expect(mobileInput('09704563679')).toBe('9704563679');
    expect(mobileInput('0091 97045 63679')).toBe('9704563679');
  });

  it('cuts an overlong number at ten rather than shifting it', () => {
    expect(mobileInput('97045636791')).toBe('9704563679');
  });

  it('round-trips between the stored and the typed form', () => {
    expect(nationalOf('+919704563679')).toBe('9704563679');
    expect(nationalOf(undefined)).toBe('');
    expect(canonicalMobile('9704563679')).toBe('+919704563679');
  });
});

describe('password rules', () => {
  const EMAIL = 'lakshmi@simhadritransport.in';

  it('accepts 8 to 72 characters with a letter and a number', () => {
    expect(passwordProblem('Lorry2026', EMAIL)).toBe('');
    expect(passwordProblem(`a1${'x'.repeat(70)}`, EMAIL)).toBe('');
  });

  it('refuses the wrong length', () => {
    expect(passwordProblem('ab12', EMAIL)).toBe('Use 8 to 72 characters');
    expect(passwordProblem(`a1${'x'.repeat(71)}`, EMAIL)).toBe(
      'Use 8 to 72 characters',
    );
  });

  it('needs a letter and a number', () => {
    expect(passwordProblem('onlyletters', EMAIL)).toBe(
      'Include at least one letter and one number',
    );
    expect(passwordProblem('12345678', EMAIL)).toBe(
      'Include at least one letter and one number',
    );
  });

  it('refuses a password built from the email name', () => {
    expect(passwordProblem('Lakshmi2026', EMAIL)).toMatch(/too easy to guess/i);
  });

  it('ignores an email name shorter than four letters, as the server does', () => {
    expect(passwordProblem('raj12345', 'raj@simhadritransport.in')).toBe('');
  });

  it('refuses the common words the server lists', () => {
    for (const weak of ['admin123', 'Password1', 'simhadri2026!', 'smt12345']) {
      expect(passwordProblem(weak, EMAIL)).toMatch(/too easy to guess/i);
    }
  });

  it('reports each rule for the live checklist', () => {
    expect(passwordChecks('', EMAIL).map(c => c.ok)).toEqual([
      false,
      false,
      false,
    ]);
    expect(passwordChecks('abcdefgh', EMAIL).map(c => c.ok)).toEqual([
      true,
      false,
      true,
    ]);
    expect(passwordChecks('Lorry2026', EMAIL).every(c => c.ok)).toBe(true);
  });
});

describe('generatePassword', () => {
  const AMBIGUOUS = /[01oOiIl]/;

  it('always makes a password the server accepts', () => {
    for (let i = 0; i < 500; i += 1) {
      const password = generatePassword({ email: 'owner@smt.in' });
      expect(password).toHaveLength(10);
      expect(passwordProblem(password, 'owner@smt.in')).toBe('');
      expect(password).not.toMatch(AMBIGUOUS);
      expect(password).toMatch(/^[A-Za-z0-9]+$/);
    }
  });

  it('honours a length, within the server limits', () => {
    expect(generatePassword({ length: 16 })).toHaveLength(16);
    expect(generatePassword({ length: 4 })).toHaveLength(8);
    expect(generatePassword({ length: 200 })).toHaveLength(72);
  });

  it('still passes with a degenerate random source', () => {
    for (const random of [() => 0, (max: number) => max - 1]) {
      const password = generatePassword({ random });
      expect(passwordProblem(password)).toBe('');
      expect(password).toHaveLength(10);
    }
  });
});

describe('people', () => {
  it('takes initials and a first name', () => {
    expect(initialsOf('Lakshmi Narayan')).toBe('LN');
    expect(initialsOf('  suresh  ')).toBe('S');
    expect(initialsOf('')).toBe('?');
    expect(firstName('Lakshmi Narayan')).toBe('Lakshmi');
    expect(firstName('')).toBe('this admin');
  });

  it('puts removed access ahead of a missing password', () => {
    expect(memberStatus({ active: true, canSignIn: true })).toEqual({
      key: 'active',
      label: 'Active',
    });
    expect(memberStatus({ active: true, canSignIn: false }).label).toBe(
      'Needs a password',
    );
    expect(memberStatus({ active: false, canSignIn: false }).label).toBe(
      'Access removed',
    );
  });
});

describe('lastSignIn', () => {
  const NOW = new Date(2026, 8, 28, 12, 0).getTime();
  const ago = (minutes: number) =>
    new Date(NOW - minutes * 60_000).toISOString();

  it('says never for an account that has not signed in', () => {
    expect(lastSignIn(null, NOW)).toBe('Never signed in');
    expect(lastSignIn('not a date', NOW)).toBe('Never signed in');
  });

  it('counts minutes, hours, then yesterday', () => {
    expect(lastSignIn(ago(0), NOW)).toBe('Last sign-in just now');
    expect(lastSignIn(ago(5), NOW)).toBe('Last sign-in 5 min ago');
    expect(lastSignIn(ago(3 * 60), NOW)).toBe('Last sign-in 3 h ago');
    expect(lastSignIn(ago(30 * 60), NOW)).toBe('Last sign-in yesterday');
  });

  it('spells out an older date the same on every handset', () => {
    const when = new Date(2026, 8, 3, 12, 0).toISOString();
    expect(lastSignIn(when, NOW)).toBe('Last sign-in 03 Sep 2026');
  });
});

describe('rosterSummary', () => {
  it('counts admins, who has access and who was removed', () => {
    const summary = rosterSummary([
      row({ id: 'a' }),
      row({ id: 'b', canSignIn: false }),
      row({ id: 'c', active: false, canSignIn: false }),
    ]);
    expect(summary).toEqual({
      total: 3,
      active: 2,
      removed: 1,
      needPassword: 1,
      line: '3 admins · 2 with access · 1 removed',
    });
  });

  it('says one admin in the singular, and handles an empty roster', () => {
    expect(rosterSummary([row()]).line).toBe(
      '1 admin · 1 with access · 0 removed',
    );
    expect(rosterSummary([]).line).toBe('0 admins · 0 with access · 0 removed');
  });
});

describe('sortRoster', () => {
  it('puts you first, then everyone with access by name, removed last', () => {
    const rows = [
      row({ id: 'z', name: 'Zara' }),
      row({ id: 'x', name: 'Anil', active: false }),
      row({ id: 'b', name: 'Bhanu' }),
      row({ id: 'a', name: 'Arun' }),
      row({ id: 'me', name: 'Kiran' }),
    ];
    expect(sortRoster(rows, 'me').map(r => r.id)).toEqual([
      'me',
      'a',
      'b',
      'z',
      'x',
    ]);
  });

  it('ignores whatever role the API sends', () => {
    const rows = [
      row({ id: 'b', name: 'Bhanu', role: 'OWNER' }),
      row({ id: 'a', name: 'Arun', role: 'DISPATCHER' }),
    ];
    expect(sortRoster(rows).map(r => r.id)).toEqual(['a', 'b']);
  });

  it('does not reorder the array it is given', () => {
    const rows = [row({ id: 'b', name: 'B' }), row({ id: 'a', name: 'A' })];
    sortRoster(rows);
    expect(rows.map(r => r.id)).toEqual(['b', 'a']);
  });

  it('sorts a row without a name first instead of throwing', () => {
    const rows = [
      row({ id: 'b', name: 'Bhanu' }),
      row({ id: 'n', name: null as unknown as string }),
    ];
    expect(sortRoster(rows).map(r => r.id)).toEqual(['n', 'b']);
  });
});
