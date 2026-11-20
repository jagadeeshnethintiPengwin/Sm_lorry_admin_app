import { useEffect, useState } from 'react';

import { trackingApi } from './trackingApi';

/**
 * Area names for points on the map, looked up once per spot for the session.
 *
 * Cached by rounded position (~100 m), so picking a lorry or a stop again
 * reads its name instantly and one that has crept forward a few metres does
 * not spend another lookup. `null` = looked up, nothing there. The web
 * panel's "Current area" and its halt / stop names, from the same
 * `/places/reverse`.
 */
const areaCache = new Map<string, string | null>();
/** Lookups under way, so two screens asking for one spot share a request. */
const pending = new Map<string, Promise<string | null>>();

/** The cache's key for a point: ~100 m buckets. */
export const areaKey = (lat: number, lng: number): string =>
  `${lat.toFixed(3)},${lng.toFixed(3)}`;

/*
 * Only a real coordinate is looked up. The picked lorry's `location` comes
 * straight off the board, and a fix sent with a null lat or lng would throw
 * on `toFixed` here — inside a hook, which takes the whole map screen down.
 */
const hasSpot = (p: { lat: number; lng: number } | null | undefined): p is {
  lat: number;
  lng: number;
} => Boolean(p) && Number.isFinite(p!.lat) && Number.isFinite(p!.lng);

function lookUp(key: string): Promise<string | null> {
  const asked = pending.get(key);
  if (asked) {
    return asked;
  }
  const [lat, lng] = key.split(',').map(Number);
  const request = trackingApi
    .area(lat, lng)
    .catch(() => null)
    .then(name => {
      areaCache.set(key, name);
      pending.delete(key);
      return name;
    });
  pending.set(key, request);
  return request;
}

/**
 * The area a point is in — "Gajuwaka, Visakhapatnam, Andhra Pradesh".
 *
 * `undefined` while it is being looked up, `null` when there is no name (or
 * mapping is not configured, or no point), otherwise the name.
 */
export function useAreaName(
  position: { lat: number; lng: number } | null | undefined,
): string | null | undefined {
  const key = hasSpot(position) ? areaKey(position.lat, position.lng) : null;
  const [, setVersion] = useState(0);

  useEffect(() => {
    if (!key || areaCache.has(key)) {
      return;
    }
    let alive = true;
    lookUp(key).then(() => {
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

/** At most this many spots are named at once — a long trip need not cost a lookup per stop. */
export const MAX_AREA_LOOKUPS = 12;

/**
 * Names for several points at once — a trip's halts — keyed by `areaKey`.
 * Only the first `max` unnamed spots are looked up; the rest read as missing
 * (their coordinates stand in). Re-reads of the same spots cost nothing.
 */
export function useAreaNames(
  points: ReadonlyArray<{ lat: number; lng: number }>,
  max: number = MAX_AREA_LOOKUPS,
): Record<string, string | null> {
  const keys = [...new Set(points.filter(hasSpot).map(p => areaKey(p.lat, p.lng)))].slice(0, max);
  const wanted = keys.join('|');
  const [, setVersion] = useState(0);

  useEffect(() => {
    const missing = wanted ? wanted.split('|').filter(key => !areaCache.has(key)) : [];
    if (!missing.length) {
      return;
    }
    let alive = true;
    Promise.all(missing.map(lookUp)).then(() => {
      if (alive) {
        setVersion(v => v + 1);
      }
    });
    return () => {
      alive = false;
    };
  }, [wanted]);

  const names: Record<string, string | null> = {};
  for (const key of keys) {
    if (areaCache.has(key)) {
      names[key] = areaCache.get(key) ?? null;
    }
  }
  return names;
}
