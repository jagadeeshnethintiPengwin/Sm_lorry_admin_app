/**
 * What a trip's timeline says the office has to act on — read, not stored.
 *
 * An emergency, a driver asking to be replaced, the lorry leaving its route,
 * idle-halt alerts switched off: each is already an event or a column on the
 * trip, and the office's answer (a reassignment, an allowed detour) is another
 * one. Deriving the alarm from the record means it clears itself the moment it
 * is answered, with no second flag to keep in step. The same rules as the web
 * panel's trip screen, so both surfaces raise — and drop — the same banners.
 */

export type TripEventLike = {
  id?: string;
  stage?: string | null;
  label?: string | null;
  note?: string | null;
  occurredAt?: string | null;
};

/** What the driver asked to have replaced, in the route param's spelling. */
export type ReplacementNeed = 'vehicle' | 'driver' | 'both';

const asEvents = (value: unknown): TripEventLike[] =>
  Array.isArray(value)
    ? value.filter(
        (e): e is TripEventLike => Boolean(e) && typeof e === 'object',
      )
    : [];

const timeOf = (e: TripEventLike): number => {
  const at = typeof e.occurredAt === 'string' ? Date.parse(e.occurredAt) : NaN;
  return Number.isFinite(at) ? at : 0;
};

/**
 * Oldest first, by when each happened. The API sends them in that order
 * already; sorting again (stably, so equal stamps keep their order) means a
 * caller that merged or reordered them cannot make the "latest" one lie.
 */
export function eventsInOrder(value: unknown): TripEventLike[] {
  return asEvents(value)
    .map((event, index) => ({ event, index }))
    .sort((a, b) => timeOf(a.event) - timeOf(b.event) || a.index - b.index)
    .map(({ event }) => event);
}

/**
 * The driver's road-side alarm, while it is still the last thing on the trip.
 *
 * A reassignment writes an `ASSIGNED` event after it, so once the office has
 * acted the alarm is no longer the latest event and this returns null — the
 * badge clears itself without a separate "resolved" flag.
 */
export function activeEmergency(events: unknown): TripEventLike | null {
  const ordered = eventsInOrder(events);
  const last = ordered[ordered.length - 1];
  return last && String(last.stage ?? '').toUpperCase() === 'EMERGENCY'
    ? last
    : null;
}

/**
 * The replacement the driver asked for, if the office has not answered it.
 *
 * Outstanding means the newest ask is newer than the newest handover. The
 * handover is matched on its label, not its stage: it is written under
 * `ASSIGNED`, which is also the stage of the trip's first assignment, so the
 * stage alone would read that as the answer to a request raised days later —
 * the server's own rule (`guardReplacementScope`).
 */
export function outstandingReplacement(events: unknown): TripEventLike | null {
  const ordered = eventsInOrder(events);
  let asked: TripEventLike | null = null;
  let answered: TripEventLike | null = null;
  for (const e of ordered) {
    if (String(e.stage ?? '').toUpperCase() === 'REPLACEMENT_REQUESTED') {
      asked = e;
    }
    if (e.label === 'Trip reassigned') {
      answered = e;
    }
  }
  if (!asked) {
    return null;
  }
  return answered && timeOf(answered) >= timeOf(asked) ? null : asked;
}

/**
 * What was asked for, read off the request's note — "Needs another lorry —
 * clutch has gone". Each half is matched on its own, exactly as the server's
 * `readReplacementNeed` reads what it wrote; wording it cannot read binds
 * nothing, here as there.
 */
export function replacementNeedOf(
  note: string | null | undefined,
): ReplacementNeed | null {
  const said = note ?? '';
  const vehicle = /another lorry/i.test(said);
  const driver = /another driver/i.test(said);
  if (vehicle && driver) {
    return 'both';
  }
  return vehicle ? 'vehicle' : driver ? 'driver' : null;
}

/** The driver's own words — the note after "Needs … — ". */
export function replacementReason(note: string | null | undefined): string {
  const text = (note ?? '').trim();
  const cut = text.indexOf(' — ');
  return cut === -1 ? text : text.slice(cut + 3).trim();
}

/** The banner's "Needs:" chip and the button that answers it. */
export const REPLACEMENT_WORDS: Record<
  ReplacementNeed | 'unknown',
  { needs: string; action: string }
> = {
  both: { needs: 'Lorry + driver', action: 'Change lorry & driver' },
  vehicle: { needs: 'Lorry', action: 'Change the lorry' },
  driver: { needs: 'Driver', action: 'Change the driver' },
  unknown: { needs: 'Not stated', action: 'Change driver / vehicle' },
};

/**
 * Which half of a reassignment the request leaves alone.
 *
 * The server refuses a swap of the half that was not asked for until the ask
 * is answered — a driver who says the clutch has gone expects to keep the
 * load — so the screen locks it rather than letting the office find out from
 * an error.
 */
export function lockedHalves(need: ReplacementNeed | null | undefined): {
  driver: boolean;
  vehicle: boolean;
} {
  return { driver: need === 'vehicle', vehicle: need === 'driver' };
}

const REG_IN_NOTE = /\b[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4}\b/g;
const IS_REG = /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4}$/;

/**
 * Everyone and everything this trip has carried, off its `ASSIGNED` events.
 *
 * Approval writes "AP02QR1198 · Ramesh Kumar"; a reassignment writes "Now
 * with Ravi · Vehicle → AP31US7777". Both are parsed, so a second swap after
 * a breakdown shows the whole handover chain. The current pair is always
 * first.
 */
