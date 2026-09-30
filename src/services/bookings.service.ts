import { apiClient } from './api.client';
import {
  driverService,
  type AdminBooking,
  type AdminDriver,
  type PageMeta,
} from './fleet.service';
import { assignablePool, type PoolDriver } from '@utils/driverPool';
import { listQuery, type Page } from '@utils/listPaging';

/**
 * Bookings, as the office works them from a phone — a page at a time from
 * the server, turned down with a reason, and dispatched to any driver the
 * office can call in, off duty included.
 */
export const bookingsOpsService = {
  /**
   * One page of bookings. `status` is a single `BookingStatus`; the badges
   * come back in `counts`, keyed by status, across every booking.
   */
  async page(o: {
    page: number;
    limit: number;
    status?: string | null;
    search?: string;
    from?: string;
    to?: string;
  }): Promise<Page<AdminBooking>> {
    const { data } = await apiClient.get('/bookings', { params: listQuery(o) });
    const body = (data ?? {}) as { items?: unknown; meta?: PageMeta; total?: number };
    const items = Array.isArray(body.items) ? (body.items as AdminBooking[]) : [];
    const total = Number(body.meta?.total ?? body.total ?? items.length);
    return {
      items,
      total: Number.isFinite(total) ? total : items.length,
      page: o.page,
      counts: body.meta?.counts ?? {},
    };
  },

  /**
   * Turn a booking down (`RejectBookingDto.reason`, 3–300 characters). The
   * customer is notified with this reason, so the caller validates it first.
   */
  async reject(bookingId: string, reason: string) {
    const { data } = await apiClient.post(`/bookings/${bookingId}/reject`, {
      reason: reason.trim(),
    });
    return data;
  },

  /**
   * Every driver who could take a new trip: `/drivers/available`, then the
   * roster's off-duty drivers (`/drivers?status=OFFLINE`), each marked. The
   * off-duty read failing costs only those rows — the free drivers still
   * come back.
   */
  async assignableDrivers(): Promise<Array<PoolDriver<AdminDriver>>> {
    const [available, offDuty] = await Promise.all([
      driverService.available(),
      driverService
        .list({ status: 'OFFLINE', sort: 'name', limit: 100 })
        .catch(() => [] as AdminDriver[]),
    ]);
    return assignablePool(available, offDuty);
  },
};
