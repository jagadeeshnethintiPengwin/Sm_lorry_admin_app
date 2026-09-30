import { API_ORIGIN, apiClient } from '@services/api.client';

import type { TrackerTrail, TrackersResponse, TrailsResponse } from './types';

/**
 * The GPS-unit reads behind the "GPS units" and "Replay" views.
 *
 * The same endpoints the web panel's Live Tracking uses, so both surfaces show
 * the same boxes, the same trails and the same readings. Kept beside the
 * screens that are their only callers.
 */
export const trackingApi = {
  /** Every unit on the account, matched to the fleet. */
  trackers: async (): Promise<TrackersResponse> => {
    const { data } = await apiClient.get<TrackersResponse>('/vehicles/trackers');
    return data;
  },

  /** One unit's day: path, stops and distance. `day` is IST `YYYY-MM-DD`. */
  trail: async (registration: string, day: string): Promise<TrackerTrail> => {
    const { data } = await apiClient.get<TrackerTrail>(
      `/vehicles/trackers/${encodeURIComponent(registration)}/trail`,
      { params: { day } },
    );
    return data;
  },

  /**
   * Every unit's recorded path over a window, for the replay. `params` is
   * `trailsParams(...)` from `./replayWindows`: `{ minutes }` for the last N
   * minutes, `{ from, to }` for a day or a picked range, and `registration`
   * for one lorry alone. A refused range throws with the server's message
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
