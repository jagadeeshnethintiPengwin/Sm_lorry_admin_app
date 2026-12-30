import type { DriverAppStatus } from '@utils/driverStatus';
import { apiClient } from './api.client';
import { threadOf, type ReportThread } from '@utils/reportReplies';

/**
 * The list surfaces: bookings, drivers, vehicles, customers, trips, documents.
 *
 * Every one of these screens drew a literal array defined at the top of its own
 * file, so the admin panel showed the same five drivers and the same handful of
 * bookings on every device and never changed. The API has served all of it for
 * a while — nothing was calling it.
 *
 * The API pages some of these (`{ items, total }`) and returns a bare array for
 * others; `listOf` accepts either so a screen does not have to know which.
 */
type Paged<T> = { items: T[]; total?: number; meta?: PageMeta };

/**
 * What the API sends alongside a page of rows.
 *
 * `counts` is deliberately fleet-wide rather than page-wide: the tab badges on
 * the list screens say how many vehicles are in trip *altogether*, which is not
 * a number you can get by counting the rows you were sent.
 */
export type PageMeta = {
  total?: number;
  page?: number;
  limit?: number;
  counts?: Record<string, number>;
};

async function listOf<T>(path: string, params?: Record<string, unknown>): Promise<T[]> {
  const { data } = await apiClient.get<Paged<T> | T[]>(path, { params });
  if (Array.isArray(data)) {
    return data;
  }
  return Array.isArray(data?.items) ? data.items : [];
}

/**
 * The same read, keeping the envelope.
 *
 * `listOf` throws the meta away, which is right for a picker that only wants
 * rows. A list screen showing "10 total · 6 in trip" needs the counts, and
 * counting the rows it happens to have been sent would report the page size.
 */
async function pageOf<T>(
  path: string,
  params?: Record<string, unknown>,
): Promise<{ items: T[]; meta: PageMeta }> {
  const { data } = await apiClient.get<Paged<T> | T[]>(path, { params });
  if (Array.isArray(data)) {
    return { items: data, meta: { total: data.length } };
  }
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    meta: data?.meta ?? { total: data?.total },
  };
}

async function oneOf<T>(path: string): Promise<T> {
  const { data } = await apiClient.get<T>(path);
  return data;
}

// ------------------------------------------------------------------ types
// Deliberately loose: these mirror what the API sends rather than inventing a
// second model. Screens read the fields they need and the smoke test proves
// those fields are there.

export type AdminVehicleType = Record<string, unknown> & {
  id: string;
  name: string;
  capacityLabel: string;
  bodyLabel: string;
  illustration?: string;
  /** Selected into the catalogue a customer picks from. */
  active: boolean;
};

export type AdminVehicleRequest = Record<string, unknown> & {
  id: string;
  vehicleType: string;
  pickupPlace: string;
  dropPlace: string;
  material?: string | null;
  weightTons?: number | null;
  neededAt?: string | null;
  note?: string | null;
  status: string;
  /** `COMPANY` when the customer filed it on a company's behalf. */
  bookedFor?: 'SELF' | 'COMPANY' | null;
  companyName?: string | null;
  createdAt: string;
  company?: string | null;
  contactName?: string | null;
  mobile?: string | null;
  bookingId?: string | null;
  bookingReference?: string | null;
};

/** One request in full — adds the booking it became and that booking's papers. */
export type AdminVehicleRequestDetail = AdminVehicleRequest & {
  companyGstin?: string | null;
  companyAddress?: string | null;
  /** The company's person handing the load over — set on COMPANY requests. */
  senderName?: string | null;
  senderPhone?: string | null;
  customerMobile?: string | null;
  customerEmail?: string | null;
  customerAddress?: string | null;
  booking?: Record<string, unknown> | null;
  documents?: Array<Record<string, unknown>>;
};

export type AdminBooking = Record<string, unknown> & {
  id: string;
  reference?: string;
  status?: string;
  pickupPlace?: string;
  dropPlace?: string;
  vehicleType?: string;
  distanceKm?: number | null;
  pickupAt?: string;
  createdAt?: string;
  /** Joined by the API so the list can name the company without a second call. */
  customer?: { company?: string; contactName?: string } | null;
};

export type AdminDriver = Record<string, unknown> & {
  id: string;
  status?: string;
  /** The driver app's own state and its phone's warnings — absent from an older server. */
  appStatus?: DriverAppStatus | null;
  /**
   * The licence's expiry as kept on the driver (ISO). The DL document's own
   * `expiresAt` wins where it has one; this is the fallback for a driver whose
   * licence row predates the dates.
   */
  licenceValid?: string | null;
  /**
   * Licence and KYC papers, by kind — on the roster, the profile and the
   * available list the assign pickers read.
   */
  documents?: FleetDocument[];
};

/**
 * The trip a lorry is on, as the roster attaches it — scheduled or on the
 * road, not yet closed by the office. Null (or absent, on an older server)
 * for a lorry that is free.
 */
export type VehicleLiveTrip = {
  id: string;
  reference?: string | null;
  status?: string | null;
  deliveredAt?: string | null;
};

export type AdminVehicle = Record<string, unknown> & {
  id: string;
  /**
   * The plate, stored packed (`AP31XX1234`). The API has only ever sent
   * `registration`; this type said `registrationNumber`, which no route
   * returns, so a read of it was always `undefined`.
   */
  registration?: string;
  status?: string;
  /** RC / INS / FIT / PUC (and any photos and card backs), by kind. */
  documents?: FleetDocument[];
  /** The trip it is on, for the list's "On trip" line and Track. */
  liveTrip?: VehicleLiveTrip | null;
};

/**
 * One of a driver's or a vehicle's papers, as the API sends it.
 *
 * `issuedAt` is the "given date" printed on the paper and `expiresAt` its
 * "valid till" — both ISO strings, either of which may be missing on papers
 * filed before the dates were asked for. `health` is what the server computed
 * when the paper was *saved* and is not recomputed afterwards, so the review
 * screens read validity from `expiresAt` (see `utils/documentDates`).
 */
export type FleetDocument = {
  id: string;
  kind: string;
  number?: string | null;
  fileUrl?: string | null;
  issuedAt?: string | null;
  expiresAt?: string | null;
  health?: 'VALID' | 'EXPIRING' | 'EXPIRED' | string | null;
  reviewStatus?: 'APPROVED' | 'PENDING' | 'REJECTED' | string | null;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  reviewNote?: string | null;
};

/**
 * A paper's dates as a form sends them — `YYYY-MM-DD`, each only when set.
 *
 * The server checks them together (issued no later than today, expiring after
 * the issue) and answers a bad pair with a sentence meant for the operator.
 */
