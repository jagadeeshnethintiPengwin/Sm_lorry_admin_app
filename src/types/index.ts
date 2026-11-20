/** Domain model for the SMT owner/admin app. */

export type VehicleStatus = 'active' | 'on_trip' | 'maintenance' | 'idle';

export type Vehicle = {
  id: string;
  registration: string;
  model: string;
  capacity: string;
  status: VehicleStatus;
  statusLabel: string;
  driverName?: string;
  /** e.g. `Docs valid` / `RC expiring in 12 days`. */
  docNote?: string;
};

export type DriverStatus = 'on_trip' | 'available' | 'off_duty' | 'pending';

export type Driver = {
  id: string;
  name: string;
  initials: string;
  mobile: string;
  licence: string;
  status: DriverStatus;
  statusLabel: string;
  rating?: number;
  tripCount?: number;
  vehicle?: string;
};

export type CustomerAccount = {
  id: string;
  name: string;
  initials: string;
  company?: string;
  mobile: string;
  gstin?: string;
  tripCount: number;
  /** `₹4.2L` style lifetime value shown on the list row. */
  lifetimeValue?: string;
};

export type BookingStatus =
  | 'new'
  | 'under_review'
  | 'approved'
  | 'assigned'
  | 'rejected';

export type Booking = {
  id: string;
  reference: string;
  customerName: string;
  origin: string;
  destination: string;
  material: string;
  weight: string;
  vehicleType: string;
  pickupAt: string;
  status: BookingStatus;
  statusLabel: string;
};

export type TripStatus =
  | 'scheduled'
  | 'loading'
  | 'in_transit'
  | 'reached_drop'
  | 'delivered';

export type Trip = {
  id: string;
  reference: string;
  origin: string;
  destination: string;
  driverName: string;
  vehicleRegistration: string;
  status: TripStatus;
  statusLabel: string;
  /** Percent of the route covered — drives the progress rail. */
  progress: number;
  distanceCovered?: string;
  eta?: string;
};

export type TimelineState = 'done' | 'current' | 'pending';

export type TripEvent = {
  key: string;
  label: string;
  detail?: string;
  state: TimelineState;
};

export type DocumentKind =
  | 'rc'
  | 'insurance'
  | 'permit'
  | 'fitness'
  | 'puc'
  | 'licence'
  | 'waybill'
  | 'eway'
  | 'invoice'
  | 'pod';

export type FleetDocument = {
  id: string;
  name: string;
  kind: DocumentKind;
  owner: string;
  meta: string;
  /** `valid` · `expiring` · `expired` — drives the chip colour. */
  state: 'valid' | 'expiring' | 'expired';
  stateLabel: string;
};

export type AdminNotification = {
  id: string;
  title: string;
  body: string;
  time: string;
  kind: 'booking' | 'trip' | 'document' | 'driver' | 'system';
  unread: boolean;
  /** A picture the notification carries, shown below the message, or null. */
  imageUrl?: string | null;
};

/**
 * The company section of Settings, as `GET /owner/profile` nests it under
 * `company` (and `PUT /settings/company` writes it). Null until the office has
 * saved one.
 */
export type CompanyProfile = {
  name?: string;
  gstin?: string;
  email?: string;
  mobile?: string;
  address?: string;
  city?: string;
  state?: string;
};

/**
 * The signed-in admin, exactly as the API sends it.
 *
 * Sign-in (`otp/verify`, `login`, `login/verify`, `pin/*`) answers
 * `{ id, name, mobile, email, role }`; `GET /owner/profile` answers the same
 * five fields plus `company`. This type used to promise `initials`,
 * `businessName`, `gstin`, `pan` and `address` too — none of which any of
 * those routes has ever sent, so a screen reading them always got
 * `undefined`. Initials come from `name`; the GSTIN and address live on
 * `company`.
 */
export type OwnerProfile = {
  id: string;
  name: string;
  mobile: string;
  email?: string | null;
  /**
   * The server's role for this account — `OWNER` for every admin now.
   *
   * There are no roles in the product any more: every admin has full access,
   * and the app calls everyone "Admin" rather than showing this value. It is
   * still sent on sign-in and on `GET /owner/profile`, and the few permission
   * checks that read it (sending a notification) pass for every admin.
   */
  role?: string;
  /** Only on `GET /owner/profile` — the session's profile carries none. */
  company?: CompanyProfile | null;
  /**
   * Never sent by the API. Kept optional only so the one screen still reading
   * it (`LogoutConfirmScreen`, as a fallback after `name`) compiles; derive
   * initials from `name` instead.
   *
   * @deprecated
   */
  initials?: string;
};

/**
 * What `PUT /owner/profile` accepts — the three fields `UpdateStaffProfileDto`
 * declares. The API rejects any other key (`forbidNonWhitelisted`), so the
 * whole profile can never be sent back as the body.
 */
export type OwnerProfileChanges = {
  name?: string;
  mobile?: string;
  email?: string;
};
