/**
 * The Trips search's suggestions — "type a customer, driver or vehicle, pick
 * it, see their trips" — as plain functions, so the list under the search
 * box, the chip and the header line all read one set of rules.
 *
 * What is typed always filters the list itself (`?search=`). The suggestions
 * are only a way to narrow it further: `GET admin/v1/trips/suggest?q=`
 * answers with up to five customers, drivers and vehicles that match (a
 * plate's last four digits, a mobile by its digits, a name, a firm), and
 * picking one narrows the list to `trips?customerId=` (or `driverId` /
 * `vehicleId`) under a chip. Nothing in it navigates. The endpoint sends
 * matching trips too; they are left out, as the list already shows them.
 * The list's order goes out as `?sort=`.
 *
 * The web panel's `lib/trip-suggest.ts` is the same code (with the address
 * helpers it needs instead of route params); keep them in step.
 */

/** Nothing is suggested for fewer characters than this. */
export const SUGGEST_MIN = 2;

/** How long typing rests before the suggestions are asked for. */
export const SUGGEST_SETTLE_MS = 250;

/** The most the server sends in each group. */
export const SUGGEST_LIMIT = 5;

export type TripEntityKind = 'customer' | 'driver' | 'vehicle';

/**
 * A picked customer, driver or vehicle — what the chip names and the list is
 * narrowed to. Picked from a suggestion, it carries that row's tally too.
 * The Trips screen's route param, so Back from a trip lands on the same list.
 */
export type TripEntity = {
  kind: TripEntityKind;
  id: string;
  label: string;
  tripCount?: number;
  liveTripCount?: number;
};

export const ENTITY_KINDS: readonly TripEntityKind[] = ['customer', 'driver', 'vehicle'];

/** The chip's word for each: "Vehicle: AP31TE6165". */
export const ENTITY_NOUN: Record<TripEntityKind, string> = {
  customer: 'Customer',
  driver: 'Driver',
  vehicle: 'Vehicle',
};

/** The list filter each one sends. */
export const ENTITY_PARAM: Record<TripEntityKind, 'customerId' | 'driverId' | 'vehicleId'> = {
  customer: 'customerId',
  driver: 'driverId',
  vehicle: 'vehicleId',
};

export type CustomerSuggestion = {
  id: string;
  company: string;
  contactName: string;
  mobile: string;
  tripCount: number;
  liveTripCount: number;
};

export type DriverSuggestion = {
  id: string;
  name: string;
  mobile: string;
  registration: string;
  tripCount: number;
  liveTripCount: number;
};

export type VehicleSuggestion = {
  id: string;
  registration: string;
  type: string;
  driverName: string;
  tripCount: number;
  liveTripCount: number;
};

export type TripSuggestions = {
  customers: CustomerSuggestion[];
  drivers: DriverSuggestion[];
  vehicles: VehicleSuggestion[];
};

export const NO_SUGGESTIONS: TripSuggestions = {
  customers: [],
  drivers: [],
  vehicles: [],
};

// ------------------------------------------------------------------ reading

const text = (value: unknown): string =>
  value == null ? '' : typeof value === 'string' ? value.trim() : String(value).trim();

const count = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

const rowsOf = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : [])
    .filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
    .filter(row => text(row.id) !== '')
    .slice(0, SUGGEST_LIMIT);

/**
 * The suggest endpoint's answer, made safe to draw — missing groups empty, at
 * most five each, and its `trips` left out (the list shows those).
 */
export function readSuggestions(raw: unknown): TripSuggestions {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    customers: rowsOf(body.customers).map(row => ({
      id: text(row.id),
      company: text(row.company),
      contactName: text(row.contactName),
      mobile: text(row.mobile),
      tripCount: count(row.tripCount),
      liveTripCount: count(row.liveTripCount),
    })),
    drivers: rowsOf(body.drivers).map(row => ({
      id: text(row.id),
      name: text(row.name),
      mobile: text(row.mobile),
      registration: text(row.registration),
      tripCount: count(row.tripCount),
      liveTripCount: count(row.liveTripCount),
    })),
    vehicles: rowsOf(body.vehicles).map(row => ({
      id: text(row.id),
      registration: text(row.registration),
      type: text(row.type),
      driverName: text(row.driverName),
      tripCount: count(row.tripCount),
      liveTripCount: count(row.liveTripCount),
    })),
  };
}

// ------------------------------------------------------------------ labels

/** "12 trips · 2 live", "1 trip", or "No trips yet". */
export function tripCountLabel(tripCount: number, liveTripCount = 0): string {
  const total = count(tripCount);
  if (total === 0) {
    return 'No trips yet';
  }
  const live = Math.min(count(liveTripCount), total);
  const trips = `${total} ${total === 1 ? 'trip' : 'trips'}`;
  return live ? `${trips} · ${live} live` : trips;
}

/** "Customer: Brandix Apparel". */
export const entityChipLabel = (entity: Pick<TripEntity, 'kind' | 'label'>): string =>
  `${ENTITY_NOUN[entity.kind]}: ${entity.label || '…'}`;

