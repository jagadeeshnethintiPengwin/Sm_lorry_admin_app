/**
 * The request and response contracts fixed in the API audit (Oct 2026),
 * against a mocked client.
 *
 * Each case is a mismatch the audit found between a service and the NestJS
 * route it calls: a body the DTO would refuse (`whitelist` +
 * `forbidNonWhitelisted`), a query past a DTO's length limit, or an answer
 * read from the wrong place. Nothing leaves the test.
 */
jest.mock('../src/services/api.client', () => ({
  API_ORIGIN: 'https://api.test',
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
  setAuthToken: jest.fn(),
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));
// auth.service pulls these in for sign-in; none of them is exercised here.
jest.mock('../src/services/realtime', () => ({
  connectRealtime: jest.fn(),
  disconnectRealtime: jest.fn(),
}));
jest.mock('../src/services/push', () => ({
  currentPushToken: jest.fn(),
  registerForPush: jest.fn(),
}));
jest.mock('../src/services/storage', () => ({
  session: { getToken: jest.fn(), getRefreshToken: jest.fn(), save: jest.fn(), clear: jest.fn() },
}));

import { apiClient } from '../src/services/api.client';
import { authService } from '../src/services/auth.service';
import { bookingService, vehicleRequestService } from '../src/services/fleet.service';
import { placesService, PLACE_QUERY_MAX } from '../src/services/places.service';
import { SUGGEST_QUERY_MAX, tripOpsService } from '../src/services/tripOps.service';
import { uploadService } from '../src/services/upload.service';

const api = apiClient as unknown as Record<'get' | 'post' | 'put' | 'patch' | 'delete', jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('PUT /owner/profile', () => {
  it('sends only the three fields UpdateStaffProfileDto declares', async () => {
    api.put.mockResolvedValue({ data: { id: 'u1', name: 'Ravi', mobile: '+919876500001' } });
    // A whole profile handed back, as a form might — id, role and company
    // would each be a 400 from the DTO.
    const whole = {
      id: 'u1',
      role: 'OWNER',
      company: { name: 'SMT' },
      name: 'Ravi',
      email: 'ravi@smt.in',
    } as unknown as Parameters<typeof authService.updateProfile>[0];
    await authService.updateProfile(whole);
    expect(api.put).toHaveBeenCalledWith('/owner/profile', {
      name: 'Ravi',
      email: 'ravi@smt.in',
    });
  });
});

describe('POST /bookings/:id/reject', () => {
  it('always sends the trimmed reason RejectBookingDto requires', async () => {
    api.post.mockResolvedValue({ data: { id: 'b1', status: 'REJECTED' } });
    await bookingService.reject('b1', '  No 17 ft truck that day  ');
    expect(api.post).toHaveBeenCalledWith('/bookings/b1/reject', {
      reason: 'No 17 ft truck that day',
    });
  });
});

describe('GET /vehicle-requests', () => {
  it('keeps the per-status counts the API sends at the top level', async () => {
    api.get.mockResolvedValue({
      data: {
        items: [{ id: 'r1', status: 'OPEN' }],
        counts: { OPEN: 3, QUOTED: 1 },
      },
    });
    const page = await vehicleRequestService.list();
    expect(api.get).toHaveBeenCalledWith('/vehicle-requests', undefined);
    expect(page).toEqual({
      items: [{ id: 'r1', status: 'OPEN' }],
      meta: { total: 1, counts: { OPEN: 3, QUOTED: 1 } },
    });
  });

  it('narrows to one status with ?status=', async () => {
    api.get.mockResolvedValue({ data: { items: [], counts: {} } });
    await vehicleRequestService.list('QUOTED');
    expect(api.get).toHaveBeenCalledWith('/vehicle-requests', { params: { status: 'QUOTED' } });
  });
});

describe('query lengths the DTOs cap', () => {
  it('cuts a trip suggestion query to 100 characters', async () => {
    api.get.mockResolvedValue({ data: { customers: [], drivers: [], vehicles: [], trips: [] } });
    await tripOpsService.suggest(`  ${'a'.repeat(150)}  `);
    const [, config] = api.get.mock.calls[0];
    expect(config.params.q).toHaveLength(SUGGEST_QUERY_MAX);
  });

  it('cuts a place search to 200 characters, and asks nothing under 2', async () => {
    api.get.mockResolvedValue({ data: { results: [] } });
    expect(await placesService.search('k', 's1')).toEqual([]);
    expect(api.get).not.toHaveBeenCalled();

    await placesService.search('x'.repeat(260), 's1');
    expect(api.get).toHaveBeenCalledWith('https://api.test/places/search', {
      params: { q: 'x'.repeat(PLACE_QUERY_MAX), session: 's1' },
    });
  });
});

describe('POST /uploads', () => {
  // React Native's FormData; the test environment only needs append.
  beforeAll(() => {
    (globalThis as { FormData?: unknown }).FormData = class {
      parts: unknown[] = [];
      append(name: string, value: unknown) {
        this.parts.push([name, value]);
      }
    };
  });

  const file = { uri: 'file:///scan.jpg', fileName: 'scan.jpg', type: 'image/jpeg' };

  it('names the kind as ?kind= when given, so a paper is kept private', async () => {
    api.post.mockResolvedValue({
      data: { url: 'https://api.test/uploads/k.jpg', filename: 'k.jpg', size: 9, mimetype: 'image/jpeg' },
    });
    await uploadService.upload(file, { kind: 'AADHAAR' });
    const [url, , config] = api.post.mock.calls[0];
    expect(url).toBe('https://api.test/uploads');
    expect(config.params).toEqual({ kind: 'AADHAAR' });
    expect(config.headers).toEqual({ 'Content-Type': undefined });
  });

  it('sends no query at all when no kind is named — the request as before', async () => {
    api.post.mockResolvedValue({
      data: { url: 'https://api.test/uploads/k.jpg', filename: 'k.jpg', size: 9, mimetype: 'image/jpeg' },
    });
    await uploadService.upload(file);
    const [, , config] = api.post.mock.calls[0];
    expect(config).not.toHaveProperty('params');
  });
});
