/**
 * Business Details: the state is the web panel's full name and is never
 * overwritten with a code, only the seven stored fields are sent, and the
 * panel's own checks apply before a save.
 */
import {
  COMPANY_STATES,
  resolveStoredState,
  stateOptions,
} from '../src/utils/companyState';
import {
  companyBody,
  companyFormFrom,
  companyProblem,
  type CompanyForm,
} from '../src/utils/companyProfile';

describe('resolveStoredState', () => {
  it('keeps a full name as the web panel stored it', () => {
    expect(resolveStoredState('Telangana')).toBe('Telangana');
    expect(resolveStoredState('andhra pradesh')).toBe('Andhra Pradesh');
  });

  it('reads the codes an older build of this app saved as the names they meant', () => {
    expect(resolveStoredState('TS')).toBe('Telangana');
    expect(resolveStoredState('ap')).toBe('Andhra Pradesh');
  });

  it('keeps a state the list does not carry, and blank as blank', () => {
    expect(resolveStoredState('Odisha')).toBe('Odisha');
    expect(resolveStoredState('')).toBe('');
    expect(resolveStoredState(null)).toBe('');
  });
});

describe('stateOptions', () => {
  it('offers the web panel’s list by full name', () => {
    expect(stateOptions('Telangana').map(o => o.value)).toEqual([
      ...COMPANY_STATES,
    ]);
    expect(COMPANY_STATES).toContain('Karnataka');
  });

  it('adds an unlisted stored state rather than losing it', () => {
    expect(stateOptions('Odisha').map(o => o.value)).toContain('Odisha');
  });
});

describe('companyFormFrom', () => {
  it('fills the seven fields and falls back to the account’s contact', () => {
    const form = companyFormFrom({
      mobile: '+919704563679',
      email: 'owner@smt.in',
      company: { name: 'SMT', gstin: '36AABCS1234H1Z5', state: 'TS', pan: 'X' },
    });
    expect(form).toEqual({
      name: 'SMT',
      gstin: '36AABCS1234H1Z5',
      email: 'owner@smt.in',
      mobile: '+919704563679',
      address: '',
      city: '',
      state: 'Telangana',
    });
  });

  it('copes with no profile at all', () => {
    expect(companyFormFrom(null).name).toBe('');
  });
});

const form = (over: Partial<CompanyForm> = {}): CompanyForm => ({
  name: 'SMT Simhadri Transport',
  gstin: '',
  email: 'ops@smt.in',
  mobile: '',
  address: '',
  city: '',
  state: 'Telangana',
  ...over,
});

describe('companyProblem', () => {
  it('requires a name and a valid email, as the panel does', () => {
    expect(companyProblem(form({ name: ' ' }))).toMatch(/required/);
    expect(companyProblem(form({ email: 'nope' }))).toMatch(/valid/);
  });

  it('takes a GSTIN of 15 characters or none', () => {
    expect(companyProblem(form({ gstin: '36AABCS' }))).toMatch(/15/);
    expect(companyProblem(form({ gstin: '36AABCS1234H1Z5' }))).toBeNull();
    expect(companyProblem(form())).toBeNull();
  });
});

describe('companyBody', () => {
  it('sends exactly the stored fields, trimmed, the state by name', () => {
    const body = companyBody(
      form({ name: '  SMT  ', gstin: '36aabcs1234h1z5 ' }),
    );
    expect(Object.keys(body).sort()).toEqual(
      ['address', 'city', 'email', 'gstin', 'mobile', 'name', 'state'].sort(),
    );
    expect(body.name).toBe('SMT');
    expect(body.gstin).toBe('36AABCS1234H1Z5');
    expect(body.state).toBe('Telangana');
  });
});