export type DocumentDateFields = { issuedAt?: string; expiresAt?: string };

/**
 * What "Approve all" did: how many papers it approved, and how many it left
 * pending because they have already expired — approving a lapsed licence or
 * policy is never what the office means — or because nothing is on file for
 * them yet (no scan and no number: the placeholders a new lorry or driver
 * starts with). Approving those made a lorry with no papers assignable.
 *
 * `skippedEmpty` is absent on an API from before that rule.
 */
export type ApproveAllResult = {
  approved: number;
  skippedExpired: number;
  skippedEmpty?: number;
};

export type AdminCustomer = Record<string, unknown> & {
  id: string;
  company?: string;
};

export type AdminTrip = Record<string, unknown> & {
  id: string;
  reference?: string;
  status?: string;
  /** Chosen by the office at approval; the column defaults to `BOTH`. */
  trackingSource?: TrackingSource;
  /** SIM tracking's own health — null unless the trip is tracked by SIM. */
  sim?: SimStatus | null;
};

/**
 * How a trip's SIM tracking is actually doing, as the API's `sim` block reports
 * it — the same shape the web admin reads. Four questions that fail
 * independently: consent, the journey opening, the feed staying fresh, and a
 * finished trip's journey closing.
 */
export type SimStatus = {
  active: boolean;
  journeyOpen: boolean;
  consentStatus: string | null;
  consentCheckedAt: string | null;
  consentAccepted: boolean;
  consentSteps?: string | null;
  lastFixAt: string | null;
  freshness: 'live' | 'late' | 'silent' | 'none';
  /** Finished trips only. False means tracking did not stop with the trip. */
  endedCleanly: boolean | null;
};

/** How fresh the SIM's own position is — the web's `SIM_FRESHNESS_LABEL`. */
export const SIM_FRESHNESS_LABEL: Record<SimStatus['freshness'], string> = {
  live: 'Reporting',
  late: 'Late',
  silent: 'Not reporting',
  none: 'No position yet',
};

/**
 * Where a trip's live position comes from: the driver's phone (`DRIVER`), the
 * lorry's GPS box (`VEHICLE`), or the driver's SIM via Freight Tiger (`SIM`).
 *
 * The backend's `TripTrackingSource`, spelled exactly as it validates it, so
 * an approval can only send a value the API accepts. `DRIVER` is the default
 * the API applies when nothing is sent. `BOTH` is legacy — kept so trips chosen
 * before the three single methods still read, never offered as a new choice.
 */
export type TrackingSource = 'DRIVER' | 'VEHICLE' | 'SIM' | 'BOTH';

/** What approving a booking sends: the pair to dispatch, and how to track it. */
export type ApproveBooking = {
  vehicleId: string;
  driverId: string;
  /** Says calling an off-duty driver back in is intended. */
  assignOffDuty?: boolean;
  trackingSource?: TrackingSource;
  /** Idle-halt alerts on this trip; minutes only when they are on (5–240). */
  haltEnabled?: boolean;
  haltMinutes?: number;
};

export type AdminDocument = Record<string, unknown> & {
  id: string;
  name?: string;
  kind?: string;
};

/** What New Trip sends to raise a booking on a customer's behalf. */
export type NewBooking = {
  customerId: string;
  pickupPlace: string;
  dropPlace: string;
  vehicleType: string;
  material: string;
  weightTons: number;
  pickupAt: string;
  /**
   * The full address and coordinates behind a chosen suggestion, when the
   * pickup/drop were picked from the autocomplete rather than typed. The
   * coordinates put the leg on the live tracking map and let the backend
   * measure it; all optional, since a hand-typed place has none of them.
   */
  pickupAddress?: string;
  pickupLat?: number;
  pickupLng?: number;
  dropAddress?: string;
  dropLat?: number;
  dropLng?: number;
  /** Who takes the load at the drop, and their ten-digit mobile — the person the driver rings. */
  receiverName?: string;
  receiverPhone?: string;
};

/**
 * What Add Customer (and the New Trip walk-in "Other") sends. Email and state
 * are optional to the API — a walk-in is identified by a name and a phone
 * number — though Add Customer, like the web form, insists on an email.
 *
 * Exactly `CreateCustomerDto`'s fields. The API refuses any field its DTO does
 * not declare (`forbidNonWhitelisted`), so a PAN, a designation or a business
 * type sent here would fail the whole create.
 */
export type NewCustomer = {
  company: string;
  contactName: string;
  mobile: string;
  email?: string;
  state?: string;
  gstin?: string;
  addressLine?: string;
  city?: string;
};

/**
 * What an edit may send — `UpdateCustomerDto`: the create fields, plus the
 * business type, which only the update takes (an account is created as a
 * COMPANY and set to INDIVIDUAL afterwards).
 */
export type CustomerUpdate = Partial<NewCustomer> & {
  businessType?: 'INDIVIDUAL' | 'COMPANY';
};

// --------------------------------------------------------------- services

export const bookingService = {
  list: (params?: Record<string, unknown>) =>
    listOf<AdminBooking>('/bookings', params),
  get: (id: string) => oneOf<AdminBooking>(`/bookings/${id}`),
  /** Raise a booking on a customer's behalf — the first half of New Trip. */
  create: async (body: NewBooking): Promise<AdminBooking> => {
    const { data } = await apiClient.post<AdminBooking>('/bookings', body);
    return data;
  },
  approve: async (id: string, body: ApproveBooking) => {
    const { data } = await apiClient.post(`/bookings/${id}/approve`, body);
    return data;
  },
  /**
   * Turn a booking down. `reason` is required by `RejectBookingDto` (3–300
   * characters) and the customer is told it — an optional reason here used to
   * send `{}` and come back as a 400.
   */
  reject: async (id: string, reason: string) => {
    const { data } = await apiClient.post(`/bookings/${id}/reject`, {
      reason: reason.trim(),
    });
    return data;
  },
};

/**
 * What Add New Driver sends.
 *
 * `licenceValid` is an ISO `YYYY-MM-DD` date, which is what `DateField`
 * produces and what the API parses into a Date.
 */
export type NewDriver = {
  name: string;
  mobile: string;
  email?: string;
  licenceNumber: string;
  licenceValid: string;
  /** The photograph taken on the Add Driver screen, once uploaded. */
  photoUrl?: string;
  address?: string;
};

/** What Add New Vehicle sends. */
export type NewVehicle = {
  registration: string;
  type: string;
  capacity: string;
  make: string;
  model: string;
  year: number;
  /** Stamped on the truck; optional, 6–32 characters (`CreateVehicleDto`). */
  chassisNumber?: string;
  /** Optional, 4–32 characters. */
  engineNumber?: string;
  driverId?: string;
  /** `AVAILABLE` / `MAINTENANCE` — the create DTO's optional `status`. */
  status?: string;
};

