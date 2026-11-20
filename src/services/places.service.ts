import { API_ORIGIN, apiClient } from './api.client';
import { readRecentPlaces, type RecentPlace } from '@utils/tripLocations';

/**
 * Address lookups, the same the web panel uses.
 *
 * The office typed pickup and drop points by hand, so the same yard arrived
 * spelled three ways and a booking carried a place name with no address and no
 * coordinates for the live map. This is the type-ahead behind those fields:
 * Google's matches, proxied through the API so the mapping key stays
 * server-side, then the address and latitude/longitude behind a chosen one.
 *
 * These live at the server root (`/places/*`), not under `/admin/v1`, so the
 * full origin is named rather than leaning on `apiClient`'s base path — the
 * bearer token is still attached by its request interceptor.
 *
 * Everything is best-effort: an unconfigured map or an offline moment returns
 * nothing, and the field stays a plain box the operator types into.
 */
export type PlaceSuggestion = {
  id: string;
  /** The whole match on one line. */
  label: string;
  /** The name to show boldest — "Kompally", or "Kompally Bus Stop". */
  primary: string;
  /** The area beneath it — "Hyderabad, Telangana, India". */
  secondary?: string;
};

export type PlaceDetail = {
  /** The full formatted address. */
  address: string;
  /** The locality on its own — "Kompally" — for the short place name. */
  place: string;
  summary?: string;
  /** The address's parts as the API splits them out, when Google names them. */
  city?: string | null;
  district?: string | null;
  state?: string | null;
  postalCode?: string | null;
  latitude: number;
  longitude: number;
};

/** The longest `q` `GET /places/search` accepts (`@Length(2, 200)`). */
export const PLACE_QUERY_MAX = 200;

export const placesService = {
  /** Suggestions for what has been typed. `session` groups a run of keystrokes. */
  search: async (q: string, session: string): Promise<PlaceSuggestion[]> => {
    // `q` is `@Length(2, 200)` on the server: too short asks nothing, too long
    // is cut rather than refused.
    const query = q.trim().slice(0, PLACE_QUERY_MAX);
    if (query.length < 2) {
      return [];
    }
    try {
      const { data } = await apiClient.get<{ results?: PlaceSuggestion[] }>(
        `${API_ORIGIN}/places/search`,
        { params: { q: query, session } },
      );
      return data.results ?? [];
    } catch {
      return [];
    }
  },

  /**
   * The customer's own pinned places from past bookings — `GET
   * /customers/:id/places` (under `/admin/v1`), most-used and most-recent
   * first. Best-effort like the rest: a failure is an empty list, and the
   * field simply shows no recent places.
   */
  recent: async (customerId: string): Promise<RecentPlace[]> => {
    try {
      const { data } = await apiClient.get<unknown>(
        `/customers/${encodeURIComponent(customerId)}/places`,
      );
      return readRecentPlaces(data);
    } catch {
      return [];
    }
  },

  /** The address + coordinates behind a suggestion. `session` matches its search. */
  details: async (id: string, session: string): Promise<PlaceDetail | null> => {
    try {
      const { data } = await apiClient.get<{ place?: PlaceDetail | null }>(
        `${API_ORIGIN}/places/details`,
        { params: { id, session } },
      );
      return data.place ?? null;
    } catch {
      return null;
    }
  },
};
