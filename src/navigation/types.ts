import type { NavigatorScreenParams } from '@react-navigation/native';

import type { StaffRow } from '@services/staff.service';
import type { FleetTone } from '@utils/liveFleet';
import type { TripEntity } from '@utils/tripSuggest';

/** Bottom tabs — `.tabs` in the mock (Home / Vehicles / Drivers / Bookings / Menu). */
export type TabParamList = {
  Home: undefined;
  Vehicles: undefined;
  Drivers: undefined;
  /**
   * `tab` opens the list on a particular bucket.
   *
   * Approving a booking moves it out of Pending, and the operator was returned
   * to Pending — where it is now correctly absent — with nothing to show that
   * the approval had worked. The decision screen names the bucket its outcome
   * landed in, so the result is on screen when they arrive.
   */
  Bookings:
    | { tab?: 'pending' | 'approved' | 'completed' | 'cancelled' | 'rejected' }
    | undefined;
  Menu: undefined;
};

/** Section 01 — Authentication. */
export type AuthStackParamList = {
  Splash: undefined;
  /**
   * `notice` is one line above the form saying why they are here — the server
   * ended the session mid-use (see `returnToSignIn`), not the operator.
   */
  Login: { notice?: string } | undefined;
  /**
   * `verificationId` travels with the number.
   *
   * The OTP screen used to post the literal `'mock-verification'`, because the
   * id the API returns from `otp/send` had nowhere to live — so verification
   * was checked against a challenge that does not exist.
   *
   * `devCode` is only ever present outside production, where the API returns
   * the code in the response so the panel can be driven without an SMS gateway.
   */
  OtpVerification: {
    mobile: string;
    verificationId: string;
    devCode?: string;
    /**
     * Where a verified code leads.
     *
     * The same screen serves signing in and proving a number before a PIN is
     * replaced, and only the caller knows which — so `intent` says whether a
     * correct code should sign in or hand on to Reset PIN.
     */
    intent?: 'sign-in' | 'reset-pin';
  };

  /** Forgot PIN, step one: the number a reset code is sent to. */
  ForgotPin: undefined;

  /**
   * Setting the new PIN.
   *
   * Reached two ways, and it has to know which: with a `verificationId` after
   * Forgot PIN proved the number by OTP, or without one when the operator
   * chose Reset PIN and will prove themselves with the current PIN instead.
   */
  ResetPin: {
    mobile: string;
    verificationId?: string;
    code?: string;
  };
};

