/**
 * Blocking, unblocking and deleting accounts — the customer and driver
 * profiles' account actions, as the web panel runs them.
 *
 *   - Blocked is `user.active === false`. A blocked account is signed out at
 *     once and cannot sign in (a customer cannot book, a driver is set off
 *     duty and given no trip); nothing is deleted, and unblocking puts it back
 *     exactly as it was.
 *   - Block (and, for a customer, Delete) stand aside while a trip of theirs
 *     is running — the customer confirms each delivery and the driver drives
 *     it, so either mid-trip would strand the trip, the lorry and the driver.
 *     The API refuses both too. Unblock is always offered.
 *   - Deleting a customer first reads what it would do
 *     (`GET customers/:id/deletion`): refused while something stops it, an
 *     outright erase for an account that never booked, or the person removed
 *     with their bookings, trips and bills kept (GST law). It is confirmed by
 *     typing DELETE.
 *   - Invoices in the customer app are on unless `invoicesEnabled` is false.
 *
 * Pure: no React, no network — the screens and sheets read their decisions
 * from here so the rules can be tested without a phone.
 */

export type AccountOwner = 'customer' | 'driver';

/** A record off the wire, read field by field (the API types are loose). */
const fieldsOf = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : null;

/** An account the office has blocked — `user.active` is false. */
export function isBlocked(record: unknown): boolean {
  return fieldsOf(fieldsOf(record)?.user)?.active === false;
}

/** Invoices show in the customer app unless switched off (missing ⇒ on). */
export function invoicesOn(customer: unknown): boolean {
  return fieldsOf(customer)?.invoicesEnabled !== false;
}

/** A count off the wire, never negative or NaN. */
const countOf = (value: unknown): number => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/* ------------------------------------------------------------- customer */

export type CustomerAccessView = {
  /** Which of Block / Unblock to offer, or neither. */
  blockAction: 'block' | 'unblock' | null;
  showDelete: boolean;
  /** Said in their place while a trip runs — `Block and delete return once…`. */
  liveNote: string | null;
};

/**
 * What the customer profile offers, from the blocked flag and
 * `GET customers/:id/stats` (whose `liveTrips` counts trips still running —
 * scheduled, or delivered and awaiting sign-off).
 *
 * Until the stats have arrived neither Block nor Delete is offered (the web
 * waits the same way), so a live trip is never missed for a slow read;
 * Unblock never waits.
 */
export function customerAccessView(
  blocked: boolean,
  stats: { liveTrips?: unknown } | null | undefined,
): CustomerAccessView {
  const liveTrips = countOf(stats?.liveTrips);
  const noLiveTrip = stats != null && liveTrips === 0;
  return {
    blockAction: blocked ? 'unblock' : noLiveTrip ? 'block' : null,
    showDelete: noLiveTrip,
    liveNote:
      liveTrips > 0
        ? // The web panel's words, exactly.
          `${blocked ? 'Delete returns' : 'Block and delete return'} once their ${
            liveTrips === 1 ? 'trip is' : `${liveTrips} trips are`
          } complete`
        : null,
  };
}

/* --------------------------------------------------------------- driver */

/**
 * Whether the driver is on a trip now. The API's word when it gives it
 * (`liveTrip` on `GET drivers/:id`, an object or null); before that field, the
 * driver's ON_TRIP status — or a running trip the screen already knows of.
 */
export function driverOnLiveTrip(driver: unknown, knownLiveTrip = false): boolean {
  const fields = fieldsOf(driver);
  if (!fields) {
    return false;
  }
  if (fields.liveTrip !== undefined) {
    return fields.liveTrip !== null;
  }
  return String(fields.status ?? '').toUpperCase() === 'ON_TRIP' || knownLiveTrip;
}

/** Block only off a trip; Unblock always. */
export function driverBlockAction(
  blocked: boolean,
  onLiveTrip: boolean,
): 'block' | 'unblock' | null {
  return blocked ? 'unblock' : onLiveTrip ? null : 'block';
}

/* ---------------------------------------------------------------- copy */

export type BlockCopy = {
  title: string;
  /**
   * The first line — what happens, naming the account: `name` leads in bold
   * (the web's `<strong>`), then `lead` carries on from it — `is signed out…`.
   */
  name: string;
  lead: string;
  /** The reassurance under it, or null. */
  note: string | null;
  keepLabel: string;
  confirmLabel: string;
  busyLabel: string;
};

