import { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import type { LatLng } from '@components/common/TripMap';
import { directionsService } from '@services/directions.service';

import { trackingApi } from './trackingApi';

/**
 * Small data hooks the tracking views share.
 */

/*
 * Area names, cached for the session by rounded position (~100 m), so picking a
 * lorry again reads its area instantly and one that has crept forward a few
 * metres does not spend another lookup. `null` = looked up, nothing there.
 */
const areaCache = new Map<string, string | null>();

/**
 * The area a point is in — "Gajuwaka, Visakhapatnam, Andhra Pradesh".
 *
 * `undefined` while it is being looked up, `null` when there is no name (or
 * mapping is not configured), otherwise the name. The web panel's "Current
 * area", from the same `/places/reverse`.
 */
export function useAreaName(
  position: { lat: number; lng: number } | null | undefined,
): string | null | undefined {
  const key = position
    ? `${position.lat.toFixed(3)},${position.lng.toFixed(3)}`
    : null;
  const [, setVersion] = useState(0);

  useEffect(() => {
    if (!key || areaCache.has(key)) {
      return;
    }
    let alive = true;
    const [lat, lng] = key.split(',').map(Number);
    trackingApi.area(lat, lng).then(name => {
      areaCache.set(key, name);
      if (alive) {
        setVersion(v => v + 1);
      }
    });
    return () => {
      alive = false;
    };
  }, [key]);

  if (!key) {
    return null;
  }
  return areaCache.has(key) ? areaCache.get(key) : undefined;
}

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
