import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { tripService } from '@services/fleet.service';
import {
  readRoute,
  readRouteProgress,
  sameProgress,
  splitRoute,
  type PlannedRoute,
  type RouteProgress,
  type RouteSplit,
} from '@utils/routeSplit';

/**
 * A trip's planned road, fetched once per trip for the session.
 *
 * `GET /trips/:id/route` sends the whole polyline; every tracking read after
 * that carries only the small `routeProgress` marker, so the road is read once
 * and kept here — not re-sent on each 3-second poll. It is read again only when
 * a marker names a different `version` (the trip's road was recomputed).
 *
 * Shared across screens: Trip Details, Track Live and the fleet map all draw
 * the same road for the same trip, so opening one after another reads it once.
 */

/** Settled reads: the road, or null for a trip that has none. */
const routes = new Map<string, PlannedRoute | null>();
/** Trips whose read failed — drawn the old way, retried on the next mount. */
const failed = new Set<string>();
const inFlight = new Set<string>();
/** `trip|version` pairs already re-read for, so a mismatch cannot loop. */
const retried = new Set<string>();

let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getRevision = () => revision;
const settle = () => {
  revision += 1;
  listeners.forEach(listener => listener());
};

function load(tripId: string): void {
  if (inFlight.has(tripId)) {
    return;
  }
  inFlight.add(tripId);
  tripService
    .route(tripId)
    .then(answer => {
      routes.set(tripId, readRoute(answer));
      failed.delete(tripId);
    })
    .catch(() => {
      // Not cached as "no route": a dropped connection should not cost the
      // trip its two-colour road for the rest of the session.
      failed.add(tripId);
    })
    .finally(() => {
      inFlight.delete(tripId);
      settle();
    });
}

/**
 * The planned road for a trip.
 *
 * `undefined` while it is first being read, `null` when the trip has no road
 * (or the read failed) — the caller then keeps its previous route drawing —
 * otherwise the decoded road. `version` is the latest marker's; when it names
 * a road other than the one held, the road is read again (once per version).
 */
export function useTripRoute(
  tripId: string | null | undefined,
  version?: string | null,
): PlannedRoute | null | undefined {
  // Re-render whenever any read settles; the value itself is read below.
  useSyncExternalStore(subscribe, getRevision, getRevision);

  useEffect(() => {
    if (!tripId) {
      return;
    }
    const held = routes.get(tripId);
    if (held === undefined) {
      load(tripId);
      return;
    }
    const stale = Boolean(version) && (held === null || held.version !== version);
    const key = `${tripId}|${version}`;
    if (stale && !retried.has(key)) {
      retried.add(key);
      load(tripId);
    }
  }, [tripId, version]);

  if (!tripId) {
    return null;
  }
  const held = routes.get(tripId);
  if (held !== undefined) {
    return held;
  }
  return failed.has(tripId) ? null : undefined;
}

/**
 * The route marker from the first source that carries one, kept as the same
 * object while it says the same thing — each poll hands back a fresh copy, and
 * the split (and the three polylines under it) should only redraw when the
 * lorry has actually moved along the road.
 */
export function useRouteProgress(...sources: unknown[]): RouteProgress | null {
  let next: RouteProgress | null = null;
  for (const source of sources) {
    next = readRouteProgress(source);
    if (next) {
      break;
    }
  }
  const held = useRef<RouteProgress | null>(next);
  if (!sameProgress(held.current, next)) {
    held.current = next;
  }
  return held.current;
}

/**
 * Everything a map needs for the two-colour road: the planned road cut at the
 * trip's progress, or `null` when there is no planned road to draw (the map
 * then keeps its previous route behaviour) and `undefined` while it is still
 * being read.
 */
export function useRouteSplit(
  tripId: string | null | undefined,
  ...progressSources: unknown[]
): { split: RouteSplit | null | undefined; progress: RouteProgress | null } {
  const progress = useRouteProgress(...progressSources);
  const route = useTripRoute(tripId, progress?.version);
  const split = useMemo(
    () => (route === undefined ? undefined : splitRoute(route, progress)),
    [route, progress],
  );
  return { split, progress };
}