export const driverService = {
  page: (params?: Record<string, unknown>) => pageOf<AdminDriver>('/drivers', params),
  list: (params?: Record<string, unknown>) => listOf<AdminDriver>('/drivers', params),
  available: () => listOf<AdminDriver>('/drivers/available'),
  get: (id: string) => oneOf<AdminDriver>(`/drivers/${id}`),
  /** The driver app's live state — open, background, phone service, quiet, off. */
  appStatus: (id: string) => oneOf<DriverAppStatus | null>(`/drivers/${id}/status`),
  create: async (body: NewDriver): Promise<AdminDriver> => {
    const { data } = await apiClient.post<AdminDriver>('/drivers', body);
    return data;
  },
  update: async (
    id: string,
    body: Partial<NewDriver> & { status?: string },
  ): Promise<AdminDriver> => {
    const { data } = await apiClient.patch<AdminDriver>(`/drivers/${id}`, body);
    return data;
  },
  /**
   * Files a licence or KYC scan against a driver.
   *
   * Upserts by kind, so re-photographing an expired licence replaces the scan
   * rather than leaving two rows for the same paper. Answers the paper as
   * saved — its `id` is what Add Driver approves when the office filed only
   * the details it read off the card (null from a server that sent nothing).
   */
  saveDocument: async (
    driverId: string,
    body: DocumentDateFields & { kind: string; number?: string; fileUrl?: string },
  ): Promise<FleetDocument | null> => {
    const { data } = await apiClient.post<FleetDocument>(
      `/drivers/${driverId}/documents`,
      body,
    );
    return data && typeof data === 'object' && typeof data.id === 'string' ? data : null;
  },

  /**
   * A signed link to one of a driver's KYC scans.
   *
   * Driver papers live in the `DriverDocument` table and are reachable only by
   * their own driver-scoped route — `documentService.downloadUrl` serves the
   * shipment `Document` table and cannot find them (a driver-document id looked
   * up there is a 404, which is why the profile's scans would not open).
   */
  documentUrl: async (driverId: string, documentId: string): Promise<string> => {
    const { data } = await apiClient.get<{ url: string; name: string }>(
      `/drivers/${driverId}/documents/${documentId}/download`,
    );
    return data.url;
  },

  /**
   * Approve or reject one licence/KYC scan. Until every document is approved the
   * driver cannot be assigned a trip — the backend refuses it — so this is the
   * office's onboarding gate, the same one the web panel drives.
   *
   * Approving an expired paper is refused with a 400 whose message names the
   * paper and the day it lapsed; callers show that sentence as written.
   */
  reviewDocument: async (
    driverId: string,
    documentId: string,
    status: 'APPROVED' | 'REJECTED',
    note?: string,
  ): Promise<void> => {
    await apiClient.post(
      `/drivers/${driverId}/documents/${documentId}/review`,
      { status, ...(note ? { note } : {}) },
    );
  },

  /**
   * Approve every pending scan on this driver in one call. Expired papers are
   * left pending and counted in `skippedExpired`, so the screen can say which
   * still need a renewed document.
   */
  approveAllDocuments: async (driverId: string): Promise<ApproveAllResult> => {
    const { data } = await apiClient.post<ApproveAllResult>(
      `/drivers/${driverId}/documents/approve-all`,
    );
    return data;
  },
};

export const vehicleService = {
  page: (params?: Record<string, unknown>) => pageOf<AdminVehicle>('/vehicles', params),
  list: (params?: Record<string, unknown>) => listOf<AdminVehicle>('/vehicles', params),
  /**
   * Free vehicles, optionally only of the type the booking asked for.
   *
   * The server does the matching (a booking's "Mini Truck" against the fleet's
   * registered types, tolerant of the Feet/Ft spelling gap), so a booking for a
   * Mini Truck never offers a Bolero. Called with no type, it returns the whole
   * free fleet.
   */
  available: (type?: string) =>
    listOf<AdminVehicle>('/vehicles/available', type ? { type } : undefined),

  /**
   * The vehicle types the business actually offers.
   *
   * The Add Vehicle form carried its own hardcoded list — `Mini Truck`,
   * `14 Ft Truck`, `22 Ft Trailer` — and not one entry matched the `VehicleType`
   * catalogue the rest of the system runs on (`Tata Ace`, `Tata 407`,
   * `14 Feet Truck`, `Trailer`). A customer books `Tata Ace`; the office
   * registered lorries as `14 Ft Truck`; the two strings never met. Every
   * truck added through that screen was invisible to type filtering and to
   * anything matching a booking against the fleet.
   */
  types: () =>
    listOf<{ id: string; name: string; capacityLabel?: string }>(
      '/vehicles/types',
    ),

  /**
   * Every type, selected or not — the catalogue manager's view.
   *
   * `types` above serves the pickers and returns only what a customer may
   * currently book. Managing the catalogue means seeing the ones that have been
   * taken out of it too, to bring them back or correct their labels.
   */
  allTypes: () => listOf<AdminVehicleType>('/vehicles/types/all'),

  createType: async (body: {
    name: string;
    capacityLabel: string;
    bodyLabel: string;
    illustration?: string;
  }): Promise<AdminVehicleType> => {
    const { data } = await apiClient.post<AdminVehicleType>(
      '/vehicles/types',
      body,
    );
    return data;
  },

  /**
   * Edit a type, or select and deselect it from the customer's catalogue.
   *
   * Deselecting is not deleting: lorries and past bookings still name the type,
   * so it stays on the record and simply stops being offered.
   */
  updateType: async (
    id: string,
    body: Partial<{
      name: string;
      capacityLabel: string;
      bodyLabel: string;
      illustration: string;
      active: boolean;
    }>,
  ): Promise<AdminVehicleType> => {
    const { data } = await apiClient.patch<AdminVehicleType>(
      `/vehicles/types/${id}`,
      body,
    );
    return data;
  },
  get: (id: string) => oneOf<AdminVehicle>(`/vehicles/${id}`),
  create: async (body: NewVehicle): Promise<AdminVehicle> => {
    const { data } = await apiClient.post<AdminVehicle>('/vehicles', body);
    return data;
  },
  update: async (
    id: string,
    body: Omit<Partial<NewVehicle>, 'driverId'> & {
      status?: string;
      /** `null` unassigns the driver (`UpdateVehicleDto`). */
      driverId?: string | null;
    },
  ): Promise<AdminVehicle> => {
    const { data } = await apiClient.patch<AdminVehicle>(
      `/vehicles/${id}`,
      body,
    );
    return data;
  },
  /**
   * A signed link to one of this truck's papers (RC, insurance, fitness, PUC).
   *
   * Separate from `documentService.downloadUrl`: those are the shipment scans
   * in the `Document` table, while a vehicle's papers hang off the vehicle and
   * are served by the fleet routes.
   */
  documentUrl: async (id: string): Promise<string> => {
    const { data } = await apiClient.get<{ url: string; name: string }>(
      `/vehicles/documents/${id}/download`,
    );
    return data.url;
  },

  /**
   * Files a scan against one of a truck's papers.
   *
   * `PATCH` rather than `POST`, because the rows already exist: creating a
   * vehicle seeds one document per kind (RC, INS, FIT, PUC) with nothing
   * attached, and this fills one in. The id is the *document's*, which is why
   * the created vehicle has to be read for its documents before this can be
   * called.
   */
  saveDocument: async (
    documentId: string,
    body: DocumentDateFields & { fileUrl?: string; number?: string },
  ): Promise<void> => {
    await apiClient.patch(`/vehicles/documents/${documentId}`, body);
  },

  /**
   * Files a scan against a truck's paper by *kind*, creating the row when none
   * was seeded — how the back of a card is filed, as its own `${kind}_BACK`
   * record. `POST` on the vehicle rather than `PATCH` on a document id: the
   * back has no pre-seeded row to patch, so the server upserts by
   * `[vehicleId, kind]`, the same key the driver app writes against.
   */
  saveDocumentByKind: async (
    vehicleId: string,
    body: DocumentDateFields & { kind: string; fileUrl?: string; number?: string },
  ): Promise<void> => {
    await apiClient.post(`/vehicles/${vehicleId}/documents`, body);
  },

  /**
   * Approve or reject one of a truck's papers (RC, insurance, fitness, PUC) —
   * the office's verdict, the same review gate the driver KYC scans have and the
   * web panel drives. The id is the *document's*; the route hangs off `/vehicles`
   * rather than a vehicle id. An expired paper cannot be approved — the 400
   * carries the sentence to show.
   */
  reviewDocument: async (
    documentId: string,
    status: 'APPROVED' | 'REJECTED',
    note?: string,
  ): Promise<void> => {
    await apiClient.post(`/vehicles/documents/${documentId}/review`, {
      status,
      ...(note ? { note } : {}),
    });
  },

  /**
   * Approve every pending paper on this truck in one call. Expired papers are
   * left pending and counted in `skippedExpired`.
   */
  approveAllDocuments: async (vehicleId: string): Promise<ApproveAllResult> => {
    const { data } = await apiClient.post<ApproveAllResult>(
      `/vehicles/${vehicleId}/documents/approve-all`,
    );
    return data;
  },

  remove: (id: string) => apiClient.delete(`/vehicles/${id}`),
};

