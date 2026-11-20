import type { RootStackParamList, TabParamList } from '@navigation/types';

/**
 * Where a notification leads, worked out from the path the server sent.
 *
 * The office writes these as web paths — `/trips/SMT42` — because the same row
 * is read by the admin panel in a browser. The app cannot follow a URL, so the
 * path is translated into a screen and its parameters here.
 *
 * It follows the web panel's own resolver, `resolveNotificationHref`
 * (`sm-lorry-admin-web/src/lib/notification-link.ts`), rule for rule, so a
 * notification opens the same record on the phone as on the desk:
 *
 *   - a link carrying a `?` is already a panel route (`/trips/view/?id=…`) and
 *     is read as one — the composer and the panel's own alerts write these;
 *   - a `#fragment` is dropped, and so is a trailing slash;
 *   - a bare list (`/bookings`, `/drivers`, …) opens that list;
 *   - the record's id is URI-decoded, as the web's page decodes its `?id=`.
 *
 * Kept out of the screen because this is the part that can be wrong in ways a
 * render cannot show: a path shape nobody anticipated should quietly not
 * navigate, never crash the list it was drawn in.
 */

/** The bottom tabs a bare list link can land on. */
export type TabTarget = Exclude<keyof TabParamList, 'Menu'>;

/**
 * Deliberately narrow rather than every route in the stack.
 *
 * A union spanning the whole param list cannot be handed to `navigate` — the
 * screen name and its parameters lose their correlation and the call stops
 * typechecking, which is usually resolved with a cast. Naming only the
 * destinations this actually produces keeps the guarantee instead: adding a
 * case means widening this, and the compiler then checks the parameters.
 */
export type NotificationTarget =
  | { screen: 'TripDetails'; params: RootStackParamList['TripDetails'] }
  | { screen: 'BookingReview'; params: RootStackParamList['BookingReview'] }
  | { screen: 'VehicleDetails'; params: RootStackParamList['VehicleDetails'] }
  | { screen: 'DriverDetails'; params: RootStackParamList['DriverDetails'] }
  | { screen: 'CustomerDetails'; params: RootStackParamList['CustomerDetails'] }
  | { screen: 'LiveTripTrack'; params: RootStackParamList['LiveTripTrack'] }
  | { screen: 'TripReplay'; params: RootStackParamList['TripReplay'] }
  | { screen: 'PodViewer'; params: RootStackParamList['PodViewer'] }
  | { screen: 'DocumentDetails'; params: RootStackParamList['DocumentDetails'] }
  | {
      screen: 'VehicleRequestDetails';
      params: RootStackParamList['VehicleRequestDetails'];
    }
  /*
   * Bare lists. `/trips` (a trip alert with no one trip to name), `/admins`
   * and `/sign-in-codes` are written by the server; the rest come from a
   * notification the office composed with a panel link, which the web opens
   * as written.
   */
  | { screen: 'Tabs'; params: { screen: TabTarget } }
  | { screen: 'Trips'; params: undefined }
  | { screen: 'Customers'; params: undefined }
  | { screen: 'VehicleRequests'; params: undefined }
  | { screen: 'VehicleTypes'; params: undefined }
  | { screen: 'LiveFleetMap'; params: undefined }
  | { screen: 'Documents'; params: undefined }
  | { screen: 'Notifications'; params: undefined }
  | { screen: 'Reports'; params: undefined }
  | { screen: 'Staff'; params: undefined }
  /* `/sign-in-codes` — the codes texted to customers, drivers and admins. */
  | { screen: 'SignInCodes'; params: undefined };

/**
 * A record's id as the server meant it.
 *
 * Decoded, as the web's page decodes the `?id=` it is handed — a reference
 * with a space or a slash arrives as `%20` / `%2F`. A malformed escape (a lone
 * `%`) is kept as written rather than thrown: an odd link stays an odd link,
 * it does not crash the list it is drawn in.
 */
function decodeId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The list a bare section opens — the web's `/bookings`, `/drivers`, … */
function listTarget(section: string): NotificationTarget | null {
  switch (section) {
    case 'dashboard':
      return { screen: 'Tabs', params: { screen: 'Home' } };
    case 'bookings':
      return { screen: 'Tabs', params: { screen: 'Bookings' } };
    case 'vehicles':
      return { screen: 'Tabs', params: { screen: 'Vehicles' } };
    case 'drivers':
      return { screen: 'Tabs', params: { screen: 'Drivers' } };
    case 'trips':
    case 'track':
    case 'pod':
      return { screen: 'Trips', params: undefined };
    case 'customers':
      return { screen: 'Customers', params: undefined };
    case 'vehicle-requests':
      return { screen: 'VehicleRequests', params: undefined };
    case 'vehicle-types':
      return { screen: 'VehicleTypes', params: undefined };
    case 'live-tracking':
      return { screen: 'LiveFleetMap', params: undefined };
    case 'documents':
      return { screen: 'Documents', params: undefined };
    case 'notifications':
      return { screen: 'Notifications', params: undefined };
    case 'reports':
      return { screen: 'Reports', params: undefined };
    case 'admins':
      return { screen: 'Staff', params: undefined };
    case 'sign-in-codes':
      return { screen: 'SignInCodes', params: undefined };
    default:
      return null;
  }
}

