/**
 * Who takes the load at the drop — asked on every booking the office raises,
 * by New Booking and New Trip alike. The web panel's `lib/receiver.ts`.
 *
 * The customer app has always asked for this person; the office's own forms
 * did not, so a booking taken over the phone reached the driver with a drop
 * address and nobody to ring there. The rules are the customer app's, worded
 * for the receiver, so a number one side takes the other never refuses.
 */
export type Receiver = { name: string; phone: string };

export const NO_RECEIVER: Receiver = { name: '', phone: '' };

/** Letters first, then letters, spaces, dots, apostrophes and hyphens. */
const NAME = /^[\p{L}][\p{L}\s.'-]*$/u;

const tidy = (text: string): string => text.trim().replace(/\s+/g, ' ');

/**
 * What the mobile box keeps as it is typed or pasted: the ten digits, with
 * any `+91`, trunk `0`, spaces or dashes taken off. A pasted
 * `+91 98765-43210` lands as `9876543210` instead of being cut at ten
 * characters; an eleventh digit typed into a full number is refused rather
 * than shifting the number along (which `packMobile`'s last-ten would do).
 */
export function receiverPhoneInput(raw: string): string {
  const text = raw.trim();
  let digits = text.replace(/\D/g, '');
  if (text.startsWith('+91') || (digits.length === 12 && digits.startsWith('91'))) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

/** `9876543210` → `+91 98765 43210`; anything else as it is. */
export function formatReceiverPhone(phone: string): string {
  return /^\d{10}$/.test(phone)
    ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`
    : phone;
}

export type ReceiverProblems = { name?: string; phone?: string };

/** Each field's problem, worded for the person typing it; empty when both are fine. */
export function receiverProblems(receiver: Receiver): ReceiverProblems {
  const problems: ReceiverProblems = {};
  const name = tidy(receiver.name);
  if (!name) {
    problems.name = "Enter the receiver's name";
  } else if (name.length < 2) {
    problems.name = 'That is too short to be a name';
  } else if (name.length > 80) {
    problems.name = 'Keep the name under 80 characters';
  } else if (!NAME.test(name)) {
    problems.name = 'Use letters only — no digits or symbols';
  }

  const phone = receiverPhoneInput(receiver.phone);
  if (!phone) {
    problems.phone = "Enter the receiver's mobile number";
  } else if (phone.length !== 10) {
    problems.phone = 'A mobile number is 10 digits';
  } else if (!/^[6-9]/.test(phone)) {
    problems.phone = 'Indian mobile numbers start with 6, 7, 8 or 9';
  }
  return problems;
}

export const hasReceiverProblems = (problems: ReceiverProblems): boolean =>
  Boolean(problems.name || problems.phone);

/** The two booking fields, as the customer app sends them: a tidied name and ten digits. */
export function receiverBody(receiver: Receiver): {
  receiverName: string;
  receiverPhone: string;
} {
  return {
    receiverName: tidy(receiver.name),
    receiverPhone: receiverPhoneInput(receiver.phone),
  };
}

/**
 * The customer as a receiver, for "Same as customer" — their contact person
 * and mobile. Null when either is missing or would fail the form, so the
 * button never fills in something the form would then refuse.
 */
export function customerAsReceiver(
  contactName: string | null | undefined,
  mobile: string | null | undefined,
): Receiver | null {
  const candidate = {
    name: tidy(contactName ?? ''),
    phone: receiverPhoneInput(mobile ?? ''),
  };
  return hasReceiverProblems(receiverProblems(candidate)) ? null : candidate;
}
