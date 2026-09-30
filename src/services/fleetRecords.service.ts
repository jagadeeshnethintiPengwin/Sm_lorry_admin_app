import { API_ORIGIN, apiClient } from './api.client';
import type { ExpenseLedger, ExpenseOwner, NewExpense } from '@utils/expenses';
import type { HistoryTrip, VehicleRevenue } from '@utils/fleetRecords';
import type { DayTrail } from '@utils/trail';
import type {
  CustomerShipments,
  CustomerStats,
  CustomerWallet,
} from '@utils/customerRecords';
import type { ArchiveDocument } from '@utils/documentsArchive';
import type { ListPage } from '@utils/paging';
import type { AdminVehicleRequest } from './fleet.service';

/**
 * The fleet's records beyond the rows themselves — the ledgers, histories,
 * revenue and trails behind a lorry, a driver and a customer, and the
 * shipment-document archive.
 *
 * Its own file rather than more of `fleet.service.ts`: these are the reads and
 * writes the web panel's record tabs make and the app never did, and keeping
 * them together makes it plain which endpoints the record screens depend on.
 * Every path and body here is checked against the admin controllers and their
 * DTOs, which reject unknown and blank-optional fields.
 */

const ownerPath = (owner: ExpenseOwner, id: string): string =>
  `/${owner === 'vehicle' ? 'vehicles' : 'drivers'}/${encodeURIComponent(id)}`;

/** A page from an endpoint that answers `{ items, meta }` — or a bare array. */
async function pageFrom<T>(
  path: string,
  params?: Record<string, unknown>,
): Promise<ListPage<T>> {
  const { data } = await apiClient.get<ListPage<T> | T[]>(path, { params });
  if (Array.isArray(data)) {
    return { items: data, meta: { total: data.length, page: 1, pageCount: 1 } };
  }
  return { items: Array.isArray(data?.items) ? data.items : [], meta: data?.meta };
}

// ------------------------------------------------------------------ ledgers

export const expenseService = {
  /** `GET vehicles|drivers/:id/expenses` — the ledger, its total and per-category sums. */
  ledger: async (owner: ExpenseOwner, id: string): Promise<ExpenseLedger> => {
    const { data } = await apiClient.get<ExpenseLedger>(`${ownerPath(owner, id)}/expenses`);
    return data;
  },

  /**
   * `POST vehicles|drivers/:id/expenses` — books a cost and answers with the
   * whole ledger again, so the screen redraws from the server's own totals.
   */
  add: async (owner: ExpenseOwner, id: string, body: NewExpense): Promise<ExpenseLedger> => {
    const { data } = await apiClient.post<ExpenseLedger>(
      `${ownerPath(owner, id)}/expenses`,
      body,
    );
    return data;
  },
};

// ------------------------------------------------------------ trip history

export type TripHistoryQuery = {
  page: number;
  limit: number;
  /** `YYYY-MM-DD` — trips raised on or after. */
  from?: string;
  to?: string;
};

export const recordService = {
  /**
   * `GET vehicles|drivers/:id/trips` — newest first, with the record's lifetime
   * `counts` and `revenue` in `meta` whatever the page or window.
   */
  tripHistory: (owner: ExpenseOwner, id: string, query: TripHistoryQuery) =>
    pageFrom<HistoryTrip>(`${ownerPath(owner, id)}/trips`, {
      page: query.page,
      limit: query.limit,
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    }),

  /** `GET vehicles/:id/revenue` — delivered trips' fares, itemised and by month. */
  vehicleRevenue: async (vehicleId: string): Promise<VehicleRevenue> => {
    const { data } = await apiClient.get<VehicleRevenue>(
      `/vehicles/${encodeURIComponent(vehicleId)}/revenue`,
    );
    return data;
  },

  /** `GET vehicles/:id/trail?date=YYYY-MM-DD` — one day of the lorry's fixes. */
  vehicleTrail: async (vehicleId: string, date: string): Promise<DayTrail> => {
    const { data } = await apiClient.get<DayTrail>(
      `/vehicles/${encodeURIComponent(vehicleId)}/trail`,
      { params: { date } },
    );
    return data;
  },

  /**
   * `PATCH vehicles/:id { trackingUrl }` — the GPS provider's live-location
   * link. Sent on its own so saving the link cannot disturb anything else.
   */
  setTrackingUrl: async (vehicleId: string, trackingUrl: string): Promise<void> => {
    await apiClient.patch(`/vehicles/${encodeURIComponent(vehicleId)}`, { trackingUrl });
  },

  /**
   * The place at a coordinate — `GET /places/reverse` on the API root, the
   * same lookup the web panel's driver screen makes. Null when nothing is
   * addressable there, mapping is not configured, or the call fails: the
   * caller falls back to the coordinates rather than inventing a name.
   */
  reverseGeocode: async (lat: number, lng: number): Promise<string | null> => {
    try {
      const { data } = await apiClient.get<{
        place?: { summary?: string; place?: string; address?: string } | null;
      }>(`${API_ORIGIN}/places/reverse`, { params: { lat, lng } });
      return data?.place?.summary ?? data?.place?.place ?? data?.place?.address ?? null;
    } catch {
      return null;
    }
  },
};

