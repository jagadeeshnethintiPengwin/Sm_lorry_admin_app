import { API_ORIGIN, apiClient } from './api.client';
import type { LatLng } from '@components/common/TripMap';
import { decodePolyline } from '@utils/polyline';

/**
 * The road between two points, for the map screens.
 *
 * The trip map drew a straight line from pickup to drop — right about the two
 * ends and wrong about everything between, since a lorry follows the highway.
 * `GET /directions` returns the real geometry as an encoded polyline, and the
 * server holds the Google key so it never reaches a handset.
 *
 * The endpoint sits at the server root (`/directions`), not under `/admin/v1`,
 * because all four apps draw the same route; `apiClient`'s interceptor still
 * attaches the bearer token.
 */
export type RoadRoute = {
  /** Every point along the road, ready for `<Polyline>`. */
  path: LatLng[];
  distanceKm: number;
  durationMinutes: number;
  /** `Hyderabad - Guntur Rd` — the highway the route mostly follows. */
  summary: string;
};

type RouteResponse = {
  route: {
    polyline: string;
    distanceKm: number;
    durationMinutes: number;
    summary: string;
  } | null;
  configured: boolean;
};

/** `17.4401,78.3489` — what the directions API takes for a precise point. */
const asParam = (point: LatLng): string =>
  `${point.latitude},${point.longitude}`;

export const directionsService = {
  /**
   * Returns null when there is no route, or routing is not configured.
   *
   * Null rather than a thrown error on purpose: the map falls back to the
   * straight line, which is a worse picture but still a true one — both ends
   * are where they say they are. A trip screen that failed because a routing
   * quota ran out would be the wrong trade.
   *
   * Coordinates are sent rather than place names, because the names have been
   * resolved once already and re-geocoding can land somewhere else.
   */
  async road(pickup: LatLng, drop: LatLng): Promise<RoadRoute | null> {
    try {
      const { data } = await apiClient.get<RouteResponse>(
        `${API_ORIGIN}/directions`,
        { params: { origin: asParam(pickup), destination: asParam(drop) } },
      );

      if (!data.route?.polyline) {
        return null;
      }

      return {
        path: decodePolyline(data.route.polyline),
        distanceKm: data.route.distanceKm,
        durationMinutes: data.route.durationMinutes,
        summary: data.route.summary,
      };
    } catch {
      return null;
    }
  },
};