/** The one filter the list sends for a picked entity: `{ vehicleId: '…' }`. */
export const entityFilterParams = (
  entity: Pick<TripEntity, 'kind' | 'id'> | null | undefined,
): Partial<Record<'customerId' | 'driverId' | 'vehicleId', string>> =>
  entity ? { [ENTITY_PARAM[entity.kind]]: entity.id } : {};

/**
 * The line over a narrowed list: "4 trips for AP31TE6165 · 1 live". The total
 * is the list's own tab counts, which the server narrows to the entity — every
 * status, whichever tab is showing.
 *
 * "Live" is the suggestion's rule — scheduled or in transit, not yet handed
 * over — so the line agrees with the chip that was picked: `counts.live` when
 * the server sends it, else the picked row's own figure while its total still
 * matches, else every scheduled and in-transit trip.
 */
export function entityHeadline(
  entity: Pick<TripEntity, 'label' | 'tripCount' | 'liveTripCount'>,
  counts: Record<string, unknown> | null | undefined,
): string {
  const c = counts ?? {};
  const statuses = count(c.scheduled) + count(c.inTransit) + count(c.delivered) + count(c.cancelled);
  const total = count(c.all) || statuses;
  const name = entity.label || 'this selection';
  if (total === 0) {
    return `No trips for ${name} yet`;
  }
  const live =
    'live' in c
      ? count(c.live)
      : entity.liveTripCount !== undefined && count(entity.tripCount) === total
        ? count(entity.liveTripCount)
        : count(c.scheduled) + count(c.inTransit);
  const trips = `${total} ${total === 1 ? 'trip' : 'trips'} for ${name}`;
  return live ? `${trips} · ${Math.min(live, total)} live` : trips;
}

// ------------------------------------------------------------------ groups

export type SuggestionRow = {
  kind: TripEntityKind;
  /** Unique across groups — the row's React key and test id. */
  key: string;
  id: string;
  title: string;
  subtitle: string;
  countLabel: string;
  /** No trips at all — the count chip is drawn dimmed. */
  noTrips: boolean;
  entity: TripEntity;
};

export type SuggestionGroup = {
  key: 'customers' | 'drivers' | 'vehicles';
  title: 'Customers' | 'Drivers' | 'Vehicles';
  rows: SuggestionRow[];
};

const join = (...parts: string[]): string => parts.filter(Boolean).join(' · ');

/**
 * The panel's groups, in order — Customers, Drivers, Vehicles — each
 * entity with its main line (firm / name / plate), its second line (contact
 * and mobile / mobile and lorry / type and driver) and its trip count. Empty
 * groups are left out.
 */
export function suggestionGroups(s: TripSuggestions): SuggestionGroup[] {
  const groups: SuggestionGroup[] = [
    {
      key: 'customers',
      title: 'Customers',
      rows: s.customers.map(c => {
        const title = c.company || c.contactName || 'Customer';
        return {
          kind: 'customer' as const,
          key: `customer-${c.id}`,
          id: c.id,
          title,
          subtitle: join(c.company ? c.contactName : '', c.mobile),
          countLabel: tripCountLabel(c.tripCount, c.liveTripCount),
          noTrips: c.tripCount === 0,
          entity: {
            kind: 'customer' as const,
            id: c.id,
            label: title,
            tripCount: c.tripCount,
            liveTripCount: c.liveTripCount,
          },
        };
      }),
    },
    {
      key: 'drivers',
      title: 'Drivers',
      rows: s.drivers.map(d => {
        const title = d.name || d.mobile || 'Driver';
        return {
          kind: 'driver' as const,
          key: `driver-${d.id}`,
          id: d.id,
          title,
          subtitle: join(d.name ? d.mobile : '', d.registration),
          countLabel: tripCountLabel(d.tripCount, d.liveTripCount),
          noTrips: d.tripCount === 0,
          entity: {
            kind: 'driver' as const,
            id: d.id,
            label: title,
            tripCount: d.tripCount,
            liveTripCount: d.liveTripCount,
          },
        };
      }),
    },
    {
      key: 'vehicles',
      title: 'Vehicles',
      rows: s.vehicles.map(v => {
        const title = v.registration || 'Vehicle';
        return {
          kind: 'vehicle' as const,
          key: `vehicle-${v.id}`,
          id: v.id,
          title,
          subtitle: join(v.type, v.driverName),
          countLabel: tripCountLabel(v.tripCount, v.liveTripCount),
          noTrips: v.tripCount === 0,
          entity: {
            kind: 'vehicle' as const,
            id: v.id,
            label: title,
            tripCount: v.tripCount,
            liveTripCount: v.liveTripCount,
          },
        };
      }),
    },
  ];
  return groups.filter(g => g.rows.length > 0);
}

/** Every row in the order the panel draws them. */
export const flatSuggestions = (groups: readonly SuggestionGroup[]): SuggestionRow[] =>
  groups.flatMap(g => g.rows);

// --------------------------------------------------------------- the entity

/**
 * A route param read back as an entity — or null for anything that is not
 * one, so a stale or hand-built param never narrows the list to nothing.
 */
