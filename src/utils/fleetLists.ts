/**
 * The fleet lists' filters, spelled as the API reads them.
 *
 * Each list used to read one page of 100 and sort it out on the phone, which
 * both hid everything past the hundredth record and meant a tab badge counted
 * the page rather than the fleet. The filters now go to the server —
 * `status`, `type`, `documents`, `sort`, `state`, `search` are all on the list
 * DTOs — and these are the values and rules the screens build them from.
 */

// ---------------------------------------------------------------- vehicles

export type VehicleStatus = 'IN_TRIP' | 'AVAILABLE' | 'MAINTENANCE';

/** The fleet tabs, and the key each reads from the server's `meta.counts`. */
export const VEHICLE_TABS: ReadonlyArray<{
  key: 'all' | VehicleStatus;
  label: string;
  countKey: string;
}> = [
  { key: 'all', label: 'All', countKey: 'all' },
  { key: 'IN_TRIP', label: 'In Trip', countKey: 'inTrip' },
  { key: 'AVAILABLE', label: 'Available', countKey: 'available' },
  { key: 'MAINTENANCE', label: 'Maintenance', countKey: 'maintenance' },
];

/** The papers filter — `?documents=` on `GET vehicles`. */
export const VEHICLE_DOC_FILTERS = [
  { label: 'All documents', value: 'all' },
  { label: 'Valid', value: 'valid' },
  { label: 'Expiring', value: 'expiring' },
  { label: 'Expired', value: 'expired' },
];

/**
 * What the office may set a lorry to by hand.
 *
 * In Trip is not on the list: it is the state a dispatched trip puts the
 * lorry in and clears when the trip is delivered or reassigned. The server
 * refuses to move a lorry off it while a trip is live, so a lorry that is on a
 * trip shows its state locked instead of offering choices that would fail.
 */
export const VEHICLE_STATUS_OPTIONS: ReadonlyArray<{ label: string; value: VehicleStatus }> = [
  { label: 'Available', value: 'AVAILABLE' },
  { label: 'Maintenance', value: 'MAINTENANCE' },
];

export const statusLocked = (stored: string | null | undefined): boolean =>
  String(stored ?? '').toUpperCase() === 'IN_TRIP';

/**
 * The `status` to send with a save, or undefined to leave it alone.
 *
 * Only a real change is sent. Re-sending the stored value is harmless for an
 * idle lorry, but a lorry on a trip would trip the server's "can't be changed
 * until it is delivered" check over a value nobody touched.
 */
export function statusChange(
  stored: string | null | undefined,
  chosen: string | null | undefined,
): VehicleStatus | undefined {
  const before = String(stored ?? '').toUpperCase();
  const after = String(chosen ?? '').toUpperCase();
  if (!after || after === before || statusLocked(before)) {
    return undefined;
  }
  return after === 'AVAILABLE' || after === 'MAINTENANCE' ? after : undefined;
}

/**
 * The search term to send for a vehicle.
 *
 * Plates are stored packed (`AP31XX1234`) but read and typed in groups
 * (`AP 31 XX`), and the server matches the term as typed — so a spaced plate
 * found nothing. A term that starts like a plate (two letters, then a digit)
 * is packed before it is sent; anything else ("Tata Motors") keeps its spaces.
 */
export function vehicleSearchTerm(raw: string): string {
  const term = raw.trim();
  const packed = term.replace(/[\s-]/g, '');
  return /^[A-Za-z]{2}\d/.test(packed) ? packed.toUpperCase() : term;
}

// ----------------------------------------------------------------- drivers

export type DriverStatus = 'ONLINE' | 'ON_TRIP' | 'OFFLINE';

export const DRIVER_TABS: ReadonlyArray<{
  key: 'all' | DriverStatus;
  label: string;
  countKey: string;
}> = [
  { key: 'all', label: 'All', countKey: 'all' },
  { key: 'ONLINE', label: 'Online', countKey: 'online' },
  { key: 'ON_TRIP', label: 'On Trip', countKey: 'onTrip' },
  { key: 'OFFLINE', label: 'Offline', countKey: 'offline' },
];

/** `?sort=` on `GET drivers` — the three orders the API knows. */
export const DRIVER_SORTS = [
  { label: 'Sort: Name', value: 'name' },
  { label: 'Rating', value: 'rating' },
  { label: 'Tenure', value: 'tenure' },
];

// --------------------------------------------------------------- customers

/**
 * The states an account can be filed under — the web panel's `STATES`
 * (`lib/customers.ts`), word for word and in its order, spelled out in full as
 * it stores them (the server filters `state` by exact match, so an
 * abbreviation finds nothing).
 *
 * The phone's list carried a sixth, Maharashtra, that the panel never offers:
 * an account filed under it here could not be found by the panel's state
 * filter, nor picked again in its edit form. An account already stored under a
 * state off this list is still shown and kept by the edit form, which offers
 * the stored value as an option of its own.
 */
export const CUSTOMER_STATES: readonly string[] = [
  'Telangana',
  'Andhra Pradesh',
  'Tamil Nadu',
  'Karnataka',
  'Kerala',
];

// ------------------------------------------------------------------ shared

/**
 * The query for one page of a list: page and limit, plus each filter only
 * when it narrows something. An "all" choice or a blank box is left out —
 * the API's `@IsEnum` rejects `all`, and a blank search would match nothing
 * useful anyway.
 */
export function listParams(
  page: number,
  limit: number,
  filters: Record<string, string | undefined | null>,
): Record<string, string | number> {
  const params: Record<string, string | number> = { page, limit };
  for (const [key, value] of Object.entries(filters)) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text && text !== 'all') {
      params[key] = text;
    }
  }
  return params;
}

// ------------------------------------------------------------ live trip

/**
 * The vehicles list's trip line — the web table's wording.
 *
 * Under the trip-completion rule a lorry stays held after its delivery, until
 * the customer confirms and the office approves. The web list says so —
 * "Awaiting approval · #SMT181" once the trip carries `deliveredAt` — while
 * the phone read "On trip" to the end, so a lorry standing at the drop waiting
 * on the office could not be told from one still on the road. Null for a lorry
 * on no trip.
 */
export function liveTripLine(
  trip: { reference?: string | null; deliveredAt?: string | null } | null | undefined,
): { lead: string; reference: string; awaiting: boolean } | null {
  if (!trip) {
    return null;
  }
  const reference = trip.reference ? `#${trip.reference}` : '';
  const awaiting = Boolean(trip.deliveredAt);
  const lead = awaiting
    ? reference
      ? 'Awaiting approval · '
      : 'Awaiting approval'
    : reference
      ? 'On trip '
      : 'On a trip';
  return { lead, reference, awaiting };
}
