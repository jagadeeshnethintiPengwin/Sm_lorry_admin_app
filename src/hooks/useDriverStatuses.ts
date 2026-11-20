import { useEffect, useState } from 'react';

import { onDriverStatus } from '@services/driverStatusBus';
import { withPushedStatus, type LiveStatuses } from '@utils/driverStatus';

/**
 * Every `driver-status` pushed while the screen is on show, by driver — merged
 * into a row with `freshestStatus`, so a push beats an older poll and a newer
 * poll beats an older push (the web panel's `useDriverStatuses`). Empty until
 * the first push, and always on a server that does not push yet: the rows'
 * own `appStatus` then stands.
 */
export function useDriverStatuses(enabled = true): LiveStatuses {
  const [live, setLive] = useState<LiveStatuses>({});
  useEffect(() => {
    if (!enabled) {
      return;
    }
    return onDriverStatus(status => setLive(current => withPushedStatus(current, status)));
  }, [enabled]);
  return live;
}