export function readTripEntity(raw: unknown): TripEntity | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const r = raw as Record<string, unknown>;
  const kind = ENTITY_KINDS.find(k => k === r.kind);
  const id = text(r.id);
  if (!kind || !id) {
    return null;
  }
  const entity: TripEntity = { kind, id, label: text(r.label) };
  if (r.tripCount !== undefined) {
    entity.tripCount = count(r.tripCount);
  }
  if (r.liveTripCount !== undefined) {
    entity.liveTripCount = count(r.liveTripCount);
  }
  return entity;
}

/** One key per entity — what tells a new pick from the one already on. */
export const entityKey = (entity: Pick<TripEntity, 'kind' | 'id'> | null | undefined): string =>
  entity ? `${entity.kind}:${entity.id}` : '';

/**
 * Which of the list's newer fields the server turned away as ones it does not
 * know — an API from before entity filters (`customerId`, `driverId`,
 * `vehicleId`) or before `sort`. The list then does without them: a plain
 * search for the entity's name or plate, and the page sorted on the phone.
 */
export function refusedParams(message: unknown): Array<'entity' | 'sort'> {
  const said = Array.isArray(message) ? message.map(text).join('; ') : text(message);
  const refused: Array<'entity' | 'sort'> = [];
  if (/property (customerId|driverId|vehicleId) should not exist/i.test(said)) {
    refused.push('entity');
  }
  if (/property sort should not exist/i.test(said)) {
    refused.push('sort');
  }
  return refused;
}

/**
 * The same, read off a failed request — the API client's error carries the
 * status and the server's body (`ApiError.status` / `.payload`). Read by shape,
 * so a list screen need not load the client to ask.
 */
export function refusalOf(failure: unknown): Array<'entity' | 'sort'> {
  if (!failure || typeof failure !== 'object') {
    return [];
  }
  const f = failure as { status?: unknown; payload?: unknown; message?: unknown };
  if (f.status !== 400) {
    return [];
  }
  const payload = (f.payload && typeof f.payload === 'object' ? f.payload : {}) as {
    message?: unknown;
  };
  return refusedParams(payload.message ?? f.message);
}

// ------------------------------------------------------------------ order

export type TripSort = 'live' | 'newest' | 'oldest' | 'pickup';

/** The list's orders, as the Sort sheet offers them; sent as `?sort=`. */
export const TRIP_SORTS: ReadonlyArray<{ key: TripSort; label: string }> = [
  { key: 'live', label: 'Live first' },
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'pickup', label: 'Pickup date' },
];

/** What a list starts in: live first for one customer's, driver's or lorry's trips, else newest. */
export const defaultSort = (narrowed: boolean): TripSort => (narrowed ? 'live' : 'newest');

/** A sort read from a param — null for anything else. */
export const readSort = (value: unknown): TripSort | null =>
  TRIP_SORTS.some(o => o.key === value) ? (value as TripSort) : null;

export const sortLabel = (sort: TripSort): string =>
  TRIP_SORTS.find(o => o.key === sort)?.label ?? 'Newest first';

type Sortable = {
  status?: unknown;
  deliveredAt?: unknown;
  createdAt?: unknown;
  booking?: unknown;
};

const timeOf = (value: unknown): number => {
  const at = typeof value === 'string' || value instanceof Date ? new Date(value).getTime() : NaN;
  return Number.isNaN(at) ? 0 : at;
};

const pickupOf = (trip: Sortable): number =>
  trip.booking && typeof trip.booking === 'object'
    ? timeOf((trip.booking as { pickupAt?: unknown }).pickupAt)
    : 0;

/** On the road: scheduled or in transit, not yet handed over — the suggestions' "live". */
const onTheRoad = (trip: Sortable): boolean =>
  (trip.status === 'SCHEDULED' || trip.status === 'IN_TRANSIT') && !trip.deliveredAt;

/**
 * Rows put in the chosen order on the phone — for an API that does not take
 * `sort` yet. Only orders what was loaded.
 */
export function sortTripsLocally<T extends Sortable>(rows: readonly T[], sort: TripSort): T[] {
  const newest = (a: T, b: T) => timeOf(b.createdAt) - timeOf(a.createdAt);
  const order: Record<TripSort, (a: T, b: T) => number> = {
    live: (a, b) => Number(onTheRoad(b)) - Number(onTheRoad(a)) || newest(a, b),
    newest,
    oldest: (a, b) => -newest(a, b),
    // Soonest pickup first, trips without one last — as the server orders it.
    pickup: (a, b) => {
      const pa = pickupOf(a) || Infinity;
      const pb = pickupOf(b) || Infinity;
      return pa === pb ? newest(a, b) : pa < pb ? -1 : 1;
    },
  };
  return [...rows].sort(order[sort]);
}

/**
 * The `sort` a list request carries — none while the order is the one the
 * server gives anyway (live first for an entity it narrowed, newest first
 * otherwise), so an older API is not asked for a field it would refuse.
 */
export const sortParam = (sort: TripSort, narrowedByServer: boolean): TripSort | null =>
  sort === defaultSort(narrowedByServer) ? null : sort;
