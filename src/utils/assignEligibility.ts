/**
 * Who can be put on a trip — the web panel's selectability rules for the
 * assign pickers (Booking review, New Trip) and the dashboard's one-tap
 * Accept, kept in one place so the three cannot disagree.
 *
 * The server is the authority: `approve` refuses a lorry or a driver whose
 * papers the office has not cleared, and says so. These rules only stop the
 * office from picking one in the first place. In New Trip that matters more
 * than a refusal: the booking is created first and approval second, so a
 * refused pair left a half-made booking behind ("Booking created… Assign
 * now"). The web greys such options out and says why
 * (`AssignPanel.tsx:413-439,487-519`, `NewTripForm.tsx:678-741`); so does this.
 *
 * Pure: no React, no clock.
 */

type Paper = { kind?: string | null; reviewStatus?: string | null };

const papersOf = (record: unknown): Paper[] => {
  const documents = (record as { documents?: unknown } | null | undefined)
    ?.documents;
  return Array.isArray(documents)
    ? (documents.filter(row => row && typeof row === 'object') as Paper[])
    : [];
};

/** Unreviewed is not approved — the server reads a missing verdict as pending. */
const approved = (paper: Paper): boolean =>
  String(paper.reviewStatus ?? 'PENDING').toUpperCase() === 'APPROVED';

/**
 * A lorry is blocked while *any* paper on file is pending or rejected — not
 * only the four that expire: the server counts every one (`vehiclePapersRefusal`).
 * One with nothing on file is grandfathered, as the server has it.
 * The web's `vehicleDocsBlocked`.
 */
export function vehicleDocsBlocked(vehicle: unknown): boolean {
  return papersOf(vehicle).some(paper => !approved(paper));
}

/** Driver papers that are welcome but never hold a driver back. */
const OPTIONAL_DRIVER_KINDS: ReadonlySet<string> = new Set(['PAN', 'PAN_BACK']);

/**
 * A driver is blocked while any required paper is pending or rejected. The
 * PAN card is optional, so its review never holds them back — the server's
 * rule (`driverPapersRefusal`) and the web's `driverDocsBlocked`.
 */
export function driverDocsBlocked(driver: unknown): boolean {
  return papersOf(driver).some(
    paper =>
      !OPTIONAL_DRIVER_KINDS.has(String(paper.kind ?? '').toUpperCase()) &&
      !approved(paper),
  );
}

/** What a blocked option says after its name — the web's own words. */
export const DOCS_NOT_APPROVED = 'documents not approved';

/** The note under a picker that holds any blocked option. */
export const BLOCKED_VEHICLES_NOTE =
  'Lorries marked “documents not approved” can’t be assigned — approve their papers on the vehicle record first.';
export const BLOCKED_DRIVERS_NOTE =
  'Drivers marked “documents not approved” can’t be assigned — approve their papers on the driver record first.';

/** Said when a blocked option is tapped anyway (the picker has no greyed rows). */
export function blockedPickMessage(
  name: string,
  of: 'vehicle' | 'driver',
): string {
  return `${name || (of === 'vehicle' ? 'That lorry' : 'That driver')} can’t be assigned — ${
    of === 'vehicle' ? 'its' : 'their'
  } documents are not approved yet. Approve them on the ${of} record first.`;
}

/**
 * Blocked options to the foot of the list, order otherwise kept.
 *
 * The web greys them where they fall; the phone's picker cannot grey a row,
 * so they go below everything that can actually be chosen instead.
 */
export function eligibleFirst<T>(rows: readonly T[], blocked: (row: T) => boolean): T[] {
  return [...rows.filter(row => !blocked(row)), ...rows.filter(blocked)];
}

/**
 * A vehicle type in the form two spellings of the same thing share — "14 Feet
 * Truck" (a booking) and "14 Ft Truck" (the fleet). The web's
 * `vehicleTypeKey`, and the rule the API's `vehicles/available?type=` applies.
 */
export const vehicleTypeKey = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(feet|foot)\b/g, 'ft')
    .trim()
    .replace(/\s+/g, ' ');

export const matchesVehicleType = (fleetType: unknown, requested: string): boolean =>
  vehicleTypeKey(String(fleetType ?? '')) === vehicleTypeKey(requested);

type PickVehicle = {
  id: unknown;
  type?: unknown;
  status?: unknown;
  documents?: unknown;
  driver?: { id?: unknown } | null;
  driverId?: unknown;
};
type PickDriver = { id: unknown; documents?: unknown };

/**
 * The lorry and driver a one-tap Accept may send, or null when there is no
 * pair it can choose without a person looking — the web dashboard's
 * `autoPick` (`PendingBookings.tsx:45-62`).
 *
 * Only a lorry of the type the customer booked, with its own driver, both on
 * the server's free lists and with their papers approved. A lorry already
 * marked available beats one whose status still lags.
 */
export function autoPick<V extends PickVehicle, D extends PickDriver>(
  requested: string,
  vehicles: readonly V[],
  drivers: readonly D[],
): { vehicle: V; driver: D } | null {
  const wanted = requested.trim();
  if (!wanted) {
    return null;
  }
  const free = new Map(drivers.map(d => [String(d.id), d]));
  const ownDriverOf = (v: V): D | undefined => {
    const id = v.driver?.id ?? v.driverId;
    return id ? free.get(String(id)) : undefined;
  };
  const vehicle = vehicles
    .filter(v => matchesVehicleType(v.type, wanted) && !vehicleDocsBlocked(v))
    .sort(
      (a, b) =>
        Number(a.status !== 'AVAILABLE') - Number(b.status !== 'AVAILABLE'),
    )
    .find(v => {
      const driver = ownDriverOf(v);
      return Boolean(driver) && !driverDocsBlocked(driver);
    });
  const driver = vehicle ? ownDriverOf(vehicle) : undefined;
  return vehicle && driver ? { vehicle, driver } : null;
}

/**
 * The off-duty warning on the approve confirmation — the web's words, under
 * the owner's rule that an off-duty driver stays offline and untracked until
 * they go online (tracking only while online).
 */
export function offDutyWarning(name: string): string {
  return `${name || 'This driver'} has signed off. Approving gives them the trip and notifies them — they stay offline, and untracked, until they go online to start it.`;
}

/**
 * The free list, plus the lorries held back only by their papers.
 *
 * `vehicles/available` leaves out a lorry whose papers are pending or rejected
 * (the server's own rule), so the "— documents not approved" label these
 * pickers carry never had a row to land on: a lorry of the booked type with an
 * unapproved policy simply was not there, and the office could not tell
 * whether it was on a trip, in the workshop or held up by a paper (the web's
 * bug B12, which the app had too). These come from the fleet list instead —
 * AVAILABLE, with their own driver, papers not cleared, of the booked type
 * unless every type was asked for — and go after every lorry that can be
 * chosen, labelled, and refused when tapped.
 */
export function withHeldBackLorries<
  T extends { id?: unknown; type?: unknown; status?: unknown; driverId?: unknown },
>(free: readonly T[], fleet: readonly T[], requestedType?: string): T[] {
  const freeIds = new Set(free.map(row => String(row.id)));
  const wanted = requestedType ? vehicleTypeKey(requestedType) : '';
  const held = fleet.filter(
    row =>
      !freeIds.has(String(row.id)) &&
      String(row.status ?? '').toUpperCase() === 'AVAILABLE' &&
      Boolean(row.driverId) &&
      vehicleDocsBlocked(row) &&
      (!wanted || vehicleTypeKey(String(row.type ?? '')) === wanted),
  );
  return [...free, ...held];
}
