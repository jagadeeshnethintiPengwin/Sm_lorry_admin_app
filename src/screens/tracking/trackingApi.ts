import { API_ORIGIN, apiClient } from '@services/api.client';

import type { TrackerTrail, TrackersResponse, TrailsResponse } from './types';
import { parseUnitId } from './units';

/**
 * Where a unit's own reads live: `vehicles/trackers/<PLATE>` for a WheelsEye
 * box, `vehicles/trackers/phone/<driverId>` for a driver's phone. A bare plate
 * (not a unit id) is a box, as before phones were units.
 */
export function unitApiBase(unitIdOrPlate: string): string {
  const unit = parseUnitId(unitIdOrPlate);
  if (unit?.kind === 'phone') {
    return `/vehicles/trackers/phone/${encodeURIComponent(unit.key)}`;
  }
  return `/vehicles/trackers/${encodeURIComponent(unit ? unit.key : unitIdOrPlate)}`;
}

/**
 * The GPS-unit reads behind the "GPS units" and "Replay" views.
 *
 * The same endpoints the web panel's Live Tracking uses, so both surfaces show
 * the same boxes, the same trails and the same readings. Kept beside the
 * screens that are their only callers.
 */
export const trackingApi = {
  /**
   * Every unit on the account, matched to the fleet — with `phones`, the
   * drivers' phones too, each a unit of its own (`kind: 'phone'`). A server
   * that predates phone units ignores the flag and lists the boxes alone.
   */
  trackers: async (options?: { phones?: boolean }): Promise<TrackersResponse> => {
    const { data } = await apiClient.get<TrackersResponse>(
      '/vehicles/trackers',
      options?.phones ? { params: { phones: 1 } } : undefined,
    );
    return data;
  },

  /**
   * One unit's day: path, stops and distance. `unit` is a unit id
   * (`tracker:<PLATE>` / `phone:<driverId>`) or a bare plate; `day` is IST
   * `YYYY-MM-DD`.
   */
  trail: async (unit: string, day: string): Promise<TrackerTrail> => {
    const { data } = await apiClient.get<TrackerTrail>(`${unitApiBase(unit)}/trail`, {
      params: { day },
    });
    return data;
  },

  /**
   * Every unit's recorded path over a window, for the replay. `params` is
   * `trailsParams(...)` from `./replayWindows`: `{ minutes }` for the last N
   * minutes, `{ from, to }` for a day or a picked range, with
   * `unitTrailsParams(...)` from `./units` — `phones=1` for every unit, or
   * one unit alone (a box by `registration`, a phone by its unit id). A refused range throws with the server's message
   * ("Pick a range of 7 days or less").
   */
  trails: async (params: Record<string, string>): Promise<TrailsResponse> => {
    const { data } = await apiClient.get<TrailsResponse>(
      '/vehicles/trackers/trails',
      { params },
    );
    return data;
  },

  /**
   * The area at a coordinate — "Gajuwaka, Visakhapatnam, Andhra Pradesh".
   *
   * The shared root route (`/places/reverse`, not under `/admin/v1`) the web
   * panel names its lorries with; the server holds the mapping key. Best
   * effort: any failure is `null`, never an error on the map.
   */
  area: async (lat: number, lng: number): Promise<string | null> => {
    try {
      const { data } = await apiClient.get<{
        place?: { summary?: string; place?: string; address?: string } | null;
      }>(`${API_ORIGIN}/places/reverse`, { params: { lat, lng } });
      return (
        data.place?.summary ?? data.place?.place ?? data.place?.address ?? null
      );
    } catch {
      return null;
    }
  },
};
