/**
 * Business Details — the company record `PUT /settings/company` keeps.
 *
 * The server stores exactly seven fields for it: name, GSTIN, email, mobile,
 * address, city and state. Anything else a form collects is dropped on the
 * floor, which is why this screen no longer asks for a business type, a year,
 * a PAN, a CIN or a PIN code.
 */
import { resolveStoredState } from './companyState';

export type CompanyForm = {
  name: string;
  gstin: string;
  email: string;
  mobile: string;
  address: string;
  city: string;
  state: string;
};

/**
 * The form, filled from `GET /owner/profile`'s `company`.
 *
 * The contact fields fall back to the signed-in account's own when the company
 * has none yet — the previous behaviour, kept so a first save is not blank.
 */
export function companyFormFrom(
  profile:
    | {
        mobile?: string | null;
        email?: string | null;
        company?: Record<string, unknown> | null;
      }
    | null
    | undefined,
): CompanyForm {
  const c = (profile?.company ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    name: str(c.name),
    gstin: str(c.gstin),
    email: str(c.email) || str(profile?.email),
    mobile: str(c.mobile) || str(profile?.mobile),
    address: str(c.address),
    city: str(c.city),
    state: resolveStoredState(c.state),
  };
}

/**
 * Why the form cannot be saved, or null.
 *
 * The web panel's rules, so a company the panel would refuse cannot be saved
 * from the phone instead: a name and an operations email are required, the
 * email must look like one, and a GSTIN is 15 characters or nothing.
 */
export function companyProblem(form: CompanyForm): string | null {
  if (!form.name.trim() || !form.email.trim()) {
    return 'Company name and email are required.';
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
    return 'Enter a valid company email address.';
  }
  const gstin = form.gstin.replace(/\s/g, '');
  if (gstin && gstin.length !== 15) {
    return 'GSTIN must be 15 characters, or left blank.';
  }
  return null;
}

/** The body for `PUT /settings/company` — the seven stored fields, trimmed. */
export function companyBody(form: CompanyForm): CompanyForm {
  return {
    name: form.name.trim(),
    gstin: form.gstin.replace(/\s/g, '').toUpperCase(),
    email: form.email.trim(),
    mobile: form.mobile.trim(),
    address: form.address.trim(),
    city: form.city.trim(),
    state: form.state.trim(),
  };
}