/** Root stack — everything reachable once signed in. */
export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Tabs: NavigatorScreenParams<TabParamList>;

  // Fleet
  VehicleDetails: { vehicleId: string };
  /**
   * `vehicleId` turns the Add form into an Edit form.
   *
   * The same screen registers a new truck and edits an existing one — opened
   * with an id it prefills from that vehicle and saves as an update, opened
   * without one it stays the blank create form.
   */
  AddVehicle: { vehicleId?: string } | undefined;
  /**
   * `kind` files the scan against the right paper.
   *
   * Opened from a vehicle's document list, the screen was hardcoded to RC, so
   * choosing Insurance or Fitness still overwrote the RC row. The caller now
   * names which of `RC | INS | FIT | PUC` it is filing, with `kindLabel` the
   * human name for the header and hero. Both are optional — reached from Add
   * Vehicle with neither, it falls back to RC.
   */
  UploadDocument: {
    ownerId?: string;
    ownerLabel?: string;
    kind?: string;
    kindLabel?: string;
  };

  // Fleet records — the web profiles' Expenses / Trips / Revenue / Geo tabs.
  /** A lorry's or a driver's expense ledger; `label` is the plate or the name. */
  FleetExpenses: { owner: 'vehicle' | 'driver'; id: string; label: string };
  /** A lorry's or a driver's trip history, with its lifetime tally. */
  FleetTrips: { owner: 'vehicle' | 'driver'; id: string; label: string };
  VehicleRevenue: { vehicleId: string; label: string };
  /**
   * One day of a lorry's GPS trail. `lastLat`/`lastLng` — the tracker's last
   * fix — place the lorry on a day it did not move.
   */
  VehicleTrail: {
    vehicleId: string;
    registration: string;
    lastLat?: number | null;
    lastLng?: number | null;
  };
  /** One shipment document — preview, details, delete. */
  DocumentDetails: { documentId: string };
  CustomerShipments: { customerId: string; company: string };
  CustomerWallet: { customerId: string; company: string };

  // People
  DriverDetails: { driverId: string };
  /**
   * `driverId` turns the Add form into an Edit form.
   *
   * The same screen registers a new driver and edits an existing one — opened
   * with an id it prefills from that driver and saves as an update, opened
   * without one it stays the blank create form.
   */
  AddDriver: { driverId?: string } | undefined;
  Customers: undefined;
  CustomerDetails: { customerId: string };
  AddCustomer: { customerId?: string } | undefined;

  // Bookings & trips
  /**
   * `saved` is Edit Booking's confirmation, handed back for the toast —
   * "Booking #SMB214 updated — Weight. The customer and driver have been told."
   */
  BookingReview: { bookingId: string; saved?: string };
  /**
   * Correcting any field of a booking, at any stage — from Review Booking and
   * Trip Details. `bookingId` is the booking's id or its reference.
   */
  EditBooking: { bookingId: string };
  /**
   * The customer app's "Request a Vehicle" queue, and one request in full.
   *
   * The web panel has answered these since the queue existed; this app could
   * not see them, so an operator away from a desk had no idea a customer was
   * waiting on a lorry that is not in the catalogue.
   */
  /** The catalogue customers pick a lorry from — the panel's Vehicle Types. */
  VehicleTypes: undefined;
  VehicleRequests: undefined;
  VehicleRequestDetails: { requestId: string };
  /**
   * `entity` opens the list narrowed to one customer's, driver's or lorry's
   * trips (a "View trips" link, or a suggestion picked in the list's search)
   * — kept as the screen's param, so Back from a trip lands on it again.
   */
  Trips: { entity?: TripEntity } | undefined;
  NewTrip: { driverId?: string; vehicleId?: string } | undefined;
  /**
   * `focus` opens the trip already acting on an alert — the web panel's
   * `?deviation=1` / `?reassign=1`: `deviation` raises the off-route prompt,
   * `reassign` goes straight to the swap for a driver's replacement request.
   */
  TripDetails: {
    tripId: string;
    focus?: 'deviation' | 'reassign';
    /** Edit Booking's confirmation, handed back for the toast (see `BookingReview`). */
    saved?: string;
  };
  /**
   * `need` is what the driver asked to have replaced. Absent, the screen reads
   * the trip's outstanding REPLACEMENT_REQUESTED event for it.
   */
  ReassignTrip: { tripId: string; need?: 'vehicle' | 'driver' | 'both' };
  /** Raising a booking on a customer's behalf — pending, for Review & Assign. */
  NewBooking: undefined;
  UpdateTripStatus: { tripId: string };
  TripFinance: { tripId: string; reference: string };
  TripTimeline: { tripId: string };
  /** A trip's full GPS signal log on its own screen — opened from Trip Details. */
  TripSignalLog: { tripId: string; reference?: string };
  LiveTripTrack: { tripId: string };
  /**
   * The whole trip played back on the map — its driven line, stops and halts,
   * with a scrubber and speeds. `reference` titles the screen until the
   * replay has loaded.
   */
  TripReplay: { tripId: string; reference?: string };
  /**
   * One day of a trip's GPS fixes on the map — the web panel's "Location on"
   * picker. `date` (IST `YYYY-MM-DD`) opens on that day; absent, the run's
   * own day.
   */
  TripTrail: { tripId: string; reference?: string; date?: string };
  /**
   * Route History, WheelsEye-style — every drive and numbered stop, newest
   * first, over the road driven: a trip's (`tripId`), one GPS unit's day
   * (`registration`, `day` IST `YYYY-MM-DD`, today when absent), or one
   * driver's day (`driverId`, `day`, `name` for the subtitle).
   */
  RouteHistory:
    | { tripId: string; reference?: string }
    | { registration: string; day?: string }
    | { driverId: string; day?: string; name?: string };
  /**
   * Live Tracking — the web panel's three views: trips on the road, GPS units, replay.
   * `view: 'replay'` opens the replay — on `plate` alone and `day` (IST
   * `YYYY-MM-DD`) when given, as a unit's route history "Play route" does;
   * `unit` (`phone:<driverId>`) opens it on a driver's phone instead.
   */
  LiveFleetMap: { view?: 'replay'; plate?: string; unit?: string; day?: string } | undefined;
  /** Full-screen driver + lorry map, opened from a detail screen's map card. */
  GeoMap: {
    title?: string;
    driver?: {
      position: { latitude: number; longitude: number };
      name: string;
      onTrip?: boolean;
    } | null;
    vehicle?: {
      position: { latitude: number; longitude: number };
      reg: string;
      /** What the truck shows — see `DriverGeoMap`'s `vehicle`. */
      tone?: FleetTone | null;
      heading?: number | null;
      source?: 'tracker' | 'app' | 'last-known' | 'sim' | null;
    } | null;
  };
  PodViewer: { tripId: string };
  /**
   * The office asking the customer for papers on a trip. `reference` and
   * `customerName` only dress the header and the confirmation.
   */
  RequestDocuments: { tripId: string; reference?: string; customerName?: string };

  // Reports
  Reports: undefined;
  ReportView: { kind: string; title: string };

  /** One box across vehicles, drivers, customers, trips, bookings, documents. */
  Search: undefined;

  // Settings the phone can change — the web panel's Settings, in part.
  /** The idle-halt threshold, the one Operations value the server acts on. */
  OperationsSettings: undefined;
  /** Two-step sign-in, where its codes go, and the app-review number. */
  SecuritySettings: undefined;
  /** Read-only integration status with the live tests — no keys on the phone. */
  Integrations: undefined;
  /** Recent one-time-code deliveries and what the SMS provider said. */
  SmsLog: undefined;

  // Account
  Documents: undefined;
  Notifications: undefined;
  /** The office writing a notification of its own — any admin. */
  SendNotification: undefined;
  BusinessDetails: undefined;
  /** Admins & access — who can sign into the panel and this app. */
  Staff: undefined;
  /**
   * The codes texted to customers, drivers and admins in the last day — for
   * reading one to a caller whose text never arrived. Full-access admins only.
   */
  SignInCodes: undefined;
  /**
   * `member` turns Add admin into Edit admin.
   *
   * The row itself travels rather than an id: there is no `GET /staff/:id`,
   * and the roster that opens the form has just read it.
   */
  StaffForm: { member?: StaffRow } | undefined;
  /** The signed-in admin changing their own password. */
  ChangePassword: undefined;
  /** Permanently deleting the signed-in account — App Store 5.1.1(v) / Play. */
  DeleteAccount: undefined;
  LogoutConfirm: undefined;
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
