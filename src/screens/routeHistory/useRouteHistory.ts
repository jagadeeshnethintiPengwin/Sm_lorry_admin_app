import { useCallback, useEffect, useRef, useState } from 'react';

import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { routeHistoryService } from '@services/routeHistory.service';
import {
  ROUTE_HISTORY_REFRESH_MS,
  isRouteHistoryMissing,
  readRouteHistory,
  type RouteHistory,
} from '@utils/routeHistory';

/**
 * Whose route history: a trip's, one GPS unit's day, or one driver's day
 * (their phone's fixes and all) — days are IST `YYYY-MM-DD`.
 */
export type RouteHistorySubject =
  | { kind: 'trip'; tripId: string }
  | { kind: 'unit'; registration: string; day: string }
  /** A driver's phone as a GPS unit — `vehicles/trackers/phone/:driverId/route-history`. */
  | { kind: 'phone'; driverId: string; day: string }
  | { kind: 'driver'; driverId: string; day: string };

/** What loaded data is keyed by — a new trip or day reads as "loading" by itself. */
export const subjectKey = (subject: RouteHistorySubject): string =>
  subject.kind === 'trip'
    ? `trip:${subject.tripId}`
    : subject.kind === 'driver'
      ? `driver:${subject.driverId}:${subject.day}`
      : subject.kind === 'phone'
        ? `phone:${subject.driverId}:${subject.day}`
        : `unit:${subject.registration}:${subject.day}`;

/** Read a history only while there is a subject; null reads nothing. */
const keyOf = (subject: RouteHistorySubject | null): string | null =>
  subject ? subjectKey(subject) : null;

type Read = {
  key: string;
  history: RouteHistory | null;
  error: string | null;
  /** The server has no route history yet (an older server's 404). */
  missing: boolean;
};

export type RouteHistoryState = {
  history: RouteHistory | null;
  /** Nothing read yet for this subject. */
  loading: boolean;
  /** Why the last read failed — kept beside the history a failed refresh leaves up. */
  error: string | null;
  missing: boolean;
  refreshing: boolean;
  /** Pull-to-refresh: re-read, keeping what is on screen. */
  refresh: () => Promise<void>;
  /** After a failure: back to "loading", and read again. */
  retry: () => void;
};

const UNREADABLE =
  'The server answered with something this app does not understand. Try again in a moment.';

/**
 * A route history, read when its subject changes and — while it is still
 * running (`live`) — once a minute, only while the screen is focused and the
 * app is in front (`useFocusedInterval`). A re-read replaces the data in
 * place, so the picked stop and the list's scroll stay where they were; a
 * failed one keeps what is already on screen. An answer for a subject the
 * screen has already left is dropped.
 *
 * A null subject reads nothing and reports not loading — the live map passes
 * one only while a trip or unit is picked, its history open and its view on
 * show. The last answer is kept, so coming back to the same subject shows it
 * at once while it is re-read.
 */
export function useRouteHistory(subject: RouteHistorySubject | null): RouteHistoryState {
  const key = keyOf(subject);
  const subjectRef = useRef(subject);
  subjectRef.current = subject;
  const wanted = useRef(key);
  wanted.current = key;

  const [read, setRead] = useState<Read | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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
    const asked = subjectKey(asking);
    try {
      const raw =
        asking.kind === 'trip'
          ? await routeHistoryService.trip(asking.tripId)
          : asking.kind === 'driver'
            ? await routeHistoryService.driver(asking.driverId, asking.day)
            : asking.kind === 'phone'
              ? await routeHistoryService.phone(asking.driverId, asking.day)
              : await routeHistoryService.unit(asking.registration, asking.day);
      if (!alive.current || wanted.current !== asked) {
        return;
      }
      const history = readRouteHistory(raw);
      setRead(prev =>
        history
          ? { key: asked, history, error: null, missing: false }
          : {
              key: asked,
              history: prev?.key === asked ? prev.history : null,
              error: UNREADABLE,
              missing: false,
            },
      );
    } catch (error) {
      if (!alive.current || wanted.current !== asked) {
        return;
      }
      if (isRouteHistoryMissing(error)) {
        setRead({ key: asked, history: null, error: null, missing: true });
        return;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not load the route history';
      // A failed re-read keeps the history already on screen.
      setRead(prev => ({
        key: asked,
        history: prev?.key === asked ? prev.history : null,
        error: message,
        missing: false,
      }));
    }
  }, []);

  useEffect(() => {
    load();
  }, [key, load]);

  const current = key !== null && read?.key === key ? read : null;
  const liveRef = useRef(false);
  liveRef.current = Boolean(current?.history?.live);
  useFocusedInterval(() => {
    if (liveRef.current) {
      load();
    }
  }, ROUTE_HISTORY_REFRESH_MS);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    if (alive.current) {
      setRefreshing(false);
    }
  }, [load]);

  const retry = useCallback(() => {
    setRead(prev => (prev?.key === wanted.current ? null : prev));
    load();
  }, [load]);

  return {
    history: current?.history ?? null,
    loading: key !== null && !current,
    error: current?.error ?? null,
    missing: Boolean(current?.missing),
    refreshing,
    refresh,
    retry,
  };
}
