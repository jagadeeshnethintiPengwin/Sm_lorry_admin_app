import { apiClient } from './api.client';

/**
 * The GPS-signal reads — every fix, heartbeat and five-minute gap a driver's
 * phone sent on one India-time day, or across one trip's window. Answers come
 * back as sent; `readSignals` (`@utils/gpsSignals`) reads them.
 *
 * A server that predates the reads answers `404 Cannot GET …`, which
 * `isRouteHistoryMissing` (`@utils/routeHistory`) recognises — the panel then
 * says the server does not offer signals yet rather than showing an error.
 */
export const signalsService = {
  /** `GET drivers/:id/signals?date=` — `date` is IST `YYYY-MM-DD`. */
  driver: async (driverId: string, date: string): Promise<unknown> => {
    const { data } = await apiClient.get<unknown>(
      `/drivers/${encodeURIComponent(driverId)}/signals`,
      { params: { date } },
    );
    return data;
  },

  /** `GET trips/:id/signals` — the trip's whole window. */
  trip: async (tripId: string): Promise<unknown> => {
    const { data } = await apiClient.get<unknown>(
      `/trips/${encodeURIComponent(tripId)}/signals`,
    );
    return data;
  },
};