export const customerService = {
  page: (params?: Record<string, unknown>) => pageOf<AdminCustomer>('/customers', params),
  list: (params?: Record<string, unknown>) => listOf<AdminCustomer>('/customers', params),
  get: (id: string) => oneOf<AdminCustomer>(`/customers/${id}`),
  /** Add a customer to the roster — used by Add Customer and the walk-in flow. */
  create: async (body: NewCustomer): Promise<AdminCustomer> => {
    const { data } = await apiClient.post<AdminCustomer>('/customers', body);
    return data;
  },
  /**
   * Edit a customer's company/contact/GSTIN/address/business type — the Edit
   * Customer form, which sends only the fields that changed
   * (`customerEditChanges`), as the web profile does.
   */
  update: async (
    id: string,
    body: CustomerUpdate,
  ): Promise<AdminCustomer> => {
    const { data } = await apiClient.patch<AdminCustomer>(
      `/customers/${id}`,
      body,
    );
    return data;
  },
  /**
   * The office's KYC verdict on an account. A customer who signed up in the app
   * is unverified until this is set, and a trip cannot be assigned to their
   * booking until it is — the same gate the web panel uses.
   */
  verify: async (
    id: string,
    verified = true,
  ): Promise<{ id: string; verified: boolean }> => {
    const { data } = await apiClient.post<{ id: string; verified: boolean }>(
      `/customers/${id}/verify`,
      { verified },
    );
    return data;
  },
};

