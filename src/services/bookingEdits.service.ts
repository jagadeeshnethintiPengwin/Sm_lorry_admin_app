import { apiClient } from './api.client';
import type { AdminBooking, AdminDocument } from './fleet.service';
import {
  readBookingChanges,
  type BookingChangeEntry,
  type BookingEditBody,
} from '@utils/bookingEdit';

/**
 * Correcting a booking after it was placed — the office's side of it.
 *
 * The office may change any field at any stage, delivered loads included: the
 * server records each real change with who made it, re-plans the trip's road
 * when the route moves, and tells the customer and (while the trip is theirs)
 * the driver. Its refusals are sentences meant for the office, so callers
 * show `error.message` as it comes.
 *
 * The booking's own papers live here too. They are not the trip's papers —
 * those keep `tripService`'s routes — but what was filed against the booking
 * itself: the customer's e-way bill and invoice, or anything the office adds
 * before a lorry is assigned. Files go up through `uploadService` first; the
 * URL it answers with is what `fileUrl` carries.
 *
 * Every route takes the booking's id or its reference.
 */
export type BookingDocumentBody = {
  name: string;
  kind?: string;
  sizeBytes?: number;
  fileUrl?: string;
};

export type BookingDocumentChanges = Partial<BookingDocumentBody>;

export const bookingEditsService = {
  /**
   * `PATCH /bookings/:id` — only the fields that changed (the server refuses
   * any it does not know). Answers the booking in full, the same shape as
   * `bookingService.get`.
   */
  async update(bookingId: string, body: BookingEditBody): Promise<AdminBooking> {
    const { data } = await apiClient.patch<AdminBooking>(`/bookings/${bookingId}`, body);
    return data;
  },

  /** `GET /bookings/:id/changes` — every recorded edit, newest first. */
  async changes(bookingId: string): Promise<BookingChangeEntry[]> {
    const { data } = await apiClient.get<unknown>(`/bookings/${bookingId}/changes`);
    return readBookingChanges(data);
  },

  /** File a paper against the booking — before a trip exists, or after. */
  async attachDocument(bookingId: string, body: BookingDocumentBody): Promise<AdminDocument> {
    const { data } = await apiClient.post<AdminDocument>(`/bookings/${bookingId}/documents`, body);
    return data;
  },

  /** Rename, re-file or replace one of the booking's papers. Only the fields sent change. */
  async updateDocument(
    bookingId: string,
    documentId: string,
    body: BookingDocumentChanges,
  ): Promise<AdminDocument> {
    const { data } = await apiClient.patch<AdminDocument>(
      `/bookings/${bookingId}/documents/${documentId}`,
      body,
    );
    return data;
  },

  /** Remove one of the booking's papers. */
  async removeDocument(bookingId: string, documentId: string) {
    const { data } = await apiClient.delete<{ id: string; deleted: boolean }>(
      `/bookings/${bookingId}/documents/${documentId}`,
    );
    return data;
  },
};
