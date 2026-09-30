/**
 * The company's state, as Business Details stores it.
 *
 * The web panel's Company Profile writes the full name — "Telangana" — from its
 * list of five states. This app used to offer two *codes*, `TS` and `AP`, and
 * adopted a stored value only if it was one of them: a company saved as
 * "Telangana" on the web opened here showing the default, and saving the form
 * wrote "TS" over it, which the web's dropdown then could not show. Both
 * surfaces now use the web's names, and nothing is overwritten that the
 * operator did not choose.
 */

/** The web panel's list (`lib/customers.ts` → `STATES`), in its order. */
export const COMPANY_STATES: readonly string[] = [
  'Telangana',
  'Andhra Pradesh',
  'Tamil Nadu',
  'Karnataka',
  'Kerala',
];

/** Codes an older build of this app saved, read back as the names they meant. */
const LEGACY_CODES: Record<string, string> = {
  TS: 'Telangana',
  TG: 'Telangana',
  AP: 'Andhra Pradesh',
  TN: 'Tamil Nadu',
  KA: 'Karnataka',
  KL: 'Kerala',
};

/**
 * The state to show for what is stored.
 *
 * A full name comes back as itself (whatever its case was typed in), a legacy
 * code as the name it stood for, and anything else — a state the list does not
 * carry — untouched, so it can be offered as-is rather than silently replaced.
 * Blank stays blank: "not set" is not the same as Telangana.
 */
export function resolveStoredState(stored: unknown): string {
  const value = String(stored ?? '').trim();
  if (!value) {
    return '';
  }
  const known = COMPANY_STATES.find(
    name => name.toLowerCase() === value.toLowerCase(),
  );
  if (known) {
    return known;
  }
  return LEGACY_CODES[value.toUpperCase()] ?? value;
}

/**
 * The dropdown's options for a stored value.
 *
 * The list, plus the stored state when it is one the list does not have — so
 * opening and saving the form never swaps an unusual state for the first one
 * on the list.
 */
export function stateOptions(
  current: string,
): Array<{ label: string; value: string }> {
  const names =
    COMPANY_STATES.includes(current) || !current
      ? COMPANY_STATES
      : [...COMPANY_STATES, current];
  return names.map(name => ({ label: name, value: name }));
}
