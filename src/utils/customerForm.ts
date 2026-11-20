import { CUSTOMER_STATES } from './fleetLists';
import { packMobile } from './validation';

/**
 * Add Customer and Edit Customer, held to the web panel's rules
 * (`customers/new/NewCustomerForm.tsx`, `customers/CustomerProfile.tsx`).
 *
 * The phone's form had drifted from the panel's in both directions: it took
 * an account with no email (the web refuses one — the email becomes their
 * sign-in), it collected a PAN, a designation, a PIN code and a "Send Welcome
 * SMS" switch that were never sent anywhere, and its edit re-sent every field
 * on each save — which tripped the stricter update rules on an older account
 * and blocked every edit of it. These are the panel's rules, written once so
 * the screen and its tests read the same ones.
 */

/** `BusinessType` on the API — a sole trader books differently from a firm. */
export type BusinessType = 'INDIVIDUAL' | 'COMPANY';

/** The edit form's fields, as strings — also what a save is diffed against. */
export type CustomerDraft = {
  company: string;
  contactName: string;
  /** The ten national digits the +91 field holds. */
  mobile: string;
  email: string;
  addressLine: string;
  city: string;
  state: string;
  gstin: string;
  businessType: BusinessType;
};

/**
 * Fields an account may lack — never sent blank.
 *
 * An account the office added is stored with `''` for email, city, state and
 * address, and the API cannot blank one of these anyway (`@IsOptional()` lets
 * an absent field through, not an empty string). So a cleared optional box is
 * left out of the save rather than sent to fail.
 */
const OPTIONAL_FIELDS = new Set<keyof CustomerDraft>([
  'email',
  'addressLine',
  'city',
  'state',
  'gstin',
]);

/** The sentence both forms show for the three fields an account cannot lack. */
export const CUSTOMER_REQUIRED_MESSAGE =
  'Company, contact person and a valid mobile number are required.';

/** The web form's refusal for a missing email — it is how they sign in. */
export const CUSTOMER_EMAIL_MESSAGE =
  'An email is required — it becomes their sign-in.';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A stored customer record → the edit form's starting values. */
export function customerDraftOf(record: Record<string, unknown> | null | undefined): CustomerDraft {
  const row = (record ?? {}) as Record<string, any>;
  const text = (value: unknown) => (value == null ? '' : String(value));
  return {
    company: text(row.company),
    contactName: text(row.contactName ?? row.user?.name),
    // `+91 98765 43210` → the ten digits the +91 field holds.
    mobile: packMobile(text(row.mobile ?? row.user?.mobile)),
    email: text(row.email ?? row.user?.email),
    addressLine: text(row.addressLine),
    city: text(row.city),
    state: text(row.state).trim(),
    gstin: text(row.gstin),
    businessType: row.businessType === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'COMPANY',
  };
}

/**
 * Only what the operator actually changed — the web profile's `saveEdit`.
 *
 * Each field is compared trimmed against what was loaded. A changed value is
 * sent; a cleared optional one is left out (the API cannot blank it); a cleared
 * required one *is* sent, so the API says what it needs. The mobile is compared
 * as its ten digits, so `+91 98765 43210` on file and `9876543210` in the box
 * are the same number. Nothing changed answers `{}` — the caller then closes
 * without a write.
 */
export function customerEditChanges(
  before: CustomerDraft,
  draft: CustomerDraft,
): Partial<CustomerDraft> {
  const changes: Partial<CustomerDraft> = {};
  for (const key of Object.keys(draft) as Array<keyof CustomerDraft>) {
    if (key === 'businessType') {
      if (draft.businessType !== before.businessType) {
        changes.businessType = draft.businessType;
      }
      continue;
    }
    const value =
      key === 'mobile' ? packMobile(draft.mobile) : String(draft[key] ?? '').trim();
    const was =
      key === 'mobile' ? packMobile(before.mobile) : String(before[key] ?? '').trim();
    if (value !== was && (value || !OPTIONAL_FIELDS.has(key))) {
      (changes as Record<string, string>)[key] = key === 'gstin' ? value.toUpperCase() : value;
    }
  }
  return changes;
}

