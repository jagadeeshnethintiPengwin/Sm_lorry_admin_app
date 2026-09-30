/**
 * The small rules behind the office's forms — mirrored from the API's DTOs so
 * a form refuses first, in words, instead of the server answering a 400.
 */

/** `RejectBookingDto.reason`: `@Length(3, 300)`. */
export const REJECT_REASON_MIN = 3;
export const REJECT_REASON_MAX = 300;

/**
 * Why a rejection reason cannot be sent yet, or null when it can.
 *
 * Required, because the customer is told it: the list used to send "Rejected
 * from the panel" on one tap, so a customer whose load was turned down was
 * never told why, and the office had no record either.
 */
export function rejectReasonError(reason: string): string | null {
  const text = reason.trim();
  if (text.length < REJECT_REASON_MIN) {
    return 'Say why — the customer is told this reason.';
  }
  if (text.length > REJECT_REASON_MAX) {
    return `Keep it under ${REJECT_REASON_MAX} characters.`;
  }
  return null;
}

/** `ApproveTripCompletionDto.note`: optional, `@Length(2, 300)` when sent. */
export const APPROVAL_NOTE_MAX = 300;

export function approvalNoteError(note: string): string | null {
  const text = note.trim();
  if (!text) {
    return null;
  }
  if (text.length < 2) {
    return 'A couple of words at least — or leave it blank.';
  }
  if (text.length > APPROVAL_NOTE_MAX) {
    return `Keep it under ${APPROVAL_NOTE_MAX} characters.`;
  }
  return null;
}

/**
 * The delivery's `remarks`, with the receiver's designation in front — the
 * web panel's "Store Manager · left at the back gate". The API has no column
 * of its own for the designation, so both surfaces fold it in the same way.
 */
export function deliveryRemarks(designation: string, remarks: string): string {
  return [designation.trim(), remarks.trim()].filter(Boolean).join(' · ');
}

/** The name the office trades under when Settings has none. */
export const DEFAULT_COMPANY_NAME = 'SMT Simhadri Transport';

/**
 * The company name from `GET /settings` (its `company` key), falling back to
 * the default only when nothing usable is stored — so a report says whatever
 * the office set on the Settings page, as the web panel's does.
 */
export function companyNameFrom(settings: unknown): string {
  const company =
    settings && typeof settings === 'object'
      ? (settings as { company?: unknown }).company
      : null;
  const name =
    company && typeof company === 'object'
      ? (company as { name?: unknown }).name
      : null;
  return typeof name === 'string' && name.trim() ? name.trim() : DEFAULT_COMPANY_NAME;
}

/** Expense categories as the office reads them — `UNLOADING` → `Unloading`. */
export const titleCase = (value: string): string =>
  value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;

/**
 * A trip's running costs by category, largest first, for the chips under
 * "Trip expenses". Zero and unparseable totals are dropped.
 */
export function expenseBreakdown(
  byCategory: Record<string, unknown> | null | undefined,
): Array<{ category: string; label: string; amount: number }> {
  return Object.entries(byCategory ?? {})
    .map(([category, raw]) => ({
      category,
      label: titleCase(category),
      amount: Number(raw),
    }))
    .filter(row => Number.isFinite(row.amount) && row.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}