export const tripService = {
  page: (params?: Record<string, unknown>) => pageOf<AdminTrip>('/trips', params),
  list: (params?: Record<string, unknown>) => listOf<AdminTrip>('/trips', params),
  live: () => listOf<LiveTrip>('/trips/live'),
  get: (id: string) => oneOf<AdminTrip>(`/trips/${id}`),
  /*
   * The live position, distance and timeline for one trip.
   *
   * `listOf`, which this used, hands back `[]` for any object that has no
   * `items` — and this endpoint answers a single record shaped
   * `{ reference, status, distanceKm, coveredKm, progress, location, events }`.
   * So the call resolved to an empty array every time, with no error to
   * notice: a screen asking where the lorry is was told nothing, silently.
   */
  tracking: (id: string) => oneOf<TripTracking>(`/trips/${id}/tracking`),
  /**
   * The trip's planned road (pickup → drop), as an encoded polyline — fetched
   * once per trip and cached by `useTripRoute`; each tracking read then carries
   * only the small `routeProgress` marker saying where to split it. Null (an
   * empty body) when the booking has no coordinates to route between.
   */
  route: (id: string) => oneOf<TripRoute | null | ''>(`/trips/${id}/route`),
  /**
   * Move a live trip to another driver, another vehicle, or both.
   *
   * The office's escape hatch for a breakdown or a driver who cannot continue.
   * The endpoint always needs a `driverId`, so a vehicle-only swap sends the
   * trip's current driver unchanged; it refuses a driver or lorry already on
   * another live trip, and frees whatever is replaced.
   */
  reassign: async (
    id: string,
    body: { driverId: string; vehicleId?: string },
  ) => {
    const { data } = await apiClient.post(`/trips/${id}/reassign`, body);
    return data;
  },

  /**
   * Switch where a live trip's position comes from — the driver's phone, the
   * lorry's GPS box, or both.
   *
   * Chosen at approval; this is the office changing its mind mid-route, for a
   * phone that died or a box that went quiet. The server allows it only while
   * the trip is on the road (scheduled or in transit, not yet handed over),
   * refuses `VEHICLE` for a lorry whose box is not reporting, and treats the
   * current value as a no-op. Its refusals are sentences meant for the office,
   * so callers show `error.message` as it comes. Answers the updated trip, the
   * same shape as `get`; each real change adds a TRACKING_CHANGED event.
   */
  updateTrackingSource: async (
    id: string,
    trackingSource: TrackingSource,
  ): Promise<AdminTrip> => {
    const { data } = await apiClient.patch<AdminTrip>(
      `/trips/${id}/tracking-source`,
      { trackingSource },
    );
    return data;
  },

  /** Re-read the driver's SIM consent from Freight Tiger and keep it. */
  recheckSimConsent: async (id: string): Promise<AdminTrip> => {
    const { data } = await apiClient.post<AdminTrip>(
      `/trips/${id}/sim-tracking/recheck`,
    );
    return data;
  },

  /** Ask the driver again for SIM consent; `sent` says if anything went out. */
  resendSimConsent: async (id: string): Promise<{ sent: boolean }> => {
    const { data } = await apiClient.post<{ sent: boolean }>(
      `/trips/${id}/sim-tracking/resend`,
    );
    return data;
  },

  /** Stop Freight Tiger tracking the driver's SIM for this trip. */
  closeSimJourney: async (id: string): Promise<AdminTrip> => {
    const { data } = await apiClient.post<AdminTrip>(
      `/trips/${id}/sim-tracking/close`,
    );
    return data;
  },

  /** File a scan or photo against the trip (waybill, e-way, invoice, LR, loading photo). */
  attachDocument: async (
    id: string,
    body: { name: string; kind: string; fileUrl: string; sizeBytes?: number },
  ) => {
    const { data } = await apiClient.post(`/trips/${id}/documents`, body);
    return data;
  },

  /**
   * Correct one of the trip's documents — rename it, file it under another
   * kind, or swap the file (a URL `POST /uploads` gave back) — at any stage,
   * completed trips included. Only the fields sent change. After the delivery
   * the server logs each real change on the timeline (`DOCUMENTS_UPDATED`)
   * with who made it. Refused (404) for a paper that is not the trip's own —
   * the customer's booking scans are theirs.
   */
  updateDocument: async (
    id: string,
    documentId: string,
    body: { name?: string; kind?: string; fileUrl?: string; sizeBytes?: number },
  ): Promise<AdminDocument> => {
    const { data } = await apiClient.patch<AdminDocument>(
      `/trips/${id}/documents/${documentId}`,
      body,
    );
    return data;
  },

  /** Remove one of the trip's documents, completed trips included (logged once delivered). */
  removeDocument: async (id: string, documentId: string) => {
    const { data } = await apiClient.delete<{ id: string; deleted: boolean }>(
      `/trips/${id}/documents/${documentId}`,
    );
    return data;
  },

  /**
   * The whole trip, to replay: the cleaned path from start to hand-over, the
   * stoppages, halts, both ends, the planned road and a summary. Read through
   * `readReplay` (utils/replay), which checks every field.
   */
  replay: (id: string) => oneOf<unknown>(`/trips/${id}/replay`),

  /**
   * The office confirming the load is on the lorry — what the driver app's
   * "Confirm Pickup" does. Files the pickup milestone (with the weight, when
   * known) and then closes the loading; the API files the milestone once, so
   * this is safe to repeat. The milestone is what unlocks Mark as delivered.
   */
  pickupComplete: async (id: string, loadedTons?: number) => {
    await apiClient.post(`/trips/${id}/event`, {
      stage: 'PICKUP_COMPLETED',
      note:
        loadedTons !== undefined
          ? `Loaded ${loadedTons} Ton · Confirmed by the office`
          : 'Confirmed by the office',
    });
    const { data } = await apiClient.post(
      `/trips/${id}/pickup-complete`,
      loadedTons !== undefined ? { loadedTons } : {},
    );
    return data;
  },

  /** Start a scheduled trip — moves it to IN_TRANSIT and marks it on the road. */
  start: async (id: string) => {
    const { data } = await apiClient.post(`/trips/${id}/start`, {});
    return data;
  },

  /**
   * Record the delivery from the office — the driver's half, for a run
   * finished on a phone with no signal. Needs who received the load.
   *
   * It does not close the trip: it stays IN_TRANSIT with `deliveredAt` set,
   * the vehicle and driver still on it, until the customer confirms and the
   * office approves (`approveCompletion`).
   */
  complete: async (
    id: string,
    body: {
      receiverName: string;
      receiverPhone?: string;
      remarks?: string;
    },
  ) => {
    const { data } = await apiClient.post(`/trips/${id}/complete`, body);
    return data;
  },

  /**
   * The office's sign-off — the last of the three, and the one that closes it.
   *
   * A trip is complete only when the driver has delivered, the customer has
   * confirmed and the office approves. The server refuses this until the
   * first two are in (a trip delivered before that rule can still be signed
   * off alone); success moves it to DELIVERED, completes the booking and frees
   * the vehicle and driver. Approving twice is a double-tap, not an error.
   */
  approveCompletion: async (id: string, note?: string) => {
    const { data } = await apiClient.post(
      `/trips/${id}/approve-completion`,
      note?.trim() ? { note: note.trim() } : {},
    );
    return data;
  },

  /**
   * The customer's confirmation, recorded by the office — they confirmed on a
   * call, or have no app. The note (who confirmed, and how; 5–300 characters)
   * is required, and is what the timeline shows in place of their own tick.
   */
  confirmForCustomer: async (id: string, note: string) => {
    const { data } = await apiClient.post(
      `/trips/${id}/customer-confirmation`,
      { note: note.trim() },
    );
    return data;
  },

  /**
   * The conversation on the customer's delivery report, oldest first, and
   * whether a reported problem is resolved. See `utils/reportReplies.ts`.
   */
  reportThread: async (id: string): Promise<ReportThread> => {
    const { data } = await apiClient.get(`/trips/${id}/report-replies`);
    return threadOf(data);
  },

  /**
   * The office replies to the customer's delivery report — the customer is
   * notified in their app. `resolve` also marks a reported problem resolved.
   * Refused until the customer has confirmed the trip.
   */
  replyToReport: async (
    id: string,
    message: string,
    resolve = false,
  ): Promise<ReportThread> => {
    const { data } = await apiClient.post(`/trips/${id}/report-replies`, {
      message: message.trim(),
      ...(resolve ? { resolve: true } : null),
    });
    return threadOf(data);
  },

  /**
   * Marks the customer's reported problem resolved (they are told), or opens
   * it again.
   */
  setReportResolved: async (
    id: string,
    resolved: boolean,
  ): Promise<ReportThread> => {
    const { data } = await apiClient.post(
      `/trips/${id}/report-replies/resolve`,
      { resolved },
    );
    return threadOf(data);
  },

  /** Cancel a live trip with a reason — frees the vehicle and driver. */
  cancel: async (id: string, reason: string) => {
    const { data } = await apiClient.post(`/trips/${id}/cancel`, { reason });
    return data;
  },

  /**
   * A trip's money — revenue, payments received and running costs, in one
   * read. Every answer below goes through `financeOf`, so a missing figure is
   * a zero and a missing list is empty rather than a crash on the screen.
   */
  finance: async (id: string): Promise<TripFinance> => {
    const { data } = await apiClient.get<unknown>(`/trips/${id}/finance`);
    return financeOf(data);
  },

  /** Record a payment received against a trip; returns the updated finance. */
  addPayment: async (id: string, body: TripPaymentInput): Promise<TripFinance> => {
    const { data } = await apiClient.post<unknown>(
      `/trips/${id}/payments`,
      body,
    );
    return financeOf(data);
  },

  /** Book a running cost (fuel, oil, toll…) against a trip. */
  addExpense: async (id: string, body: TripExpenseInput): Promise<TripFinance> => {
    const { data } = await apiClient.post<unknown>(
      `/trips/${id}/expenses`,
      body,
    );
    return financeOf(data);
  },

  /**
   * Every paper asked for on the trip — by the driver or the office, of the
   * customer or the office — newest first, answered ones carrying the file.
   */
  documentRequestHistory: (id: string) =>
    listOf<TripDocumentRequest>(`/trips/${id}/document-requests/history`),

  /**
   * The office asking the customer for papers — one pending request per type,
   * and the customer is notified. Refused for a cancelled trip.
   */
  requestDocuments: async (
    id: string,
    documentTypes: string[],
    note?: string,
  ) => {
    const { data } = await apiClient.post<{
      ok: true;
      requests: Array<{ id: string; documentType: string }>;
    }>(`/trips/${id}/document-requests`, {
      documentTypes,
      // Left out rather than sent empty — the note is optional.
      ...(note?.trim() ? { note: note.trim() } : {}),
    });
    return data;
  },

  /** Withdraw a request still pending — the customer stops being asked for it. */
  cancelDocumentRequest: async (id: string, requestId: string) => {
    const { data } = await apiClient.post<{ ok: true }>(
      `/trips/${id}/document-requests/${requestId}/cancel`,
      {},
    );
    return data;
  },
};

