import { lastSeenClock } from './liveFleet';

/**
 * The driver app's own state — is it open, in the background, tracking from
 * its phone service, quiet, or off — and what on the phone is working against
 * it (location permission, GPS, battery saver, a low battery).
 *
 * The server pushes it as `driver-status` to the office's `fleet` room the
 * moment it changes, and the same object rides on every `trips/live` row,
 * fleet/units row, `drivers/:id` and `drivers/:id/status` as `appStatus`.
 * The web panel reads it through a twin of this file (`lib/driver-status.ts`)
 * — same words, same colours, same rules. Every field is optional here: an
 * older server sends none of it, an older driver app sends no `device`.
 */
export type DriverAppDevice = {
  /** Percent, 0–100 (a 0–1 fraction from some phones is read as such). */
  battery?: number | null;
  charging?: boolean | null;
  locationPermission?: 'always' | 'whenInUse' | 'denied' | null;
  gpsOn?: boolean | null;
  powerSave?: boolean | null;
  batteryOptimized?: boolean | null;
  /**
   * The driver app's "location off" alarm is ringing on the phone right now —
   * a trip is assigned or running and location is off or not permitted.
   */
  locationAlarm?: boolean | null;
  appVersion?: string | null;
  os?: string | null;
  model?: string | null;
};

export type DriverAppStatus = {
  driverId: string;
  driverName?: string | null;
  vehicleRegistration?: string | null;
  tripId?: string | null;
  reference?: string | null;
  /** The app holds a live socket to the server right now. */
  connected?: boolean | null;
  appState?: 'active' | 'background' | null;
  online?: boolean | null;
  lastSocketAt?: string | null;
  lastFixAt?: string | null;
  /** The phone's last heartbeat (sent while it has no new fix); null before one. */
  lastHeartbeatAt?: string | null;
  /** Positions arriving now (`live`), gone quiet (`stale`), or none at all (`off`). */
  tracking?: 'live' | 'stale' | 'off' | null;
  device?: DriverAppDevice | null;
};

export type AppStatusKind = 'open' | 'background' | 'service' | 'stale' | 'offline';

export type AppStatusWarning = { label: string; level: 'amber' | 'red' };

export type AppStatusView = {
  kind: AppStatusKind;
  /** `App open`, `In background`, `Phone service tracking`, `No signal since 20:09`, `Offline`. */
  label: string;
  /** The dot's colour; `outline` draws it as a ring (the background state). */
  colour: string;
  outline: boolean;
  /** Things on the phone working against tracking, worst first. */
  warnings: AppStatusWarning[];
  /** `SMT Driver 2.4.1 · Android 14 · Redmi Note 12` — on a long-press. */
  detail: string | null;
};

/** The colours — the web panel's, hex for hex. */
export const APP_STATUS_COLOURS: Record<AppStatusKind, string> = {
  open: '#16a34a',
  background: '#16a34a',
  service: '#2563eb',
  stale: '#6b7280',
  offline: '#64748b',
};

export const WARNING_COLOURS: Record<AppStatusWarning['level'], { fg: string; bg: string }> = {
  amber: { fg: '#b45309', bg: '#fef3c7' },
  red: { fg: '#b91c1c', bg: '#fee2e2' },
};

/** A battery reading as a whole percent, or null when there is none worth trusting. */
export function batteryPercent(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  // A fraction (0.42) from some phones; a whole number (42) from the rest.
  const percent = value > 0 && value < 1 ? value * 100 : value;
  return Math.min(100, Math.round(percent));
}

/** Below this the battery is worth a chip; at or below `BATTERY_RED` it is red. */
const BATTERY_WARN = 30;
const BATTERY_RED = 15;

/** The chip while the driver app's "location off" alarm is ringing. */
export const LOCATION_ALARM_LABEL = 'Location off · alarm ringing on phone';

/**
 * What on the phone is working against tracking, red before amber.
 *
 * While the "location off" alarm rings it leads, and stands in for "GPS off"
 * (the same fact said twice); "Location denied" stays beside it, because it
 * names the cause the driver has to fix.
 */