// ---------------------------------------------------------------- customers

export const customerRecordService = {
  /** `GET customers/:id/stats` — total / active / completed / pending shipments. */
  stats: async (customerId: string): Promise<CustomerStats> => {
    const { data } = await apiClient.get<CustomerStats>(
      `/customers/${encodeURIComponent(customerId)}/stats`,
    );
    return data;
  },

  /** `GET customers/:id/bookings` — the last 100 bookings and what they billed. */
  shipments: async (customerId: string): Promise<CustomerShipments> => {
    const { data } = await apiClient.get<CustomerShipments>(
      `/customers/${encodeURIComponent(customerId)}/bookings`,
    );
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      totalBilled: Number(data?.totalBilled ?? 0) || 0,
    };
  },

  /** `GET customers/:id/wallet` — the bills and delivery photos, by shipment. */
  wallet: async (customerId: string): Promise<CustomerWallet> => {
    const { data } = await apiClient.get<CustomerWallet>(
      `/customers/${encodeURIComponent(customerId)}/wallet`,
    );
    return data;
  },
};

// ---------------------------------------------------------------- documents

export type ArchiveQuery = {
  page: number;
  limit: number;
  kind?: string;
};

export const archiveService = {
  /** `GET documents` — newest first, with per-kind `counts` in `meta`. */
  page: (query: ArchiveQuery) =>
    pageFrom<ArchiveDocument>('/documents', {
      page: query.page,
      limit: query.limit,
      ...(query.kind && query.kind !== 'all' ? { kind: query.kind } : {}),
    }),

  /** `GET documents/:id` — one row, with its trip and booking references. */
  get: async (id: string): Promise<ArchiveDocument> => {
    const { data } = await apiClient.get<ArchiveDocument>(`/documents/${encodeURIComponent(id)}`);
    return data;
  },

  /** `DELETE documents/:id`. */
  remove: async (id: string): Promise<void> => {
    await apiClient.delete(`/documents/${encodeURIComponent(id)}`);
  },

  /**
   * `DELETE documents/bulk { ids }` — the multi-select delete, one request.
   * The DTO caps it at 200 ids and refuses an empty list.
   */
  removeMany: async (ids: readonly string[]): Promise<{ deleted: number }> => {
    const { data } = await apiClient.delete<{ deleted: number }>('/documents/bulk', {
      data: { ids: [...ids] },
    });
    return data;
  },
};

// --------------------------------------------------------- vehicle requests

/**
 * `GET vehicle-requests` with no status — every request and the server's
 * per-status tally, so every tab can carry its count. Filtering by `status`
 * on the server would count only the filtered rows.
 */
export async function allVehicleRequests(): Promise<{
  items: AdminVehicleRequest[];
  counts: Record<string, number>;
}> {
  const { data } = await apiClient.get<{
    items?: AdminVehicleRequest[];
    counts?: Record<string, number>;
  }>('/vehicle-requests');
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    counts: data?.counts ?? {},
  };
}
