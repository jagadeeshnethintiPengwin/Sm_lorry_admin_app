import { createNavigationContainerRef } from '@react-navigation/native';

import type { RootStackParamList } from './types';
import {
  notificationTarget,
  type NotificationTarget,
} from '@utils/notificationTarget';

/**
 * A handle on the navigator for things that happen outside the tree.
 *
 * A notification tap is the case that needs it. When one arrives for a closed
 * app the tap *is* the launch, so there is no screen holding a `navigation`
 * prop to route from — the link has to be followed from the entry point, and
 * `useNavigation` cannot help there.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * A link that arrived before it could be followed — the app was still on
 * Splash or Sign in. Held, and followed the moment the signed-in app is up.
 */
let pendingLink: string | null = null;

/** The signed-in part of the app is on the root stack (not Splash / Sign in). */
const signedInAppShown = (): boolean =>
  navigationRef.getRootState()?.routes?.some(route => route.name === 'Tabs') ?? false;

/**
 * Follows a notification's link, if it leads anywhere this app can show.
 *
 * Everything is checked rather than assumed: the navigator may not be mounted
 * yet on a cold start, and a link shape nobody anticipated should quietly do
 * nothing rather than crash an app the operator just opened.
 *
 * Followed only once the signed-in app is showing. Every screen is registered
 * on the root stack from launch, so a tap that cold-started the app pushed the
 * trip over Splash — and Splash's `reset` to the dashboard a second later
 * wiped it, landing the operator on Home with the notification lost; signed
 * out, the trip opened over Sign in with no session to load it. Until `Tabs`
 * is up the link is held, and `followPendingNotificationLink` (called by the
 * container on every state change) opens it then. Answers true only when it
 * navigated now.
 */
export function openNotificationLink(link: string | null | undefined): boolean {
  const target = notificationTarget(link ?? undefined);
  if (!target) {
    return false;
  }
  if (!navigationRef.isReady() || !signedInAppShown()) {
    pendingLink = link ?? null;
    return false;
  }
  pendingLink = null;

  return followNotificationTarget(target);
}

/**
 * Opens a resolved notification target.
 *
 * Shared by a push tap and by every list that draws notifications, so a new
 * destination is wired once rather than in each screen's own switch — the
 * dashboard's recent alerts used to keep a copy that fell behind this one.
 *
 * Switched rather than spread, and not for style.
 *
 * `navigate(target.screen, target.params)` does not compile once more than
 * one destination is possible: spreading a union of pairs loses which
 * parameters belong to which screen, so the compiler sees "any of these
 * names with any of these params" and rejects it. The usual escape is a cast
 * — which is precisely the check worth keeping, since a wrong pairing here
 * is a crash on a screen reached only by tapping a notification, the path
 * least likely to be exercised in testing.
 *
 * Each branch narrows to one screen and its own parameters, so the pairing
 * stays checked. A new destination means a new case, and the compiler asks
 * for it.
 */
export function followNotificationTarget(target: NotificationTarget): boolean {
  if (!navigationRef.isReady()) {
    return false;
  }
  switch (target.screen) {
    case 'TripDetails':
      navigationRef.navigate('TripDetails', target.params);
      return true;
    case 'BookingReview':
      navigationRef.navigate('BookingReview', target.params);
      return true;
    case 'VehicleDetails':
      navigationRef.navigate('VehicleDetails', target.params);
      return true;
    case 'DriverDetails':
      navigationRef.navigate('DriverDetails', target.params);
      return true;
    case 'CustomerDetails':
      navigationRef.navigate('CustomerDetails', target.params);
      return true;
    case 'LiveTripTrack':
      navigationRef.navigate('LiveTripTrack', target.params);
      return true;
    case 'TripReplay':
      navigationRef.navigate('TripReplay', target.params);
      return true;
    case 'PodViewer':
      navigationRef.navigate('PodViewer', target.params);
      return true;
    case 'DocumentDetails':
      navigationRef.navigate('DocumentDetails', target.params);
      return true;
    case 'VehicleRequestDetails':
      navigationRef.navigate('VehicleRequestDetails', target.params);
      return true;
    case 'Tabs':
      navigationRef.navigate('Tabs', target.params);
      return true;
    case 'Trips':
      navigationRef.navigate('Trips');
      return true;
    case 'Customers':
      navigationRef.navigate('Customers');
      return true;
    case 'VehicleRequests':
      navigationRef.navigate('VehicleRequests');
      return true;
    case 'VehicleTypes':
      navigationRef.navigate('VehicleTypes');
      return true;
    case 'LiveFleetMap':
      navigationRef.navigate('LiveFleetMap');
      return true;
    case 'Documents':
      navigationRef.navigate('Documents');
      return true;
    case 'Notifications':
      navigationRef.navigate('Notifications');
      return true;
    case 'Reports':
      navigationRef.navigate('Reports');
      return true;
    case 'Staff':
      navigationRef.navigate('Staff');
      return true;
    case 'SignInCodes':
      navigationRef.navigate('SignInCodes');
      return true;
    default:
      return false;
  }
}

