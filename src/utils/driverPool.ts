/**
 * Who can be put on a new trip: the drivers on duty and free, then the ones
 * who have signed off.
 *
 * `/drivers/available` leaves off-duty drivers out, which is right for "who
 * is ready now" but not for dispatch — the office can always call a driver
 * back in, it just has to say so (`assignOffDuty`). The web panel offers them
 * at the foot of its list, tagged "off duty"; the app offered nobody, so a
 * quiet evening with every driver signed off read as "No driver is free".
 */

export type PoolDriver<T> = T & { offDuty: boolean };

type Row = { id: unknown; status?: unknown };

/**
 * The free drivers first, then off-duty ones not already listed — each
 * marked, so the picker can tag them and the approval can send
 * `assignOffDuty`.
 */
export function assignablePool<T extends Row>(
  available: readonly T[],
  offDuty: readonly T[],
): Array<PoolDriver<T>> {
  const seen = new Set(available.map(d => String(d.id)));
  return [
    ...available.map(d => ({ ...d, offDuty: d.status === 'OFFLINE' })),
    ...offDuty
      .filter(d => !seen.has(String(d.id)) && d.status === 'OFFLINE')
      .map(d => ({ ...d, offDuty: true })),
  ];
}

/** The picker's line for a driver: their name, and "— off duty" when so. */
export function poolLabel(name: string, driver: { offDuty?: boolean; status?: unknown }): string {
  return driver.offDuty
    ? `${name} — off duty`
    : driver.status === 'ON_TRIP'
      ? `${name} — on trip`
      : `${name} — online`;
}

/**
 * Whether an approval was refused because the driver is off duty — the one
 * refusal the office may overrule with `assignOffDuty`.
 *
 * The server words it "<name> has signed off. Assign anyway to call them back
 * on duty." and sends no code. This matched "off duty" only, so the refusal
 * never met it: the operator got a dead-end error instead of the "Assign
 * anyway" prompt. Older wording ("off duty") still counts.
 */
export function isOffDutyRefusal(message: unknown): boolean {
  return (
    typeof message === 'string' &&
    /signed off|off[\s-]duty|assign anyway/i.test(message)
  );
}
