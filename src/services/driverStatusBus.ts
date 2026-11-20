import type { DriverAppStatus } from '@utils/driverStatus';

/**
 * Where the driver apps' live status (`driver-status`) is handed from the
 * socket to the screens.
 *
 * Kept apart from `realtime.ts` on purpose: a screen that listens should not
 * pull the socket, the API client and the native storage in with it. The
 * socket publishes here, and asks the office's `fleet` room for these pushes
 * whenever someone is listening — on every (re)connect, and the moment the
 * first screen subscribes while it is already connected.
 */
type Listener = (status: DriverAppStatus) => void;

const listeners = new Set<Listener>();
let join: (() => void) | null = null;

/** Subscribes to every pushed driver-app status; returns the unsubscribe. */
export function onDriverStatus(listener: Listener): () => void {
  listeners.add(listener);
  join?.();
  return () => {
    listeners.delete(listener);
  };
}

/** Hands one push to every listener; one listener's failure is its own. */
export function publishDriverStatus(status: DriverAppStatus): void {
  listeners.forEach(listener => {
    try {
      listener(status);
    } catch {
      // Deliberately swallowed — see above.
    }
  });
}

/** Whether any screen wants the pushes — the socket joins the fleet room if so. */
export const driverStatusWanted = (): boolean => listeners.size > 0;

/** The socket's way of joining the fleet room now (`null` once signed out). */
export function setFleetJoin(next: (() => void) | null): void {
  join = next;
}
