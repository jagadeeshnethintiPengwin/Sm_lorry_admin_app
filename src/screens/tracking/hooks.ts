import { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import type { LatLng } from '@components/common/TripMap';
import { directionsService } from '@services/directions.service';
import { tripService, type Halt } from '@services/fleet.service';
import { distanceOf, type TripDistance } from '@utils/distance';
import {
  readRouteProgress,
  sameProgress,
  type RouteProgress,
} from '@utils/routeSplit';


/**
 * Small data hooks the tracking views share.
 */

/*
 * Area names live in `./areaNames` (a light module the stop card shares);
 * re-exported here, where the views have always found it.
 */
export { useAreaName, useAreaNames, areaKey } from './areaNames';

/* The planned road for a trip, fetched once per trip for the session. */
const roadCache = new Map<string, LatLng[] | null>();

/**
 * The road between a trip's pickup and drop, for the planned route line.
 *
 * The real carriageway from `/directions` when routing answers; the straight
 * line between the two ends when it does not — a worse picture, but a true
 * one about where the leg starts and ends.
 */
export function useRoadPath(
  key: string | null,
  pickup: LatLng | null,
  drop: LatLng | null,
): LatLng[] | null {
  const [, setVersion] = useState(0);
  const ends =
    pickup && drop
      ? `${pickup.latitude},${pickup.longitude}|${drop.latitude},${drop.longitude}`
      : null;
  const cacheKey = key && ends ? `${key}|${ends}` : null;

  useEffect(() => {
    if (!cacheKey || roadCache.has(cacheKey) || !ends) {
      return;
    }
    let alive = true;
    const [a, b] = ends.split('|').map(pair => {
      const [latitude, longitude] = pair.split(',').map(Number);
      return { latitude, longitude };
    });
    directionsService
      .road(a, b)
      .then(road => {
        roadCache.set(cacheKey, road?.path?.length ? road.path : null);
      })
      .catch(() => {
        roadCache.set(cacheKey, null);
      })
      .finally(() => {
        if (alive) {
          setVersion(v => v + 1);
        }
      });
    return () => {
      alive = false;
    };
  }, [cacheKey, ends]);

  if (!cacheKey || !pickup || !drop) {
    return null;
  }
  return roadCache.get(cacheKey) ?? [pickup, drop];
}

/** One trip's place along its planned road, its distance summary and its halts. */
export type TripTrackingSnapshot = {
  progress: RouteProgress | null;
  distance: TripDistance | null;
  /**
   * Where the lorry sat still too long, oldest first — numbered on the map
   * and in the halt strip in this order. The web panel reads them from the
   * same tracking read, no second request.
   */
  halts: Halt[];
};

const NO_HALTS: Halt[] = [];
const NO_TRACKING: TripTrackingSnapshot = { progress: null, distance: null, halts: NO_HALTS };

/** A read's halts, oldest first; anything that is not a list reads as none. */
export function readHalts(raw: unknown): Halt[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return NO_HALTS;
  }
  return raw
    .filter(
      (h): h is Halt =>
        typeof h === 'object' &&
        h !== null &&
        Number.isFinite((h as Halt).lat) &&
        Number.isFinite((h as Halt).lng) &&
        typeof (h as Halt).startedAt === 'string',
    )
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

const sameHalts = (a: Halt[], b: Halt[]) =>
  a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b));

const sameDistance = (a: TripDistance | null, b: TripDistance | null) =>
  a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/**
 * Where one trip's lorry is along its planned road — its covered / remaining
 * / total, and its halts — re-read on a timer.
 *
 * The live board and the GPS-unit list carry no route marker, so the fleet
 * map reads the picked trip's own tracking for it: one small extra read, only
 * for the one trip picked out, only while its view is on show (`tripId` null
 * stops it). A failed read keeps the last answer — the view reports its own
 * failures — and an unchanged one keeps the same object, so nothing redraws.
 */
export function useTripTracking(
  tripId: string | null,
  intervalMs: number,
): TripTrackingSnapshot {
  const [held, setHeld] = useState<(TripTrackingSnapshot & { id: string }) | null>(null);

  useEffect(() => {
    if (!tripId) {
      return;
    }
    let alive = true;
    let busy = false;
    const read = () => {
      // One read at a time — a slow one must not stack under the next tick.
      if (busy) {
        return;
      }
      busy = true;
      tripService
        .tracking(tripId)
        .then(tracking => {
          if (!alive) {
            return;
          }
          const progress = readRouteProgress(tracking?.routeProgress);
          const distance = tracking ? distanceOf(tracking) : null;
          const halts = readHalts(tracking?.halts);
          setHeld(prev =>
            prev &&
            prev.id === tripId &&
            sameProgress(prev.progress, progress) &&
            sameDistance(prev.distance, distance) &&
            sameHalts(prev.halts, halts)
              ? prev
              : { id: tripId, progress, distance, halts },
          );
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    };
    read();
    const timer = setInterval(read, intervalMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [tripId, intervalMs]);

  return held && held.id === tripId ? held : NO_TRACKING;
}

/**
 * Whether "my location" can be shown — without ever asking for it here.
 *
 * Only Android can check a location permission without prompting, and only
 * if the app declares one. iOS has no way to ask "is it granted?" without a
 * permissions library, and showing the user's position there raises the
 * system prompt — so on iOS the control stays hidden rather than nagging an
 * office user on a screen that is about lorries.
 */
export function useLocationAllowed(): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    let alive = true;
    Promise.all([
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION),
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION),
    ])
      .then(([fine, coarse]) => {
        if (alive) {
          setAllowed(fine || coarse);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return allowed;
}
