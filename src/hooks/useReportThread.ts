import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { tripService } from '@services/fleet.service';
import { onLiveNotification } from '@services/realtime';
import {
  THREAD_REFRESH_MS,
  isReportNotification,
  type ReportThread,
} from '@utils/reportReplies';

/**
 * The conversation on a trip's delivery report, kept current while the trip
 * screen is open.
 *
 * Read once when the trip is known and confirmed, then again every minute
 * while the screen is focused, whenever the app comes back to the foreground,
 * and at once when a live "Customer replied on their delivery report"
 * notification for this trip arrives — so a customer's answer shows up
 * without anyone pulling to refresh.
 *
 * `send` and `setResolved` hand back the server's thread and it replaces the
 * one on screen; a background read still in flight is ignored when it lands,
 * so it cannot put back the thread from before the reply.
 */
export type ReportThreadState = {
  thread: ReportThread | null;
  /** The first read, with nothing on screen yet. */
  loading: boolean;
  /** Why the thread could not be read — only while there is none to show. */
  error: string | null;
  reload: () => void;
  send: (message: string, resolve: boolean) => Promise<ReportThread>;
  setResolved: (resolved: boolean) => Promise<ReportThread>;
};

export function useReportThread(
  /** The trip's id (not its reference — live notifications link by id). */
  tripId: string | null,
  /** Whether there is a conversation to read — the customer has confirmed. */
  enabled: boolean,
  /** The screen is on show; the minute poll runs only then. */
  focused: boolean,
): ReportThreadState {
  const [thread, setThread] = useState<ReportThread | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /* Every read or write takes a number; only the newest may set the thread. */
  const seq = useRef(0);
  const hasThread = useRef(false);
  hasThread.current = thread !== null;

  const load = useCallback(
    async (quiet: boolean) => {
      if (!tripId) {
        return;
      }
      const mine = ++seq.current;
      if (!quiet) {
        setLoading(true);
      }
      try {
        const next = await tripService.reportThread(tripId);
        if (alive.current && mine === seq.current) {
          setThread(next);
          setError(null);
        }
      } catch (caught) {
        // A background read that fails keeps the thread already on screen.
        if (
          alive.current &&
          mine === seq.current &&
          (!quiet || !hasThread.current)
        ) {
          setError(
            caught instanceof Error
              ? caught.message
              : 'Could not load the replies',
          );
        }
      } finally {
        if (alive.current && !quiet) {
          setLoading(false);
        }
      }
    },
    [tripId],
  );

  // First read — and a fresh one if the trip or its confirmation changes.
  useEffect(() => {
    setThread(null);
    setError(null);
    if (tripId && enabled) {
      load(false);
    }
  }, [tripId, enabled, load]);

  // Every minute while the screen is on show.
  useEffect(() => {
    if (!tripId || !enabled || !focused) {
      return;
    }
    const timer = setInterval(() => load(true), THREAD_REFRESH_MS);
    return () => clearInterval(timer);
  }, [tripId, enabled, focused, load]);

  // Back from the background — the customer may have answered meanwhile.
  useEffect(() => {
    if (!tripId || !enabled || !focused) {
      return;
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        load(true);
      }
    });
    return () => subscription.remove();
  }, [tripId, enabled, focused, load]);

  // The customer answered — the office's notification says so, at once.
  useEffect(() => {
    if (!tripId || !enabled) {
      return;
    }
    return onLiveNotification(notification => {
      if (isReportNotification(notification, tripId)) {
        load(true);
      }
    });
  }, [tripId, enabled, load]);

  const reload = useCallback(() => {
    load(false);
  }, [load]);

  const send = useCallback(
    async (message: string, resolve: boolean) => {
      if (!tripId) {
        throw new Error('The trip is still loading');
      }
      const next = await tripService.replyToReport(tripId, message, resolve);
      if (alive.current) {
        // The server's answer wins: any read still in flight is now stale.
        seq.current += 1;
        setThread(next);
        setError(null);
      }
      return next;
    },
    [tripId],
  );

  const setResolved = useCallback(
    async (resolved: boolean) => {
      if (!tripId) {
        throw new Error('The trip is still loading');
      }
      const next = await tripService.setReportResolved(tripId, resolved);
      if (alive.current) {
        // The server's answer wins: any read still in flight is now stale.
        seq.current += 1;
        setThread(next);
        setError(null);
      }
      return next;
    },
    [tripId],
  );

  return { thread, loading, error, reload, send, setResolved };
}
