import { AppState } from 'react-native';

import { alertsService } from './alerts.service';
import { onLiveNotification } from './realtime';
import { reportService } from './report.service';
import { session } from './storage';
import { createOfficeWatch } from '@utils/officeWatchCore';

/**
 * The app's single background poller — see `createOfficeWatch` for why there is
 * only one and why it stops in the background.
 *
 * Started once by the separation alarm, which is mounted above the navigator
 * for the life of the app; the tab bar's pending-bookings badge reads the same
 * state rather than asking the server on a timer of its own.
 */
export const officeWatch = createOfficeWatch({
  fetchSeparations: () => alertsService.separations(),
  /*
   * The pending count comes from `/reports/dashboard`, the source the web
   * panel's sidebar badge reads — so the two badges cannot disagree.
   */
  fetchPendingBookings: async () =>
    (await reportService.dashboard()).pendingBookings,
  hasSession: () => Boolean(session.getToken()),
  isAppActive: () => AppState.currentState === 'active',
  onAppActive: listener => {
    const subscription = AppState.addEventListener('change', next =>
      listener(next === 'active'),
    );
    return () => subscription.remove();
  },
  onNotification: listener => onLiveNotification(() => listener()),
});