/** One paper asked for on a trip, as `/trips/:id/document-requests/history` lists it. */
export interface TripDocumentRequest {
  id: string;
  /** Free text — `E-way bill`, `Invoice`, or whatever the asker typed. */
  documentType: string;
  note: string | null;
  /** Who has to hand the paper over. */
  requestedFrom: 'customer' | 'office';
  requestedBy: 'driver' | 'office';
  /** `CANCELLED` = withdrawn by the office before it was answered. */
  status: 'PENDING' | 'FULFILLED' | 'CANCELLED';
  createdAt: string;
  fulfilledAt: string | null;
  /** The document that answered it, once fulfilled. */
  documentId: string | null;
  documentName: string | null;
  /** Signed, so it opens without a bearer token. */
  documentUrl: string | null;
}

export interface TripPaymentInput {
  mode: string;
  amount: number;
  paidAt: string;
  reference?: string;
  note?: string;
}
export interface TripExpenseInput {
  category: string;
  amount: number;
  spentAt: string;
  note?: string;
}
export interface TripPaymentRow {
  id: string;
  mode: string;
  amount: string;
  reference: string | null;
  note: string | null;
  paidAt: string;
}
export interface TripExpenseRow {
  id: string;
  category: string;
  amount: string;
  note: string | null;
  spentAt: string;
}
/** What `/trips/:id/finance` answers. */
export interface TripFinance {
  revenue: number;
  gst: number;
  received: number;
  balance: number;
  expenses: number;
  net: number;
  paymentMethod: string | null;
  payments: {
    items: TripPaymentRow[];
    total: number;
    count: number;
    byMode: Record<string, number>;
  };
  costs: {
    items: TripExpenseRow[];
    total: number;
    count: number;
    byCategory: Record<string, number>;
  };
}

/** A finite number, or 0 — money sums can arrive as strings or nulls. */
const financeNum = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * `/trips/:id/finance` (and the payment and expense writes, which answer the
 * same), checked.
 *
 * These were typed as `TripFinance` and returned as they came, so an error
 * body or an older server's shape reached the Trip Finance screen, which read
 * `payments.items.map` and `costs.byCategory` off it and threw. Every figure
 * is a number, every list a list of well-formed rows, every tally an object of
 * numbers.
 */
export function financeOf(data: unknown): TripFinance {
  const row = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const block = (value: unknown) =>
    (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const tally = (value: unknown): Record<string, number> =>
    Object.fromEntries(
      Object.entries(block(value)).map(([key, amount]) => [key, financeNum(amount)]),
    );
  const rows = (value: unknown) =>
    (Array.isArray(value) ? value : []).filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string',
    );
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value ? value : null;
  const payments = block(row.payments);
  const costs = block(row.costs);
  const paymentItems: TripPaymentRow[] = rows(payments.items).map(p => ({
    id: String(p.id),
    mode: String(p.mode ?? ''),
    amount: String(p.amount ?? '0'),
    reference: text(p.reference),
    note: text(p.note),
    paidAt: String(p.paidAt ?? ''),
  }));
  const costItems: TripExpenseRow[] = rows(costs.items).map(c => ({
    id: String(c.id),
    category: String(c.category ?? ''),
    amount: String(c.amount ?? '0'),
    note: text(c.note),
    spentAt: String(c.spentAt ?? ''),
  }));
  return {
    revenue: financeNum(row.revenue),
    gst: financeNum(row.gst),
    received: financeNum(row.received),
    balance: financeNum(row.balance),
    expenses: financeNum(row.expenses),
    net: financeNum(row.net),
    paymentMethod: text(row.paymentMethod),
    payments: {
      items: paymentItems,
      total: financeNum(payments.total),
      count: payments.count == null ? paymentItems.length : financeNum(payments.count),
      byMode: tally(payments.byMode),
    },
    costs: {
      items: costItems,
      total: financeNum(costs.total),
      count: costs.count == null ? costItems.length : financeNum(costs.count),
      byCategory: tally(costs.byCategory),
    },
  };
}

/**
 * A place the lorry sat still too long — a breakdown, a meal or a night halt.
 *
 * The tracking endpoint rolls consecutive still fixes into one of these; the
 * map drops a pin on each so the office can see where the trip stopped, and
 * for how long.
 */
export interface Halt {
  lat: number;
  lng: number;
  startedAt: string;
  /** `null` while the lorry is still stopped here. */
  endedAt: string | null;
  /** `true` = still parked here right now. */
  ongoing: boolean;
  /** How long it has sat, in whole minutes. */
  minutes: number;
  /** `auto` = spotted from the GPS trail; `manual` = the driver logged it. */
  source?: 'auto' | 'manual';
  /** A driver-logged halt carries the reason, place, note and camera photos. */
  reason?: string | null;
  place?: string | null;
  note?: string | null;
  photos?: string[];
}

