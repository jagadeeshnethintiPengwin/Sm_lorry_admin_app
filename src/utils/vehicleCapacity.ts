/**
 * A lorry's capacity, in the web panel's format (`lib/vehicles.ts`).
 *
 * `Vehicle.capacity` is free text. The web panel types it as text ("7 Ton")
 * and fills it from the catalogue when a type is picked — a type's
 * `capacityLabel` can read "Small truck · 2.5 Ton". The phone held only a
 * number, saved it as "N Ton", and on edit stripped a trailing " Ton" and
 * demanded a number: a lorry whose capacity was saved on the web failed that
 * check, and no edit to it could be saved until the capacity was retyped.
 *
 * Now the phone reads and writes the same text. A bare number is still
 * accepted and given the unit (what the phone used to store), so both formats
 * read back, and nothing the web saved is rewritten by an unrelated edit.
 */

/** The prefill limit the web form keeps a catalogue label to. */
export const CAPACITY_PREFILL_MAX = 20;
/** The longest capacity the API stores (`@Length(1, 60)`). */
export const CAPACITY_MAX = 60;

const BARE_NUMBER = /^\d+(\.\d+)?$/;

/**
 * The capacity to prefill when a catalogue type is picked — the web's
 * `capacityFrom`: a label that fits is kept whole; a longer one gives its last
 * `·` part ("2.5 Ton"); if even that is too long, nothing (`undefined`), and
 * the caller keeps what was there.
 */
export function capacityFrom(label: string | null | undefined): string | undefined {
  if (!label) {
    return undefined;
  }
  if (label.length <= CAPACITY_PREFILL_MAX) {
    return label;
  }
  const tonnage = label.split('·').pop()?.trim() ?? '';
  return tonnage && tonnage.length <= CAPACITY_PREFILL_MAX ? tonnage : undefined;
}

/** What the field shows for a stored capacity — exactly what is stored. */
export function capacityForField(stored: unknown): string {
  return stored == null ? '' : String(stored).trim();
}

/**
 * What is saved: the text as typed, or — for a bare number, the phone's old
 * entry — the number with the unit, "7 Ton", as the fleet screens read it.
 */
export function capacityToStore(typed: string): string {
  const value = typed.trim();
  return BARE_NUMBER.test(value) ? `${value} Ton` : value;
}

/**
 * Why a capacity cannot be saved, or undefined. Text is fine — "7 Ton",
 * "Small truck · 2.5 Ton" — within the API's 60 characters; a bare number
 * must still be a sensible tonnage.
 */
export function validateCapacity(typed: string): string | undefined {
  const value = typed.trim();
  if (!value) {
    return 'Enter the capacity, e.g. 7 Ton';
  }
  if (value.length > CAPACITY_MAX) {
    return `Keep the capacity under ${CAPACITY_MAX} characters`;
  }
  if (BARE_NUMBER.test(value)) {
    const tons = Number(value);
    if (tons <= 0) {
      return 'Capacity must be above zero';
    }
    if (tons > 100) {
      return 'That capacity looks too high';
    }
  }
  return undefined;
}
