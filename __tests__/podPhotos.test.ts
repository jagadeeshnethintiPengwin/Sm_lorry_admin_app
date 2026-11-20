/**
 * The proof-of-delivery photos asked for in one page of up to 100.
 *
 * `GET /documents` pages, and with no `limit` the server sends ten — so a
 * delivery photographed eleven times showed ten. The client is mocked.
 */
const mockGet = jest.fn();
jest.mock('../src/services/api.client', () => ({
  apiClient: { get: (...a: unknown[]) => mockGet(...a) },
  API_ORIGIN: 'http://test',
  ApiError: class ApiError extends Error {},
}));

import { documentService } from '../src/services/fleet.service';

beforeEach(() => mockGet.mockReset());

it('asks for every POD photo of the trip, not the default ten', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, name: `Photo ${i}` }));
  mockGet.mockImplementation(async (path: string) =>
    path === '/documents'
      ? { data: { items: rows, meta: { total: 12 } } }
      : { data: { url: `https://signed/${path.split('/')[2]}`, name: 'x' } },
  );
  const photos = await documentService.podPhotos('trip-1');
  expect(mockGet).toHaveBeenCalledWith('/documents', {
    params: { tripId: 'trip-1', kind: 'POD', limit: 100 },
  });
  expect(photos).toHaveLength(12);
  expect(photos[11]).toEqual({ id: 'd11', name: 'Photo 11', url: 'https://signed/d11' });
});
