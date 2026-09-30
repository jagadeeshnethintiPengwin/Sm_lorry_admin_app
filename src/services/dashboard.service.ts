import { apiClient } from './api.client';

/**
 * The dashboard's own reads that no other screen makes.
 *
 * The bookings list screen pages through every status; the dashboard only
 * wants the few newest bookings still waiting on a decision, so it asks for
 * exactly that rather than borrowing the list's request and trimming it.
 */

/** A pending booking as the dashboard's card draws it. */
export type PendingBooking = {
  id: string;
  reference: string;
  status: string;
  pickupPlace: string;
  dropPlace: string;
  vehicleType: string;
  pickupAt: string | null;
  customer: {
    company?: string;
    contactName?: string;
    user?: { mobile?: string };
  } | null;
};

export const dashboardService = {
  /**
   * `GET /bookings?status=PENDING&limit=` — the newest bookings awaiting
   * approval. `status` is an enum on the server's query DTO; `PENDING` is one
   * of its values, and `limit` is capped at 100 there.
   */
  async pendingBookings(limit = 5): Promise<PendingBooking[]> {
    const { data } = await apiClient.get<unknown>('/bookings', {
      params: { status: 'PENDING', limit },
    });
    const items = Array.isArray(data)
      ? data
      : (data as { items?: unknown } | null)?.items;
    return Array.isArray(items) ? (items as PendingBooking[]) : [];
  },
};