/**
 * A trip's distance picture, worked out on the server — the one shape the
 * trip detail, the tracking read and each row of the live board all carry.
 *
 * Screens read it through `distanceOf` (utils/distance), which also builds it
 * from the older flat fields for a response that predates it.
 */
export type TripDistance = {
  /** Pickup to drop by road. Null only when nothing could be worked out. */
  plannedKm: number | null;
  /** The planned figure is a straight-line estimate, not a route — show `≈`. */
  plannedEstimated: boolean;
  /** Measured since the load went on board (phone and vehicle GPS), 1 decimal. */
  coveredKm: number;
  /** Left to the drop; 0 once there. Null when there is no planned figure. */
  remainingKm: number | null;
  /** Whole percent, 0–100. At most 99 until delivered; 100 once delivered. */
  percent: number;
  /** When the lorry should reach the drop. Null when not moving or delivered. */
  etaAt: string | null;
  etaMinutes: number | null;
  /** The moving pace the ETA used. */
  paceKph: number | null;
  stage: 'scheduled' | 'to-pickup' | 'on-the-way' | 'arriving' | 'delivered';
};

/**
 * Where the lorry is along its planned road — the point the maps split the
 * route line at: driven in green up to it, still to go in navy after it.
 *
 * The split lies on the segment `points[index]` → `points[index + 1]` of the
 * route whose `version` it names; before pickup it sits at the start, once
 * delivered at the end.
 */
export type RouteProgress = {
  /** Which route this belongs to — refetch the route when it changes. */
  version: string;
  index: number;
  lat: number;
  lng: number;
  /** How far along the planned road the split is. */
  alongKm: number;
  /** The planned road's whole length. */
  lengthKm: number;
};

/** What `/trips/:id/route` answers: the planned road, fetched once per trip. */
export type TripRoute = {
  version: string;
  /** Google encoded polyline, pickup → drop. */
  polyline: string;
  lengthKm: number;
};

/** What `/trips/:id/tracking` answers — the live board for one trip. */
export interface TripTracking {
  reference: string;
  status: string;
  /** Legacy flat figures, kept for older builds — read `distance` instead. */
  distanceKm: number;
  coveredKm: number;
  /** Whole percent, already rounded by the API. Legacy — see `distance`. */
  progress: number;
  /** Planned, covered, remaining, percent and an ETA at the lorry's recent pace. */
  distance?: TripDistance;
  /** Where to split the planned route line; null when the trip has no route. */
  routeProgress?: RouteProgress | null;
  /**
   * The lorry's position: `null` until it reports. The contract keeps the last
   * known one here once it is stale (see `stale`); an older server nulled it
   * and moved the point to `lastSeen`. Read both through `trackingFixOf`.
   */
  location: {
    lat: number;
    lng: number;
    recordedAt: string;
    /** Which feed placed it — the lorry's unit or the driver's phone. */
    source?: 'tracker' | 'app' | 'last-known' | 'sim';
    heading?: number | null;
  } | null;
  /** Where the lorry was last placed, when too old to be `location` (older server). */
  lastSeen?: {
    lat: number;
    lng: number;
    recordedAt: string;
    source?: 'tracker' | 'app' | 'last-known' | 'sim';
  } | null;
  /** ISO of the newest reading from either feed. */
  lastSeenAt?: string | null;
  /** That reading is older than half an hour (or there is none). */
  stale?: boolean;
  /**
   * The timeline, as the API sends it — stamped `occurredAt`. This type said
   * `createdAt`, which no event has ever carried.
   */
  events: Array<{
    id: string;
    tripId?: string;
    stage: string;
    label: string;
    note?: string | null;
    occurredAt: string;
  }>;
  /**
   * Whether the lorry is off its planned road and whether the office agreed
   * to it — read through `deviationOf` (utils/tripAlerts).
   */
  deviation?: {
    off: boolean;
    since: string | null;
    allowed: boolean;
    limitMeters: number;
    hasRoute: boolean;
  };
  /**
   * Where the lorry sat still too long along the way. Empty when it has kept
   * moving — an unstarted or freely-running trip has no halts.
   */
  halts: Halt[];
}

/**
 * What `/trips/live` answers — a projection, not a whole trip.
 *
 * Typed separately from `AdminTrip` because it is a different shape: the
 * office's live map needs the plate, the driver and the last fix, and none of
 * the booking detail a trip carries. Typing it as `AdminTrip` meant every
 * field arrived as `unknown` and the screen could not read one without a cast.
 *
 * The board carries two kinds of row. A trip on the road is `SCHEDULED` or
 * `IN_TRANSIT`. An `IDLE` row is a tracked lorry that is *not* on an open
 * trip — parked but located — so it has no real trip: its `tripId` is the
 * synthetic `veh:<vehicleId>` (unique, fine as a key, never a trip to open),
 * its `reference` is `—`, `driver` is whoever is assigned to the truck (or
 * `—`), and it carries no leg, separation or delivery.
 */
