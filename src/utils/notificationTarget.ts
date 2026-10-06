import type { RootStackParamList } from '@navigation/types';

/**
 * Where a notification leads, worked out from the path the server sent.
 *
 * The office writes these as web paths — `/trips/SMT42` — because the same row
 * is read by the admin panel in a browser. The app cannot follow a URL, so the
 * path is translated into a screen and its parameters here.
 *
 * Kept out of the screen because this is the part that can be wrong in ways a
 * render cannot show: a path shape nobody anticipated should quietly not
 * navigate, never crash the list it was drawn in.
 */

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
  | { screen: 'PodViewer'; params: RootStackParamList['PodViewer'] }
  | {
      screen: 'VehicleRequestDetails';
      params: RootStackParamList['VehicleRequestDetails'];
    }
  /* Bare lists — `/trips` (a trip alert with no one trip to name) and `/admins`. */
  | { screen: 'Trips'; params: undefined }
  | { screen: 'Staff'; params: undefined }
  /* `/sign-in-codes` — the codes texted to customers, drivers and admins. */
  | { screen: 'SignInCodes'; params: undefined };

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

  // Tolerates a full URL as well as a path, and a trailing slash from either.
  const path = link.replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '');
  const [, section, ...rest] = path.split('/');
  const identifier = rest.join('/');

  if (!identifier) {
    /*
     * A bare section is a list, not a record. Two are written by the server
     * and lead somewhere here, as they do in the web panel: `/trips` (a trip
     * emergency, a halt logged, a replacement lorry — the trips list) and
     * `/admins` (another admin asked for a sign-in code — Admins & access). Any other bare
     * path stays as text.
     */
    switch (section) {
      case 'trips':
        return { screen: 'Trips', params: undefined };
      case 'admins':
        return { screen: 'Staff', params: undefined };
      case 'sign-in-codes':
        return { screen: 'SignInCodes', params: undefined };
      default:
        return null;
    }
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

    /* Live tracking names the trip it follows. */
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