/**
 * Why a new account cannot be saved yet, or null — the web form's two checks,
 * in its words, plus the format checks the API would answer with anyway (an
 * email it would refuse, a GSTIN that is not 15 characters).
 */
export function newCustomerProblem(form: {
  company: string;
  contactName: string;
  mobile: string;
  email: string;
  gstin: string;
}): string | null {
  if (
    !form.company.trim() ||
    !form.contactName.trim() ||
    packMobile(form.mobile).length !== 10
  ) {
    return CUSTOMER_REQUIRED_MESSAGE;
  }
  if (!form.email.trim()) {
    return CUSTOMER_EMAIL_MESSAGE;
  }
  if (!EMAIL.test(form.email.trim())) {
    return 'Enter a valid email address.';
  }
  const gstin = form.gstin.trim();
  if (gstin && gstin.length !== 15) {
    return 'GSTIN is 15 characters.';
  }
  return null;
}

/** The same email check for an edit — optional there, but never malformed. */
export function editEmailProblem(email: string): string | null {
  const value = email.trim();
  return value && !EMAIL.test(value) ? 'Enter a valid email address.' : null;
}

/**
 * The State a picked address belongs to — the web form's rule.
 *
 * A resolved place reads "…, District, State" (its summary, else the full
 * address); the last part that is one of the listed states is taken. Null
 * when none is, and the operator's choice stands.
 */
export function stateFromPlace(detail: {
  address?: string;
  summary?: string;
}): string | null {
  const parts = String(detail.summary ?? detail.address ?? '')
    .split(',')
    .map(part => part.trim())
    .reverse();
  return parts.find(part => CUSTOMER_STATES.includes(part)) ?? null;
}

/**
 * What a picked address fills in on the customer form: the street line, the
 * city, the state and the PIN, each in its own box.
 *
 * Only the State used to be lifted, and the whole formatted address went into
 * the line — City stayed empty, and the card read "Banjara Hills, Hyderabad,
 * Telangana, India, Hyderabad, Telangana" once the city and state were added
 * (the web's bug B16). The API names the parts; the line keeps what is left
 * once the trailing city, state, PIN and country are taken off it.
 */
export function addressFromPlace(detail: {
  address?: string;
  summary?: string;
  city?: string | null;
  district?: string | null;
  state?: string | null;
  postalCode?: string | null;
}): { line: string; city: string; state: string | null; pin: string } {
  const city = String(detail.city ?? detail.district ?? '').trim();
  const named = String(detail.state ?? '').trim();
  const state = CUSTOMER_STATES.includes(named) ? named : stateFromPlace(detail);
  const pin = String(detail.postalCode ?? '').replace(/\D/g, '').slice(0, 6);
  const drop = new Set(
    [city, named, state ?? '', 'India'].filter(Boolean).map(v => v.toLowerCase()),
  );
  const parts = String(detail.address ?? '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
  // Off the end only: "Telangana 500034" is the state with its PIN.
  while (parts.length > 1) {
    const last = parts[parts.length - 1]
      .replace(/\b\d{6}\b/, '')
      .trim()
      .toLowerCase();
    if (!last || drop.has(last)) {
      parts.pop();
    } else {
      break;
    }
  }
  return { line: parts.join(', '), city, state, pin };
}

/**
 * The address as stored, with the PIN code typed beside it.
 *
 * The account has no PIN column — the API keeps one free-text address line —
 * so the PIN rides at the end of it, where an invoice prints it, unless it is
 * already in what was typed (a picked address usually carries it).
 */
export function addressWithPin(address: string, pin: string): string {
  const line = address.trim();
  const code = pin.replace(/\D/g, '');
  if (!/^\d{6}$/.test(code) || line.includes(code)) {
    return line;
  }
  return line ? `${line} - ${code}` : code;
}

/** The six-digit Indian PIN, or why not. Optional: blank is fine. */
export function pinProblem(pin: string): string | null {
  const code = pin.trim();
  return code && !/^\d{6}$/.test(code) ? 'A PIN code is 6 digits.' : null;
}
