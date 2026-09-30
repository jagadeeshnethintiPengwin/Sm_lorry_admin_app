/**
 * The record endpoints the fleet screens call, against a mocked API: each
 * path, and each body exactly as the admin DTOs declare it — nothing blank,
 * nothing extra — since the server rejects unknown and blank-optional fields.
 */
jest.mock('../src/services/api.client', () => ({
  API_ORIGIN: 'https://api.test',
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

import { apiClient } from '../src/services/api.client';
import {
  allVehicleRequests,
  archiveService,
  customerRecordService,
  expenseService,
  recordService,
} from '../src/services/fleetRecords.service';

const api = apiClient as unknown as Record<'get' | 'post' | 'patch' | 'delete', jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('expenses', () => {
  it('reads and books against the owner’s own route', async () => {
    api.get.mockResolvedValue({ data: { items: [], total: 0, count: 0, byCategory: {} } });
    api.post.mockResolvedValue({ data: { items: [], total: 4500, count: 1, byCategory: { FUEL: 4500 } } });

    await expenseService.ledger('vehicle', 'v1');
    expect(api.get).toHaveBeenCalledWith('/vehicles/v1/expenses');

    const body = { category: 'ALLOWANCE', amount: 500, spentAt: '2026-09-30' };
    const ledger = await expenseService.add('driver', 'd1', body);
    expect(api.post).toHaveBeenCalledWith('/drivers/d1/expenses', body);
    expect(ledger.total).toBe(4500);
  });
});

describe('records', () => {
  it('pages the trip history and sends a date only when set', async () => {
    api.get.mockResolvedValue({ data: { items: [{ id: 't1' }], meta: { page: 1, pageCount: 1 } } });
    await recordService.tripHistory('driver', 'd1', { page: 2, limit: 20, from: '', to: '2026-09-30' });
    expect(api.get).toHaveBeenCalledWith('/drivers/d1/trips', {
      params: { page: 2, limit: 20, to: '2026-09-30' },
    });
  });

  it('reads revenue and a day’s trail for a vehicle', async () => {
    api.get.mockResolvedValue({ data: {} });
    await recordService.vehicleRevenue('v1');
    expect(api.get).toHaveBeenCalledWith('/vehicles/v1/revenue');
    await recordService.vehicleTrail('v1', '2026-09-29');
    expect(api.get).toHaveBeenCalledWith('/vehicles/v1/trail', { params: { date: '2026-09-29' } });
  });

  it('saves only the tracking link on the vehicle', async () => {
    api.patch.mockResolvedValue({ data: {} });
    await recordService.setTrackingUrl('v1', 'https://gps.example/loc?t=1');
    expect(api.patch).toHaveBeenCalledWith('/vehicles/v1', {
      trackingUrl: 'https://gps.example/loc?t=1',
    });
  });

  it('names a place, or answers null rather than throwing', async () => {
    api.get.mockResolvedValueOnce({ data: { place: { summary: 'Kondapur, Hyderabad' } } });
    await expect(recordService.reverseGeocode(17.4, 78.3)).resolves.toBe('Kondapur, Hyderabad');
    expect(api.get).toHaveBeenCalledWith('https://api.test/places/reverse', {
      params: { lat: 17.4, lng: 78.3 },
    });
    api.get.mockRejectedValueOnce(new Error('offline'));
    await expect(recordService.reverseGeocode(1, 2)).resolves.toBeNull();
  });
});

describe('customers', () => {
  it('reads stats, shipments and the wallet', async () => {
    api.get.mockResolvedValueOnce({ data: { totalShipments: 3 } });
    await customerRecordService.stats('c1');
    expect(api.get).toHaveBeenLastCalledWith('/customers/c1/stats');

    api.get.mockResolvedValueOnce({ data: { items: null, totalBilled: '1200' } });
    await expect(customerRecordService.shipments('c1')).resolves.toEqual({
      items: [],
      totalBilled: 1200,
    });
    expect(api.get).toHaveBeenLastCalledWith('/customers/c1/bookings');

    api.get.mockResolvedValueOnce({ data: { totals: {}, shipments: [] } });
    await customerRecordService.wallet('c1');
    expect(api.get).toHaveBeenLastCalledWith('/customers/c1/wallet');
  });
});

describe('the document archive', () => {
  it('filters by kind on the server, and never sends "all"', async () => {
    api.get.mockResolvedValue({ data: { items: [], meta: {} } });
    await archiveService.page({ page: 1, limit: 50, kind: 'all' });
    expect(api.get).toHaveBeenLastCalledWith('/documents', { params: { page: 1, limit: 50 } });
    await archiveService.page({ page: 3, limit: 50, kind: 'POD' });
    expect(api.get).toHaveBeenLastCalledWith('/documents', {
      params: { page: 3, limit: 50, kind: 'POD' },
    });
  });

  it('deletes one by id, and several in one bulk call', async () => {
    api.delete.mockResolvedValue({ data: { deleted: 2 } });
    await archiveService.remove('d1');
    expect(api.delete).toHaveBeenLastCalledWith('/documents/d1');
    await expect(archiveService.removeMany(['a', 'b'])).resolves.toEqual({ deleted: 2 });
    expect(api.delete).toHaveBeenLastCalledWith('/documents/bulk', { data: { ids: ['a', 'b'] } });
  });
});

describe('vehicle requests', () => {
  it('reads the whole queue with the server’s per-status tally', async () => {
    api.get.mockResolvedValue({ data: { items: [{ id: 'r1', status: 'OPEN' }], counts: { OPEN: 1 } } });
    await expect(allVehicleRequests()).resolves.toEqual({
      items: [{ id: 'r1', status: 'OPEN' }],
      counts: { OPEN: 1 },
    });
    expect(api.get).toHaveBeenCalledWith('/vehicle-requests');
  });
});
