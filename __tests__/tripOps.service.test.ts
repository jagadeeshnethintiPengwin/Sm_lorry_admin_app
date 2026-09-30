/**
 * What the office's trip and booking calls send.
 *
 * The API validates with `whitelist` + `forbidNonWhitelisted`, so a stray or
 * empty field is a 400 the office would only meet on a phone: these pin each
 * body to its DTO — halt minutes only when turning alerts on, the driver's
 * request id on an answering upload, a trimmed rejection reason — and the
 * list queries to the filters actually set. The client is mocked; nothing
 * leaves the test.
 */
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../src/services/api.client', () => ({
  apiClient: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a) },
  API_ORIGIN: 'http://test',
  ApiError: class ApiError extends Error {},
}));

import { tripOpsService } from '../src/services/tripOps.service';
import { bookingsOpsService } from '../src/services/bookings.service';

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockPost.mockResolvedValue({ data: { ok: true } });
});

describe('tripOpsService', () => {
  it('asks the server for one filtered page and keeps its counts', async () => {
    mockGet.mockResolvedValue({
      data: {
        items: [{ id: 't1' }],
        meta: { total: 41, page: 2, counts: { all: 41, inTransit: 3 } },
      },
    });
    const page = await tripOpsService.page({
      page: 2,
      limit: 20,
      status: 'IN_TRANSIT',
      search: '',
      from: '2026-09-01',
    });
    expect(mockGet).toHaveBeenCalledWith('/trips', {
      params: { page: 2, limit: 20, status: 'IN_TRANSIT', from: '2026-09-01' },
    });
    expect(page).toEqual({
      items: [{ id: 't1' }],
      total: 41,
      page: 2,
      counts: { all: 41, inTransit: 3 },
    });
  });

  it('sends halt minutes only when turning the alerts on', async () => {
    await tripOpsService.setHalt('t1', false, 30);
    expect(mockPost).toHaveBeenLastCalledWith('/trips/t1/halt', { enabled: false });
    await tripOpsService.setHalt('t1', true, 45);
    expect(mockPost).toHaveBeenLastCalledWith('/trips/t1/halt', { enabled: true, minutes: 45 });
    await tripOpsService.setHalt('t1', true);
    expect(mockPost).toHaveBeenLastCalledWith('/trips/t1/halt', { enabled: true });
  });

  it('allows or withdraws a detour', async () => {
    await tripOpsService.setDeviation('t1', true);
    expect(mockPost).toHaveBeenLastCalledWith('/trips/t1/deviation', { allowed: true });
  });

  it('answers the driver’s request with the request id', async () => {
    await tripOpsService.answerRequest('t1', {
      requestId: 'r9',
      name: 'permit.jpg',
      fileUrl: '/uploads/p.jpg',
      sizeBytes: 1234.6,
    });
    expect(mockPost).toHaveBeenLastCalledWith('/trips/t1/documents', {
      name: 'permit.jpg',
      kind: 'OTHER',
      fileUrl: '/uploads/p.jpg',
      sizeBytes: 1235,
      documentRequestId: 'r9',
    });
  });

  it('reads the office’s outstanding requests defensively', async () => {
    mockGet.mockResolvedValue({
      data: [
        { id: 'r1', documentType: 'Permit', note: '  ', createdAt: '2026-09-30' },
        null,
        { documentType: 'no id' },
      ],
    });
    expect(await tripOpsService.officeRequests('t1')).toEqual([
      { id: 'r1', documentType: 'Permit', note: null, createdAt: '2026-09-30' },
    ]);
    expect(mockGet).toHaveBeenCalledWith('/trips/t1/document-requests');
  });

  it('reads one day of the trail', async () => {
    mockGet.mockResolvedValue({ data: { date: '2026-09-30', positions: [], trips: [] } });
    const trail = await tripOpsService.dayTrail('t1', '2026-09-30');
    expect(mockGet).toHaveBeenCalledWith('/trips/t1/trail', { params: { date: '2026-09-30' } });
    expect(trail.fixes).toEqual([]);
  });

  it('names the company from Settings, and survives Settings failing', async () => {
    mockGet.mockResolvedValueOnce({ data: { company: { name: 'Vizag Movers' } } });
    expect(await tripOpsService.companyName()).toBe('Vizag Movers');
    mockGet.mockRejectedValueOnce(new Error('offline'));
    expect(await tripOpsService.companyName()).toBe('SMT Simhadri Transport');
  });
});

describe('bookingsOpsService', () => {
  it('rejects with the trimmed reason', async () => {
    await bookingsOpsService.reject('b1', '  No lorry free  ');
    expect(mockPost).toHaveBeenLastCalledWith('/bookings/b1/reject', { reason: 'No lorry free' });
  });

  it('pages bookings by status', async () => {
    mockGet.mockResolvedValue({ data: { items: [], meta: { total: 0, counts: { PENDING: 2 } } } });
    const page = await bookingsOpsService.page({ page: 1, limit: 20, status: 'PENDING', search: 'SMB' });
    expect(mockGet).toHaveBeenCalledWith('/bookings', {
      params: { page: 1, limit: 20, status: 'PENDING', search: 'SMB' },
    });
    expect(page.counts).toEqual({ PENDING: 2 });
  });

  it('adds the off-duty roster to the free drivers', async () => {
    mockGet.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/drivers/available'
          ? { data: [{ id: 'a', status: 'ONLINE' }] }
          : { data: { items: [{ id: 'b', status: 'OFFLINE' }] } },
      ),
    );
    const pool = await bookingsOpsService.assignableDrivers();
    expect(mockGet).toHaveBeenCalledWith('/drivers', {
      params: { status: 'OFFLINE', sort: 'name', limit: 100 },
    });
    expect(pool.map(d => [d.id, d.offDuty])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });

  it('still offers the free drivers when the roster read fails', async () => {
    mockGet.mockImplementation((path: string) =>
      path === '/drivers/available'
        ? Promise.resolve({ data: [{ id: 'a' }] })
        : Promise.reject(new Error('500')),
    );
    const pool = await bookingsOpsService.assignableDrivers();
    expect(pool.map(d => d.id)).toEqual(['a']);
  });
});