/**
 * Opens a held notification link once the signed-in app is showing — wired to
 * the container's `onReady` and `onStateChange`, so it runs as Splash or Sign
 * in hands over to the dashboard. Nothing held, or still signed out: nothing.
 */
export function followPendingNotificationLink(): void {
  if (pendingLink === null || !navigationRef.isReady() || !signedInAppShown()) {
    return;
  }
  const link = pendingLink;
  pendingLink = null;
  openNotificationLink(link);
}

/** What the sign-in form says when the server, not the operator, ended things. */
export const SESSION_ENDED_NOTICE = 'Your session ended — sign in again.';

/**
 * Where the operator was when their session ended — a root-stack screen with
 * its params, or a tab — kept so signing back in lands on it again.
 */
export type ResumeRoute = {
  name: string;
  params?: object;
  /** The tab it was on, when the screen was one of the bottom tabs. */
  tab?: string;
};

let resumeRoute: ResumeRoute | null = null;

/*
 * Screens that are about the session itself, not work to come back to: the
 * sign-out sheet, deleting the account, and anything on the sign-in stack.
 */
const NOT_RESUMABLE = new Set(['LogoutConfirm', 'DeleteAccount', 'Auth']);

/** The screen showing now, in the shape `takeResumeRoute` hands back. */
function whereTheOperatorIs(): ResumeRoute | null {
  const root = navigationRef.getRootState();
  const top = root?.routes?.[root.index ?? root.routes.length - 1];
  if (!top || NOT_RESUMABLE.has(top.name)) {
    return null;
  }
  if (top.name === 'Tabs') {
    const tabs = top.state;
    const tab = tabs?.routes?.[tabs.index ?? 0];
    // The dashboard is where signing in lands anyway.
    return tab && tab.name !== 'Home'
      ? { name: 'Tabs', tab: tab.name, params: tab.params as object | undefined }
      : null;
  }
  return { name: top.name, params: top.params as object | undefined };
}

/**
 * Back to sign-in, because the server ended the session.
 *
 * The web panel's `signOut(next)` — `/login?next=<page>` — on the phone: the
 * whole signed-in stack goes (`reset`, so the back gesture cannot walk into a
 * dashboard whose every request now 401s), the form says why in one line, and
 * the screen they were on is kept for `takeResumeRoute`, so signing in again
 * picks the work up where it stopped.
 *
 * Only from the signed-in app. On Splash or Sign in the session was never
 * shown as live, and Splash already routes a dead one to the form; resetting
 * under it would cut the launch short or wipe a half-typed password.
 * Answers whether it moved.
 */
export function returnToSignIn(): boolean {
  if (!navigationRef.isReady() || !signedInAppShown()) {
    return false;
  }
  resumeRoute = whereTheOperatorIs();
  navigationRef.reset({
    index: 0,
    routes: [
      {
        name: 'Auth',
        params: { screen: 'Login', params: { notice: SESSION_ENDED_NOTICE } },
      },
    ],
  });
  return true;
}

/**
 * The screen to reopen after signing back in, once — then forgotten, so a
 * later sign-in (a sign-out and back, another admin on this phone) starts on
 * the dashboard as usual.
 */
export function takeResumeRoute(): ResumeRoute | null {
  const route = resumeRoute;
  resumeRoute = null;
  return route;
}
