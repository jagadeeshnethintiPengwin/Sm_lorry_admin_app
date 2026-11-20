import { useCallback, useEffect, useRef, useState } from 'react';

import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { signalsService } from '@services/signals.service';
import { SIGNALS_REFRESH_MS, readSignals, type Signals } from '@utils/gpsSignals';
import { isRouteHistoryMissing } from '@utils/routeHistory';

/** Whose signals: one driver's India-time day (`YYYY-MM-DD`), or one trip's window. */
export type GpsSignalsSubject =
  | { kind: 'driver'; driverId: string; day: string }
  | { kind: 'trip'; tripId: string };

/** What a read is keyed by — a new driver, day or trip reads as "loading" by itself. */
export const signalsKey = (subject: GpsSignalsSubject): string =>
  subject.kind === 'driver'
    ? `driver:${subject.driverId}:${subject.day}`
    : `trip:${subject.tripId}`;

type Read = {
  key: string;
  signals: Signals | null;
  error: string | null;
  /** The server has no signals read yet (an older server's `404 Cannot GET`). */
  missing: boolean;
};

export type GpsSignalsState = {
  signals: Signals | null;
  /** Nothing read yet for this subject. */
  loading: boolean;
  /** Why the last read failed — beside the signals a failed re-read leaves up. */
  error: string | null;
  missing: boolean;
  /** After a failure: back to "loading", and read again. */
  retry: () => void;
};

const UNREADABLE = 'The server answered with something this app does not understand.';

/**
 * A driver's day or a trip's window of GPS signals (`drivers/:id/signals?date=`,
 * `trips/:id/signals`) — the web panel's `useGpsSignals`. Read when the
 * subject changes and every `refreshMs` while the screen is focused and the
 * app in front (`useFocusedInterval`): the newest signal is the point, so it
 * must not sit stale.
 *
 * A failed re-read keeps what is on screen. A server that predates the read
 * answers `404 Cannot GET …` — that is `missing` ("not on this server yet"),
 * not an error. An answer for a subject already left is dropped. A null
 * subject reads nothing.
 */
export function useGpsSignals(
  subject: GpsSignalsSubject | null,
  refreshMs: number = SIGNALS_REFRESH_MS,
): GpsSignalsState {
  const key = subject ? signalsKey(subject) : null;
  const subjectRef = useRef(subject);
  subjectRef.current = subject;
  const wanted = useRef(key);
  wanted.current = key;

  const [read, setRead] = useState<Read | null>(null);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const asking = subjectRef.current;
    if (!asking) {
      return;
    }
    const asked = signalsKey(asking);
    try {
      const raw =
        asking.kind === 'driver'
          ? await signalsService.driver(asking.driverId, asking.day)
          : await signalsService.trip(asking.tripId);
      if (!alive.current || wanted.current !== asked) {
        return;
      }
      const signals = readSignals(raw, Date.now());
      setRead(prev =>
        signals
          ? { key: asked, signals, error: null, missing: false }
          : {
              key: asked,
              signals: prev?.key === asked ? prev.signals : null,
              error: UNREADABLE,
              missing: false,
            },
      );
    } catch (error) {
      if (!alive.current || wanted.current !== asked) {
        return;
      }
      if (isRouteHistoryMissing(error)) {
        setRead({ key: asked, signals: null, error: null, missing: true });
        return;
      }
      const message =
        error instanceof Error && error.message ? error.message : 'Could not read the GPS signals';
      // A failed re-read keeps the signals already on screen.
      setRead(prev => ({
        key: asked,
        signals: prev?.key === asked ? prev.signals : null,
        error: message,
        missing: false,
      }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [key, load]);

  // A server without the read is not asked again every minute.
  const current = key !== null && read?.key === key ? read : null;
  const missingRef = useRef(false);
  missingRef.current = Boolean(current?.missing);
  useFocusedInterval(() => {
    if (wanted.current !== null && !missingRef.current) {
      load();
    }
  }, refreshMs);

  const retry = useCallback(() => {
    setRead(prev => (prev?.key === wanted.current ? null : prev));
    load();
  }, [load]);

  return {
    signals: current?.signals ?? null,
    loading: key !== null && !current,
    error: current?.error ?? null,
    missing: Boolean(current?.missing),
    retry,
  };
}

/** A clock for "2 min ago" — ticks every `ms`, so the ages count up on their own. */
export function useNow(ms: number = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
