/**
 * Global search: the results `GET /search?q=` returns, and the screen each one
 * opens.
 *
 * The server's `href` is a web path, and for most groups it is the *list* —
 * `/vehicles`, `/drivers` — because the panel filters its table from there. A
 * phone has no table to filter; it has a detail screen per record. So the
 * route is worked out from the result's `id` instead, which the server prefixes
 * with the record's kind: `veh-`, `drv-`, `cus-`, `trp-`, `bkg-`, `doc-`,
 * followed by that record's own id.
 */

export type SearchGroup =
  | 'Vehicles'
  | 'Drivers'
  | 'Customers'
  | 'Trips'
  | 'Bookings'
  | 'Documents';

/**
 * The live trip a result leads to — on a vehicle, trip, booking or driver
 * result whose lorry is scheduled or on the road — for its one-tap "Track".
 * Null (or absent, on an older server) when there is nothing live to watch.
 */
export type SearchHitLive = {
  tripId: string;
  reference?: string | null;
  vehicleId?: string | null;
  registration?: string | null;
  status?: string | null;
};

export type SearchHit = {
  id: string;
  group: SearchGroup;
  title: string;
  subtitle: string;
  href: string;
  live?: SearchHitLive | null;
};

/**
 * The order the groups are listed in — the web panel's: what an operator
 * searching a plate or a reference is after first, then the people.
 */
export const SEARCH_GROUPS: readonly SearchGroup[] = [
  'Vehicles',
  'Trips',
  'Bookings',
  'Drivers',
  'Customers',
  'Documents',
];

/** The server answers nothing below two characters, so neither do we. */
export const SEARCH_MIN_LENGTH = 2;

/**
 * Where a result leads.
 *
 * Deliberately narrow, as `notificationTarget` is: naming only the screens this
 * produces keeps each one paired with its own parameters, so the caller can
 * switch on `screen` and hand `params` to `navigate` without a cast. A document
 * opens its own detail screen, like every other record.
 */
export type SearchTarget =
  | { screen: 'VehicleDetails'; params: { vehicleId: string } }
  | { screen: 'DriverDetails'; params: { driverId: string } }
  | { screen: 'CustomerDetails'; params: { customerId: string } }
  | { screen: 'TripDetails'; params: { tripId: string } }
  | { screen: 'BookingReview'; params: { bookingId: string } }
  | { screen: 'DocumentDetails'; params: { documentId: string } };

export function searchTarget(hit: Pick<SearchHit, 'id'>): SearchTarget | null {
  const match = /^([a-z]{3})-(.+)$/.exec(String(hit.id ?? ''));
  if (!match) {
    return null;
  }
  const [, kind, id] = match;
  switch (kind) {
    case 'veh':
      return { screen: 'VehicleDetails', params: { vehicleId: id } };
    case 'drv':
      return { screen: 'DriverDetails', params: { driverId: id } };
    case 'cus':
      return { screen: 'CustomerDetails', params: { customerId: id } };
    case 'trp':
      return { screen: 'TripDetails', params: { tripId: id } };
    case 'bkg':
      return { screen: 'BookingReview', params: { bookingId: id } };
    case 'doc':
      return { screen: 'DocumentDetails', params: { documentId: id } };
    default:
      /* A kind this app has never heard of stays as text rather than a
         button that goes nowhere. */
      return null;
  }
}

/** The results in their groups, in group order, empty groups left out. */
export function groupHits(
  hits: readonly SearchHit[],
): Array<{ group: SearchGroup; hits: SearchHit[] }> {
  return SEARCH_GROUPS.map(group => ({
    group,
    hits: hits.filter(hit => hit.group === group),
  })).filter(section => section.hits.length > 0);
}
