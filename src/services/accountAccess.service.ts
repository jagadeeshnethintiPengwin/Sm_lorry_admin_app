import { apiClient } from './api.client';
import type { AdminCustomer, AdminDriver } from './fleet.service';
import {
  readDeletionPreview,
  type CustomerDeletionPreview,
} from '@utils/accountAccess';

/**
 * The account actions on the customer and driver profiles — block, unblock,
 * the customer delete (preview first) and the customer's invoice switch —
 * the same endpoints the web panel calls.
 *
 * A refusal (a trip still running, say — a 409) is thrown as the server
 * worded it by the API client, so the sheets show that sentence as written.
 */
const id = (value: string) => encodeURIComponent(value);

export const customerAccessService = {
  /** `POST customers/:id/block` — signed out, cannot sign in or book. Answers the customer. */
  block: async (customerId: string): Promise<AdminCustomer> => {
    const { data } = await apiClient.post<AdminCustomer>(`/customers/${id(customerId)}/block`, {});
    return data;
  },

  /** `POST customers/:id/unblock` — back exactly as they were. Answers the customer. */
  unblock: async (customerId: string): Promise<AdminCustomer> => {
    const { data } = await apiClient.post<AdminCustomer>(`/customers/${id(customerId)}/unblock`, {});
    return data;
  },

  /** `GET customers/:id/deletion` — what deleting would do, and anything stopping it. */
  deletion: async (customerId: string): Promise<CustomerDeletionPreview> => {
    const { data } = await apiClient.get<unknown>(`/customers/${id(customerId)}/deletion`);
    return readDeletionPreview(data);
  },

  /** `DELETE customers/:id` — under the same rules the preview reported. */
  remove: async (customerId: string): Promise<void> => {
    await apiClient.delete(`/customers/${id(customerId)}`);
  },

  /**
   * `PATCH customers/:id/invoices { enabled }` — invoices shown in, or hidden
   * from, the customer's app (the office's own invoice is unaffected).
   * Answers the customer.
   */
  setInvoices: async (customerId: string, enabled: boolean): Promise<AdminCustomer> => {
    const { data } = await apiClient.patch<AdminCustomer>(
      `/customers/${id(customerId)}/invoices`,
      { enabled },
    );
    return data;
  },
};

export const driverAccessService = {
  /** `POST drivers/:id/block` — signed out, set off duty, offered no trip. Refused (409) on a trip. */
  block: async (driverId: string): Promise<AdminDriver> => {
    const { data } = await apiClient.post<AdminDriver>(`/drivers/${id(driverId)}/block`, {});
    return data;
  },

  /** `POST drivers/:id/unblock` — can sign in again; comes back off duty. */
  unblock: async (driverId: string): Promise<AdminDriver> => {
    const { data } = await apiClient.post<AdminDriver>(`/drivers/${id(driverId)}/unblock`, {});
    return data;
  },
};