export function assignmentHistory(
  events: unknown,
  current: { driver: string; vehicle: string },
): { drivers: string[]; vehicles: string[] } {
  const drivers = new Set<string>(current.driver ? [current.driver] : []);
  const vehicles = new Set<string>(current.vehicle ? [current.vehicle] : []);
  for (const e of eventsInOrder(events)) {
    const note = e.note ?? '';
    if (String(e.stage ?? '').toUpperCase() !== 'ASSIGNED' || !note) {
      continue;
    }
    for (const reg of note.match(REG_IN_NOTE) ?? []) {
      vehicles.add(reg);
    }
    const nowWith = note.match(/Now with\s+([^·]+?)(?:\s*·|$)/i);
    if (nowWith) {
      drivers.add(nowWith[1].trim());
      continue;
    }
    for (const part of note.split('·').map(p => p.trim())) {
      if (part && !IS_REG.test(part) && !/^Vehicle\s*→/i.test(part)) {
        drivers.add(part);
      }
    }
  }
  return { drivers: [...drivers], vehicles: [...vehicles] };
}

/** The route watch the tracking read carries — see `deviationOf`. */
export type TripDeviation = {
  /** The lorry is off the planned road right now. */
  off: boolean;
  /** When it left, while it is off. */
  since: string | null;
  /** The office agreed to a detour on this trip. */
  allowed: boolean;
  /** How far off the road counts, in metres (the fleet default is 500). */
  limitMeters: number;
  /** False when there is no planned road to judge against. */
  hasRoute: boolean;
};

/**
 * The trip's route watch from `GET /trips/:id/tracking`, checked field by
 * field — null when the read has none (an older server, or no read yet), so
 * the card stays away rather than claiming "on route" about nothing.
 */
export function deviationOf(tracking: unknown): TripDeviation | null {
  const raw =
    tracking && typeof tracking === 'object'
      ? (tracking as { deviation?: unknown }).deviation
      : null;
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const d = raw as Record<string, unknown>;
  const limit = Number(d.limitMeters);
  return {
    off: d.off === true,
    since: typeof d.since === 'string' ? d.since : null,
    allowed: d.allowed === true,
    limitMeters: Number.isFinite(limit) && limit > 0 ? limit : 500,
    hasRoute: d.hasRoute === true,
  };
}

/** Where the route watch stands, in the words the card shows. */
export function deviationState(
  d: TripDeviation,
): 'allowed' | 'off' | 'on' {
  return d.allowed ? 'allowed' : d.off ? 'off' : 'on';
}

/**
 * Whether opening the trip from an off-route alert should put the question
 * straight in front of the office: only while the lorry is actually off and
 * nobody has agreed to it.
 */
export function shouldAskAboutDeviation(d: TripDeviation | null): boolean {
  return Boolean(d && d.off && !d.allowed);
}

/**
 * The trip's idle-halt alerts as a line the office can read at a glance.
 *
 * `haltEnabled` is only ever `false` when someone switched them off — an
 * older trip carries no column and is on. `haltMinutes` null means the trip
 * follows the fleet-wide figure from Settings.
 */
export function haltStatus(
  trip: { haltEnabled?: unknown; haltMinutes?: unknown } | null | undefined,
  fleetMinutes: number,
): { on: boolean; minutes: number; fleetDefault: boolean; line: string } {
  const on = trip?.haltEnabled !== false;
  const own = Number(trip?.haltMinutes);
  const fleetDefault = !(Number.isFinite(own) && own > 0);
  const minutes = fleetDefault ? fleetMinutes : own;
  return {
    on,
    minutes,
    fleetDefault,
    line: on
      ? `Flagged after ${minutes} min${fleetDefault ? ' (fleet default)' : ''}`
      : 'Off — no stop alerts on this trip, and the driver app hides its halt panel',
  };
}

/** Whether a trip is still on the road — scheduled or running, not handed over. */
export function isLiveTrip(
  trip: { status?: unknown; deliveredAt?: unknown } | null | undefined,
): boolean {
  return (
    (trip?.status === 'SCHEDULED' || trip?.status === 'IN_TRANSIT') &&
    !trip?.deliveredAt
  );
}

/**
 * Whether "Track Live" means anything: the load is moving and not yet handed
 * over. The web panel's rule — a scheduled trip has nothing to follow yet,
 * and a delivered or cancelled one has stopped.
 */
export function canTrackLive(
  trip: { status?: unknown; deliveredAt?: unknown } | null | undefined,
): boolean {
  return trip?.status === 'IN_TRANSIT' && !trip?.deliveredAt;
}

/** `SetTripHaltDto.minutes`: whole minutes, 5–240. */
export const HALT_MINUTES_MIN = 5;
export const HALT_MINUTES_MAX = 240;

/**
 * What saving the halt picker should send, or null when nothing changed or
 * the figure is out of range.
 *
 * Switching off sends `{ enabled: false }`. Switching on, or changing the
 * figure, sends `minutes` only when it differs from what the trip follows
 * now — resending the fleet default would pin this trip to it, so a later
 * change in Settings would no longer reach it.
 */
export function haltChange(
  choice: { enabled: boolean; minutes: string },
  current: { on: boolean; minutes: number },
): { enabled: boolean; minutes?: number } | null {
  if (!choice.enabled) {
    return current.on ? { enabled: false } : null;
  }
  const typed = Number(choice.minutes);
  const valid =
    Number.isInteger(typed) &&
    typed >= HALT_MINUTES_MIN &&
    typed <= HALT_MINUTES_MAX;
  if (!valid) {
    return null;
  }
  if (current.on && typed === current.minutes) {
    return null;
  }
  return typed === current.minutes
    ? { enabled: true }
    : { enabled: true, minutes: typed };
}
