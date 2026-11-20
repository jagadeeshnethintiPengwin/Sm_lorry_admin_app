import type { DriverAppStatus } from '@utils/driverStatus';
import type { Motion } from '@utils/liveFleet';

import type { UnitBattery, UnitKind } from './units';

/**
 * The shapes the GPS-unit endpoints answer with.
 *
 * Mirrors what the web panel's Live Tracking views read (`GpsUnits.tsx`,
 * `FleetReplay.tsx`) and what `vehicles.service.ts` on the server returns, so
 * the two surfaces describe a unit from the same fields.
 */

/** The three views of Live Tracking — the web panel's `TRACKING_VIEWS`. */
export type TrackingView = 'trips' | 'units' | 'replay';

/**
 * One GPS unit on the account, as `GET vehicles/trackers?phones=1` lists it —
 * a lorry's WheelsEye box, or a driver's phone (`kind: 'phone'`).
 */
export type TrackerDevice = {
  /** A box or a phone — absent from an older server (a box). Read through `unitKind`. */
  kind?: UnitKind;
  /**
   * `tracker:<PLATE>` / `phone:<driverId>` — what the list, the map and a pick
   * are keyed by (`unitIdOf`); never the plate alone, as a lorry can carry both.
   */
  unitId?: string;
  /** Squashed plate (`AP31XX1234`); a phone off any lorry has none. */
  registration: string | null;
  deviceNumber: string | null;
  /** Which tracking provider reports it (`WHEELSEYE`; `phone` for a phone). */
  provider?: string | null;
  /** The last fix; a phone that has never sent one has none (listed, not drawn). */
  location: { lat: number; lng: number } | null;
  /** Null once stale: a silent box replays its last packet, speed and all. */
  speedKmph: number | null;
  /** The server's verdict; a phone row may leave it out — read through `unitMotion`. */
  motion?: Motion | null;
  /** `track` = judged from two readings; `reported` = the provider's speed. */
  basis?: 'track' | 'reported';
  movedMetres?: number | null;
  measuredSpeedKmph?: number | null;
  /** A phone: whose. */
  driverId?: string | null;
  driverName?: string | null;
  driverMobile?: string | null;
  /** How far off a phone's fix may be, in metres. */
  accuracyM?: number | null;
  /** The phone's battery. */
  battery?: UnitBattery;
  /** The area the server named for the last fix. */
  place?: string | null;
  /** No reading for a while: `location` is the unit's last known spot, still drawn. */
  stale: boolean;
  ageSec: number | null;
  /** ISO of the newest reading — the contract's name; `reportedAt` from an older server. */
  lastSeenAt?: string | null;
  heading: number | null;
  ignition: boolean | null;
  accurate: boolean;
  reportedAt: string | null;
  firstSeenAt: string | null;
  lastMovedAt?: string | null;
  stoppedForSec?: number | null;
  /** The unit's own odometer for the day; a phone's may be unknown. */
  todayKm: number | null;
  vehicleId: string | null;
  vehicleStatus?: string | null;
  /** False when a box's plate matches no vehicle in the fleet; absent on a phone. */
  matched?: boolean;
  /**
   * The trip on this lorry now (scheduled or on the road, not yet delivered)
   * — its planned road is drawn under the unit. Null when idle; absent from
   * an older server.
   */
  trip?: { id: string; reference: string; status: string } | null;
  /** Its driver's app — open, background, phone service, quiet, off — when it has one. */
  appStatus?: DriverAppStatus | null;
};

export type TrackersResponse = {
  /** Whether a GPS account is set up at all. */
  configured: boolean;
  /** Whether readings are being kept — the trail needs it. */
  history: boolean;
  summary: {
    total: number;
    moving: number;
    idling: number;
    parked: number;
    notReporting: number;
  };
  devices: TrackerDevice[];
  unmatched: string[];
  /** Fleet vehicles with no unit reporting — the office's to-do list. */
  untracked: Array<{ id: string; registration: string; status: string }>;
};

/** A stored reading on a unit's path. */
export type TrailPoint = {
  lat: number;
  lng: number;
  at: string;
  speedKmph: number;
  motion: string;
  ignition?: boolean | null;
  /** Area name, resolved by the server when the reading was stored. */
  place?: string | null;
};

export type TrailStop = {
  lat: number;
  lng: number;
  startedAt: string;
  endedAt: string;
  minutes: number;
  engineOn: boolean;
  ongoing: boolean;
};

/**
 * One unit's day — `GET vehicles/trackers/:plate/trail?day=YYYY-MM-DD`, or a
 * phone's at `vehicles/trackers/phone/:driverId/trail`.
 */
export type TrackerTrail = {
  registration: string | null;
  from?: string;
  to?: string;
  points: TrailPoint[];
  stops: TrailStop[];
  distanceKm: number;
  movingMinutes: number;
  maxSpeedKmph: number;
};

/** One unit in the replay window — a box, or (`kind: 'phone'`) a driver's phone. */
export type VehicleTrail = {
  kind?: UnitKind;
  /** `tracker:<PLATE>` / `phone:<driverId>` — read through `unitIdOf`. */
  unitId?: string;
  /** The lorry's plate; a phone off any lorry has none. */
  registration: string | null;
  driverId?: string | null;
  driverName?: string | null;
  driverMobile?: string | null;
  points: TrailPoint[];
  distanceKm: number;
  movingMinutes: number;
  maxSpeedKmph: number;
  stops: Array<{ minutes: number }>;
};

/**
 * `GET vehicles/trackers/trails` — `?minutes=N` (up to 7 days) or
 * `?from=&to=` (ISO, up to 7 days), with `&registration=` for one lorry.
 */
export type TrailsResponse = {
  from: string;
  to: string;
  minutes: number;
  /** A picked range rather than "the last N minutes". */
  custom?: boolean;
  /**
   * A long window's line is thinned (to ~1,500 points a lorry); distance,
   * moving time and stops are still worked out from every reading.
   */
  thinned?: boolean;
  vehicles: VehicleTrail[];
};
