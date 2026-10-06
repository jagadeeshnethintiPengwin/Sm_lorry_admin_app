import { apiClient } from './api.client';

/**
 * The two route-history reads — a trip's, and one GPS unit's day — the same
 * movement log the trip report prints and the web panel's Route History
 * shows. Answers come back as sent; `readRouteHistory` (`@utils/routeHistory`)
 * reads them, so a screen can tell "nothing recorded" from "unreadable".
 *
 * An older server has neither path and answers `404 Cannot GET …`, which
 * `isRouteHistoryMissing` turns into a calm "coming soon".
 */
export const routeHistoryService = {
  /** `GET trips/:id/route-history` — a trip id or reference. */
  trip: async (tripId: string): Promise<unknown> => {
    const { data } = await apiClient.get<unknown>(
      `/trips/${encodeURIComponent(tripId)}/route-history`,
    );
    return data;
  },

  /** `GET vehicles/trackers/:registration/route-history?day=` — `day` is IST `YYYY-MM-DD`. */
  unit: async (registration: string, day: string): Promise<unknown> => {
    const { data } = await apiClient.get<unknown>(
      `/vehicles/trackers/${encodeURIComponent(registration)}/route-history`,
      { params: { day } },
    );
    return data;
  },
};