export function appStatusWarnings(device: DriverAppDevice | null | undefined): AppStatusWarning[] {
  if (!device) {
    return [];
  }
  const out: AppStatusWarning[] = [];
  const alarm = device.locationAlarm === true;
  if (alarm) {
    out.push({ label: LOCATION_ALARM_LABEL, level: 'red' });
  }
  if (device.locationPermission === 'denied') {
    out.push({ label: 'Location denied', level: 'red' });
  }
  if (device.gpsOn === false && !alarm) {
    out.push({ label: 'GPS off', level: 'red' });
  }
  const battery = batteryPercent(device.battery);
  if (battery !== null && battery <= BATTERY_RED) {
    out.push({
      label: `Battery ${battery}%${device.charging ? ' · charging' : ''}`,
      level: device.charging ? 'amber' : 'red',
    });
  }
  if (device.locationPermission === 'whenInUse') {
    out.push({ label: 'Location: only while using', level: 'amber' });
  }
  if (device.powerSave === true) {
    out.push({ label: 'Battery saver on', level: 'amber' });
  }
  if (device.batteryOptimized === true) {
    out.push({ label: 'Battery optimisation on', level: 'amber' });
  }
  if (battery !== null && battery > BATTERY_RED && battery <= BATTERY_WARN && !device.charging) {
    out.push({ label: `Battery ${battery}%`, level: 'amber' });
  }
  return out;
}

/**
 * The status line for one driver app, or null when the server sent nothing
 * about it (an older server) — the screens then show no line rather than a
 * guess.
 */
export function appStatusView(
  status: DriverAppStatus | null | undefined,
  now: number = Date.now(),
): AppStatusView | null {
  if (!status) {
    return null;
  }
  /*
   * Duty first. The driver's Online switch decides whether their phone is
   * tracked at all (owner's rule, 2026-10-08), so it leads the line — and an
   * offline driver reads grey even with the app open, because an open app on
   * an offline driver sends nothing. Before, that driver showed a green
   * "App open" and the office took them for tracked.
   *
   * `online` absent (an older server) keeps the line as it was, without a
   * duty word, rather than guessing one.
   */
  const duty = status.online === true ? 'Online' : status.online === false ? 'Offline' : null;
  const phone: AppStatusKind = status.connected
    ? status.appState === 'background'
      ? 'background'
      : 'open'
    : status.tracking === 'live'
      ? 'service'
      : status.tracking === 'stale'
        ? 'stale'
        : 'offline';
  const kind: AppStatusKind = duty === 'Offline' ? 'offline' : phone;
  const seen = lastSeenClock(status.lastFixAt ?? status.lastSocketAt ?? null, now);
  const phoneLabel =
    phone === 'open'
      ? 'App open'
      : phone === 'background'
        ? 'In background'
        : phone === 'service'
          ? 'Phone service tracking'
          : phone === 'stale'
            ? seen
              ? `No signal since ${seen}`
              : 'No signal'
            : duty === 'Online'
              ? 'No signal'
              : 'Offline';
  const label =
    duty === 'Offline'
      ? phone === 'open' || phone === 'background'
        ? `Offline · ${phoneLabel}`
        : 'Offline'
      : duty === 'Online'
        ? `Online · ${phoneLabel}`
        : phoneLabel;
  const device = status.device ?? null;
  const detail =
    [
      device?.appVersion ? `SMT Driver ${device.appVersion}` : null,
      device?.os ?? null,
      device?.model ?? null,
      status.lastSocketAt ? `last connected ${lastSeenClock(status.lastSocketAt, now)}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null;
  return {
    kind,
    label,
    colour: APP_STATUS_COLOURS[kind],
    outline: kind === 'background',
    warnings: appStatusWarnings(device),
    detail,
  };
}

/** A pushed status, with when it arrived — so it can be weighed against a poll. */
export type LiveStatuses = Record<string, { status: DriverAppStatus; at: number }>;

const squash = (plate: string | null | undefined) =>
  (plate ?? '').replace(/[\s-]/g, '').toUpperCase();

/**
 * The newest word on a row's driver app: the pushed `driver-status` when it
 * arrived after the row was polled, else the row's own `appStatus`.
 *
 * Matched by driver id; a row that carries no status yet (an older server
 * that pushes but does not poll, or a unit row) falls back to the trip or the
 * plate the push names.
 */
export function freshestStatus(
  polled: DriverAppStatus | null | undefined,
  polledAt: number,
  live: LiveStatuses,
  match?: { tripId?: string | null; registration?: string | null },
): DriverAppStatus | null {
  let pushed = polled?.driverId ? live[polled.driverId] : undefined;
  if (!pushed && !polled && match) {
    const plate = squash(match.registration);
    pushed = Object.values(live).find(
      entry =>
        (match.tripId && entry.status.tripId === match.tripId) ||
        (plate && squash(entry.status.vehicleRegistration) === plate),
    );
  }
  if (pushed && (!polled || pushed.at > polledAt)) {
    return pushed.status;
  }
  return polled ?? null;
}

/** Folds one push into the map, keyed by driver. Ignores anything without a driver id. */
export function withPushedStatus(
  current: LiveStatuses,
  payload: unknown,
  at: number = Date.now(),
): LiveStatuses {
  const status = payload as DriverAppStatus | null;
  if (!status || typeof status !== 'object' || typeof status.driverId !== 'string') {
    return current;
  }
  return { ...current, [status.driverId]: { status, at } };
}
