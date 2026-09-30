/**
 * Settings → Operations → how long a lorry may stand still on a live trip
 * before it raises an idle-halt alert to the office, the driver and the
 * customer.
 *
 * The one Operations setting the server actually reads: the GPS poller takes
 * `operations.haltMinutes` each cycle (cached two minutes), clamped to 5–240
 * and 30 when unset. The web panel steps it in fives; so does this.
 */

export const HALT_MIN = 5;
export const HALT_MAX = 240;
export const HALT_STEP = 5;
export const HALT_DEFAULT = 30;

/** What is stored, as a number the stepper can start from. */
export function storedHaltMinutes(stored: unknown): number {
  const n = Number(stored);
  if (!Number.isFinite(n) || n <= 0) {
    return HALT_DEFAULT;
  }
  return Math.min(HALT_MAX, Math.max(HALT_MIN, Math.round(n)));
}

/** One step up or down, held inside the range the poller accepts. */
export function stepHalt(current: number, direction: 1 | -1): number {
  const base = Number.isFinite(current) ? current : HALT_DEFAULT;
  return Math.min(HALT_MAX, Math.max(HALT_MIN, base + direction * HALT_STEP));
}

/** Why a typed value cannot be saved, or null when it can. */
export function haltProblem(typed: string): string | null {
  const n = Number(typed);
  if (!typed.trim() || !Number.isFinite(n) || !Number.isInteger(n)) {
    return 'Enter a whole number of minutes.';
  }
  if (n < HALT_MIN || n > HALT_MAX) {
    return `Idle halt alert must be between ${HALT_MIN} and ${HALT_MAX} minutes.`;
  }
  return null;
}

/** `45 min`, `2 h`, `1 h 30 min`. */
export function haltLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) {
    return `${m} min`;
  }
  return m ? `${h} h ${m} min` : `${h} h`;
}
