import { apiClient } from './api.client';
import { SEARCH_MIN_LENGTH, type SearchHit } from '@utils/searchTarget';

/**
 * `GET /search?q=` — the web panel's top-bar search, across vehicles, drivers,
 * customers, trips, bookings and documents at once.
 *
 * The server answers an empty list below two characters; asking anyway would
 * be a round trip for nothing, so a short term answers here.
 */
export const searchService = {
  async find(term: string): Promise<SearchHit[]> {
    const q = term.trim();
    if (q.length < SEARCH_MIN_LENGTH) {
      return [];
    }
    const { data } = await apiClient.get<unknown>('/search', { params: { q } });
    return Array.isArray(data) ? (data as SearchHit[]) : [];
  },
};