export type LiveTrip = {
  tripId: string;
  /** The truck, so Vehicle Details can find its running trip. */
  vehicleId?: string;
  reference?: string;
  status?: 'SCHEDULED' | 'IN_TRANSIT' | 'IDLE';
  registration?: string;
  driver?: string;
  /** `Kondapur → Srikakulam` — the one-line form, for a tight row. */
  route?: string;
  /**
   * The two ends on their own, and their full addresses when the booking was
   * placed from a map suggestion. A card that lays the leg out as a column
   * uses these rather than splitting `route` back apart on its arrow.
   */
  pickupPlace?: string;
  dropPlace?: string;
  pickupAddress?: string | null;
  dropAddress?: string | null;
  /** Legacy flat figures, kept for older builds — read `distance` instead. */
  distanceKm?: number;
  coveredKm?: number;
  /** The trip's distance summary; its ETA assumes a typical 40 km/h. */
  distance?: TripDistance;
  /**
   * The last known position — kept once it goes stale (see `stale`), null
   * only when nothing has ever reported. A server that predates the contract
   * still drops a fix too old to be a whereabouts, leaving `lastPingAt`.
   */
  location?: { lat: number; lng: number } | null;
  /** ISO of the newest reading from either feed; null when there has never been one. */
  lastSeenAt?: string | null;
  /**
   * That reading is older than half an hour (or there is none): `location` is
   * where the lorry was, drawn grey with when it was last heard from.
   */
  stale?: boolean;
  /** The leg's two ends, when the booking was placed from a map suggestion. */
  pickup?: { lat: number; lng: number } | null;
  drop?: { lat: number; lng: number } | null;
  lastPingAt?: string | null;
  /**
   * What the tracker on the lorry reports, and the phone cannot.
   *
   * `source` says which of the two the position came from; the rest are only
   * present when it came from the vehicle's own unit. A heading is what lets
   * the map point the truck the way it is actually facing rather than drawing
   * every lorry identically.
   */
  source?: 'tracker' | 'app' | 'last-known' | 'sim';
  speedKmph?: number | null;
  heading?: number | null;
  ignition?: boolean | null;
  gpsAccurate?: boolean | null;
  /**
   * What the lorry's GPS unit says it is doing, judged on the server from
   * ground actually covered between readings — not from the trip's status.
   * Null when the position came from the phone, which has no such verdict.
   */
  motion?: 'moving' | 'idling' | 'parked' | 'not_reporting' | null;
  /**
   * The driver's phone and the lorry's GPS unit have been more than 100 m
   * apart for a few minutes, and the office has been alerted. Null while they
   * agree, or while either is not reporting.
   */
  separation?: { metres: number; since: string; place: string | null } | null;
  /**
   * Set once the load is handed over. The trip stays open until the customer
   * confirms and the office approves, but the lorry is done — trailing stops,
   * and standing at the drop is expected rather than a stop to chase.
   */
  deliveredAt?: string | null;
  /** The driver app's own state, and what on the phone is against it (`utils/driverStatus`). */
  appStatus?: DriverAppStatus | null;
};

export const documentService = {
  list: (params?: Record<string, unknown>) =>
    listOf<AdminDocument>('/documents', params),
  get: (id: string) => oneOf<AdminDocument>(`/documents/${id}`),

  /**
   * A link the phone can open for one stored document.
   *
   * `GET /documents/:id/download` answers with a *signed* link rather than the
   * stored path: `/uploads/:name` is guarded, and the system viewer this is
   * handed to sends no bearer token. The signature authorises that one file
   * for an hour, which is what makes opening it possible at all.
   */
  downloadUrl: async (id: string): Promise<string> => {
    const { data } = await apiClient.get<{ url: string; name: string }>(
      `/documents/${id}/download`,
    );
    return data.url;
  },

  /**
   * The proof-of-delivery photographs the driver took, ready to display.
   *
   * Two calls per photo is deliberate: the list carries `fileUrl`, but that is
   * the guarded `/uploads/:name` path and `<Image>` sends no Authorization
   * header — pointing a thumbnail at it returns 401 and renders as a grey box.
   * Each one is exchanged for a signed link that authorises just that file.
   */
  podPhotos: async (
    tripId: string,
  ): Promise<Array<{ id: string; name: string; url: string }>> => {
    /*
     * `limit` named: the list pages, and left out the server sends its default
     * ten — a delivery with more photos than that showed only the first ten.
     * 100 is the most the API serves in one page.
     */
    const rows = await listOf<AdminDocument>('/documents', {
      tripId,
      kind: 'POD',
      limit: 100,
    });
    const signed = await Promise.all(
      rows.map(async row => {
        try {
          return {
            id: row.id,
            name: String(row.name ?? 'Photo'),
            url: await documentService.downloadUrl(row.id),
          };
        } catch {
          // One unreadable file must not blank the whole proof.
          return null;
        }
      }),
    );
    return signed.filter((row): row is { id: string; name: string; url: string } => row !== null);
  },
};

/** What the office is writing to, as `POST /notifications` names them. */
export type NotifyAudience =
  | 'DRIVER'
  | 'CUSTOMER'
  | 'OWNER'
  | 'MANAGER'
  | 'DISPATCHER';

/**
 * A notification the office writes itself.
 *
 * Addressed to a role, never to one account: the endpoint takes an audience,
 * and a free-text user id would be a way to message somebody by guessing a
 * `cuid`. `imageUrl` is a full `http(s)` address — the handset fetches the
 * picture itself, with no session — which is what `POST /uploads` hands back.
 */
export type NewNotification = {
  audience: NotifyAudience;
  category?: string;
  title: string;
  detail: string;
  link?: string;
  imageUrl?: string;
};

/**
 * The customer app's "Request a Vehicle" queue, as the office sees it.
 *
 * A customer files one of these when the lorry they need is not in the
 * catalogue — a 32-footer, a Bajaj auto. The web panel has had a screen for
 * this since the queue existed; this app had none, so an operator working from
 * their phone could not see a request at all, let alone answer one.
 */
export const vehicleRequestService = {
  /**
   * The queue, optionally one status. The API answers `{ items, counts }` —
   * the per-status tally at the top level, not under `meta` — so it is read
   * here rather than through `pageOf`, which looked for `meta` and lost the
   * counts.
   */
  list: async (
    status?: string,
  ): Promise<{ items: AdminVehicleRequest[]; meta: PageMeta }> => {
    const { data } = await apiClient.get<{
      items?: AdminVehicleRequest[];
      counts?: Record<string, number>;
    }>('/vehicle-requests', status ? { params: { status } } : undefined);
    const items = Array.isArray(data?.items) ? data.items : [];
    return { items, meta: { total: items.length, counts: data?.counts ?? {} } };
  },

  /** One request with its booking and papers — the details screen. */
  get: (id: string) =>
    oneOf<AdminVehicleRequestDetail>(`/vehicle-requests/${id}`),

  /**
   * Answer it: quote, confirm into a booking, close, or cancel.
   *
   * `note` is what the customer reads on their request screen, so it is the
   * office's actual reply rather than an internal remark.
   */
  setStatus: async (id: string, status: string, note?: string) => {
    const { data } = await apiClient.patch(`/vehicle-requests/${id}`, {
      status,
      ...(note ? { note } : {}),
    });
    return data;
  },
};

export const notificationService = {
  list: () => listOf<Record<string, unknown>>('/notifications'),
  /**
   * `POST /notifications` — sends one from the office.
   *
   * The API allows this to the owner and managers only, so a screen offering it
   * checks the signed-in role first rather than letting the send answer 403.
   */
  send: async (body: NewNotification): Promise<Record<string, unknown>> => {
    const { data } = await apiClient.post<Record<string, unknown>>(
      '/notifications',
      body,
    );
    return data;
  },
  unreadCount: async (): Promise<number> => {
    const { data } = await apiClient.get<{ count: number }>(
      '/notifications/unread-count',
    );
    return data?.count ?? 0;
  },
  markRead: (id: string) => apiClient.post(`/notifications/${id}/read`, {}),
  markAllRead: () => apiClient.post('/notifications/read-all', {}),
};
