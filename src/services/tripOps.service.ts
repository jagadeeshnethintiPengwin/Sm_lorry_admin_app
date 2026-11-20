import { apiClient } from './api.client';
import type { AdminTrip, PageMeta } from './fleet.service';
import { readDayTrail, type DayTrail } from '@utils/dayTrail';
import { listQuery, type Page } from '@utils/listPaging';
import { companyNameFrom } from '@utils/officeForms';
import { readSuggestions, type TripSort, type TripSuggestions } from '@utils/tripSuggest';

/**
 * The office's hand on a running trip, beyond changing its status — the
 * controls the web panel's trip screen has had and this app did not:
 *
 *   • the trip list, a page at a time, filtered and searched by the server
 *   • idle-halt alerts switched on or off (and their threshold) mid-run
 *   • a detour allowed, or the permission withdrawn
 *   • the papers the *driver* is waiting on the office for, and answering one
 *   • one day of the trip's GPS fixes
 *
 * Every body here is the API's DTO field for field — the server validates with
 * `whitelist` + `forbidNonWhitelisted`, so a stray key is a 400, and optional
 * values are left out rather than sent empty.
 */

/** A paper the driver asked the office for, still waiting. */
export type OfficeDocumentRequest = {
  id: string;
  /** Free text — `Permit copy`, `Toll receipt`, whatever the driver typed. */
  documentType: string;
  note: string | null;
  createdAt: string | null;
};

/** The longest `q` `GET /trips/suggest` accepts (`@MaxLength(100)`). */
export const SUGGEST_QUERY_MAX = 100;

const asPage = (data: unknown, page: number): Page<AdminTrip> => {
  const body = (data ?? {}) as { items?: unknown; meta?: PageMeta; total?: number };
  const items = Array.isArray(body.items) ? (body.items as AdminTrip[]) : [];
  const total = Number(body.meta?.total ?? body.total ?? items.length);
  return {
    items,
    total: Number.isFinite(total) ? total : items.length,
    page,
    counts: body.meta?.counts ?? {},
  };
};

export const tripOpsService = {
  /**
   * One page of trips. Status, date window and search are the server's to
   * apply — `search` matches the trip reference and the customer's company.
   * `customerId` / `driverId` / `vehicleId` narrow it to one of them (the
   * Trips search's picked suggestion), and `sort` orders it.
   */
  async page(o: {
    page: number;
    limit: number;
    status?: string | null;
    search?: string;
    from?: string;
    to?: string;
    customerId?: string;
    driverId?: string;
    vehicleId?: string;
    sort?: TripSort | null;
  }): Promise<Page<AdminTrip>> {
    const { data } = await apiClient.get('/trips', { params: listQuery(o) });
    return asPage(data, o.page);
  },

  /**
   * The customers, drivers, vehicles and trips behind what was typed (two
   * characters or more) — up to five of each, with each one's trip tally.
   */
  async suggest(q: string): Promise<TripSuggestions> {
    // `TripSuggestQueryDto.q` is `@MaxLength(100)`: a longer paste is cut
    // rather than answered with a 400 that empties the suggestions.
    const { data } = await apiClient.get('/trips/suggest', {
      params: { q: q.trim().slice(0, SUGGEST_QUERY_MAX) },
    });
    return readSuggestions(data);
  },

  /**
   * Idle-halt alerts on this trip (`SetTripHaltDto`). `minutes` (5–240) only
   * when turning them on with a figure; left out, the trip keeps what it had.
   */
  async setHalt(tripId: string, enabled: boolean, minutes?: number) {
    const { data } = await apiClient.post(`/trips/${tripId}/halt`, {
      enabled,
      ...(enabled && minutes !== undefined ? { minutes } : {}),
    });
    return data;
  },

  /**
   * Agree to this driver leaving the planned route, or withdraw that
   * (`SetTripDeviationDto`). Scoped to the trip: every other lorry is still
   * watched, and the deviation stays in the tracking log either way.
   */
  async setDeviation(tripId: string, allowed: boolean) {
    const { data } = await apiClient.post(`/trips/${tripId}/deviation`, {
      allowed,
    });
    return data;
  },

  /** The papers the driver is still waiting on the office for. */
  async officeRequests(tripId: string): Promise<OfficeDocumentRequest[]> {
    const { data } = await apiClient.get<unknown>(
      `/trips/${tripId}/document-requests`,
    );
    return (Array.isArray(data) ? data : [])
      .filter(
        (row): row is Record<string, unknown> =>
          Boolean(row) && typeof row === 'object' && 'id' in row,
      )
      .map(row => ({
        id: String(row.id),
        documentType: String(row.documentType ?? 'Document'),
        note: typeof row.note === 'string' && row.note.trim() ? row.note : null,
        createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
      }));
  },

  /**
   * File a paper in answer to the driver's request — the upload closes it,
   * and the driver is told (`AttachTripDocumentDto.documentRequestId`). Filed
   * as `OTHER`: the request is free text, and the office can re-type it on
   * the documents card like any other paper.
   */
  async answerRequest(
    tripId: string,
    body: {
      requestId: string;
      name: string;
      fileUrl: string;
      sizeBytes?: number;
    },
  ) {
    const { data } = await apiClient.post(`/trips/${tripId}/documents`, {
      name: body.name.slice(0, 190),
      kind: 'OTHER',
      fileUrl: body.fileUrl,
      ...(body.sizeBytes !== undefined && body.sizeBytes >= 0
        ? { sizeBytes: Math.round(body.sizeBytes) }
        : {}),
      documentRequestId: body.requestId,
    });
    return data;
  },

  /** The trip's own GPS fixes for one day (IST `YYYY-MM-DD`). */
  async dayTrail(tripId: string, date: string): Promise<DayTrail> {
    const { data } = await apiClient.get(`/trips/${tripId}/trail`, {
      params: { date },
    });
    return readDayTrail(data);
  },

  /**
   * The name the office trades under, from Settings' `company` — what the
   * reports are headed with. Unreachable Settings falls back to the default
   * rather than failing the export it is for.
   */
  async companyName(): Promise<string> {
    try {
      const { data } = await apiClient.get('/settings');
      return companyNameFrom(data);
    } catch {
      return companyNameFrom(null);
    }
  },
};