/** The confirmation sheet's words — the web panel's, for either account. */
export function blockCopy(owner: AccountOwner, name: string, blocked: boolean): BlockCopy {
  const who = name.trim() || (owner === 'customer' ? 'This customer' : 'This driver');
  if (blocked) {
    return {
      title: owner === 'customer' ? 'Unblock customer?' : 'Unblock driver?',
      name: who,
      lead:
        owner === 'customer'
          ? 'can sign in to the customer app and book again, with everything as it was.'
          : 'can sign in to the driver app again. They come back off duty and go online from the app.',
      note: null,
      keepLabel: 'Keep blocked',
      confirmLabel: 'Unblock',
      busyLabel: 'Unblocking…',
    };
  }
  return {
    title: owner === 'customer' ? 'Block customer?' : 'Block driver?',
    name: who,
    lead:
      owner === 'customer'
        ? 'is signed out of the customer app at once, and cannot sign in or book until you unblock them.'
        : 'is signed out of the driver app at once, set off duty, and cannot sign in or be given a trip until you unblock them.',
    note:
      owner === 'customer'
        ? 'Nothing is deleted — their bookings, trips, bills and history stay, and you can unblock them any time.'
        : 'Nothing is deleted — their roster record and every trip they drove stay, and you can unblock them any time.',
    keepLabel: 'Keep active',
    confirmLabel: 'Block',
    busyLabel: 'Blocking…',
  };
}

/** The red line on a blocked profile. */
export function blockedBanner(owner: AccountOwner, name: string): string {
  if (owner === 'customer') {
    return 'Blocked — this customer is signed out and cannot sign in or book. Their bookings, trips and bills are kept.';
  }
  const who = name.trim() || 'This driver';
  return `Blocked — ${who} is signed out of the driver app, cannot sign in, and is not offered trips. Their record and trip history are kept.`;
}

/** What the office is told once a block or unblock went through. */
export function blockDoneMessage(owner: AccountOwner, name: string, nowBlocked: boolean): string {
  const who = name.trim() || (owner === 'customer' ? 'The customer' : 'The driver');
  if (nowBlocked) {
    return `${who} is blocked — signed out of the ${owner} app.`;
  }
  return `${who} is unblocked and can sign in again.`;
}

/* -------------------------------------------------------------- delete */

/** What deleting the customer would do — `GET customers/:id/deletion`. */
export type CustomerDeletionPreview = {
  canDelete: boolean;
  /** Why it cannot be deleted yet, in the server's words. */
  blockers: string[];
  /** Never booked: erased outright. Otherwise the person goes, the records stay. */
  erase: boolean;
  company: string;
  bookings: number;
  trips: number;
};

/** The preview as the API sent it, every field checked. */
export function readDeletionPreview(raw: unknown): CustomerDeletionPreview {
  const data = fieldsOf(raw) ?? {};
  const blockers = Array.isArray(data.blockers)
    ? data.blockers.map(reason => String(reason ?? '').trim()).filter(Boolean)
    : [];
  return {
    // A refusal with reasons is a refusal, whatever the flag says.
    canDelete: data.canDelete === true && blockers.length === 0,
    blockers,
    erase: data.erase === true,
    company: String(data.company ?? '').trim(),
    bookings: countOf(data.bookings),
    trips: countOf(data.trips),
  };
}

/**
 * Which face the delete sheet shows: still checking, the check failed,
 * refused (blockers, Close only), erase (never booked), or keep (the person
 * goes, the records stay).
 */
export type DeletionView = 'loading' | 'failed' | 'refused' | 'erase' | 'keep';

export function deletionView(
  preview: CustomerDeletionPreview | null,
  failed: boolean,
): DeletionView {
  if (!preview) {
    return failed ? 'failed' : 'loading';
  }
  if (!preview.canDelete) {
    return 'refused';
  }
  return preview.erase ? 'erase' : 'keep';
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The KEPT column — `3 bookings, 2 trips, payments and invoices — GST law needs them kept.` */
export function keptSummary(preview: Pick<CustomerDeletionPreview, 'bookings' | 'trips'>): string {
  return `${plural(preview.bookings, 'booking', 'bookings')}, ${plural(
    preview.trips,
    'trip',
    'trips',
  )}, payments and invoices — GST law needs them kept.`;
}

/** The REMOVED column. */
export const REMOVED_SUMMARY =
  'Login, contact name, e-mail and photo. Their number is freed to sign up again.';

/** The word typed to confirm a delete. */
export const DELETE_WORD = 'DELETE';

/** Whether the typed confirmation reads DELETE (spaces and case forgiven). */
export function deleteConfirmed(typed: string): boolean {
  return typed.trim().toUpperCase() === DELETE_WORD;
}