/**
 * A panel route with its query — `/trips/view/?id=SMT42&deviation=1`.
 *
 * The web trusts these as written; here each is read back into the screen
 * that page is. The trip page's own switches carry over: `reassign=1` and
 * `deviation=1` open it acting on the alert (the `focus` param), and
 * `tab=tracking` / `tab=replay` open the live map or the replay, which are
 * screens of their own on the phone.
 */
function panelRouteTarget(path: string, query: string): NotificationTarget | null {
  const params = new Map<string, string>();
  for (const pair of query.split('&')) {
    if (!pair) {
      continue;
    }
    const [key, ...value] = pair.split('=');
    params.set(decodeId(key), decodeId(value.join('=').replace(/\+/g, ' ')));
  }
  const id = params.get('id')?.trim() ?? '';
  const segments = path.split('/').filter(Boolean);
  const [section, page] = segments;

  if (page === 'view' || page === 'review') {
    if (!id) {
      return listTarget(section);
    }
    switch (section) {
      case 'bookings':
        return { screen: 'BookingReview', params: { bookingId: id } };
      case 'trips': {
        const tab = params.get('tab');
        if (tab === 'tracking') {
          return { screen: 'LiveTripTrack', params: { tripId: id } };
        }
        if (tab === 'replay') {
          return { screen: 'TripReplay', params: { tripId: id } };
        }
        const focus =
          params.get('reassign') === '1'
            ? 'reassign'
            : params.get('deviation') === '1'
              ? 'deviation'
              : undefined;
        return {
          screen: 'TripDetails',
          params: focus ? { tripId: id, focus } : { tripId: id },
        };
      }
      case 'drivers':
        return { screen: 'DriverDetails', params: { driverId: id } };
      case 'vehicles':
        return { screen: 'VehicleDetails', params: { vehicleId: id } };
      case 'customers':
        return { screen: 'CustomerDetails', params: { customerId: id } };
      case 'vehicle-requests':
        return { screen: 'VehicleRequestDetails', params: { requestId: id } };
      case 'documents':
        return { screen: 'DocumentDetails', params: { documentId: id } };
      default:
        return null;
    }
  }

  /* The live map following one trip — the web's `/live-tracking/?trip=…`. */
  if (section === 'live-tracking' && segments.length === 1) {
    const trip = params.get('trip')?.trim();
    return trip
      ? { screen: 'LiveTripTrack', params: { tripId: trip } }
      : listTarget(section);
  }

  /* Settings → Users is Admins & access here; the other tabs have no one home. */
  if (section === 'settings' && segments.length === 1) {
    return params.get('tab') === 'users'
      ? { screen: 'Staff', params: undefined }
      : null;
  }

  /* A list with a filter on it (`/bookings/?tab=…`) still opens the list. */
  return segments.length === 1 ? listTarget(section) : null;
}

/**
 * `/trips/SMT42` → the trip screen for `SMT42`.
 *
 * The segment is usually a *reference*, not an id — that is what the office
 * puts in the link, and what someone would read out over the phone. Both the
 * trip and the booking lookups accept either, so it is passed straight through
 * rather than resolved first: a second round trip before navigating would
 * leave the notification looking dead for as long as it took.
 *
 * `/vehicles/…` is the exception and carries a real id, which is equally fine
 * because that screen takes an id.
 */
export function notificationTarget(
  link: string | undefined,
): NotificationTarget | null {
  if (!link) {
    return null;
  }

  // Tolerates a full URL as well as a path; the fragment never routes.
  const written = link.trim().replace(/^https?:\/\/[^/]+/i, '').split('#')[0];
  const queryAt = written.indexOf('?');
  if (queryAt >= 0) {
    return panelRouteTarget(
      written.slice(0, queryAt),
      written.slice(queryAt + 1),
    );
  }

  const path = written.replace(/\/+$/, '');
  const [, section, ...rest] = path.split('/');
  const identifier = decodeId(rest.join('/')).trim();

  if (!section) {
    return null;
  }
  if (!identifier) {
    return listTarget(section);
  }

  switch (section) {
    case 'trips':
      return { screen: 'TripDetails', params: { tripId: identifier } };

    case 'bookings':
      return { screen: 'BookingReview', params: { bookingId: identifier } };

    case 'vehicles':
      return { screen: 'VehicleDetails', params: { vehicleId: identifier } };

    case 'drivers':
      return { screen: 'DriverDetails', params: { driverId: identifier } };

    case 'customers':
      return { screen: 'CustomerDetails', params: { customerId: identifier } };

    /*
     * Live tracking names the trip it follows. The web shows it on the trip
     * page; the phone has the live map as a screen of its own, so it opens
     * that — the thing the notification is about — directly.
     */
    case 'track':
      return { screen: 'LiveTripTrack', params: { tripId: identifier } };

    /* A proof-of-delivery link names the trip it belongs to. */
    case 'pod':
      return { screen: 'PodViewer', params: { tripId: identifier } };

    /* A customer changed their vehicle request — open it to quote again. */
    case 'vehicle-requests':
      return {
        screen: 'VehicleRequestDetails',
        params: { requestId: identifier },
      };

    /*
     * Anything else is a shape this app has no screen for. Leaving the row as
     * text beats guessing.
     */
    default:
      return null;
  }
}
