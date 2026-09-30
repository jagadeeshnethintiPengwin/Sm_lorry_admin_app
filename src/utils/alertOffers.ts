/**
 * Which notifications carry their own remedy, and what that remedy is.
 *
 * Most of the feed is news, and a tap that opens the record is the right
 * answer for all of it. Two rows are different: "Driver off route" asks the
 * office to allow or deny a detour, and "Replacement requested" asks it to hand
 * the load to another lorry or driver. The web panel puts those decisions on
 * the row itself; this is the same rule, kept out of the screen so it can be
 * tested without one.
 *
 * The answer is never read from the sentence alone. A notification stays in
 * the feed after the office has acted, so a button judged from its title would
 * keep offering to rule on a detour that was allowed an hour ago. The server's
 * lists of what is still open — `GET /trips/route-deviations` and
 * `GET /trips/replacement-requests` — decide, keyed by trip.
 */

/** A trip off the planned route, still waiting on the office. */
export type OpenDeviation = {
  tripId: string;
  reference: string;
  driverName: string;
  since: string | null;
  limitMeters: number;
};

/** What the driver asked to have replaced, as the server reads their note. */
export type ReplacementNeed = 'VEHICLE' | 'DRIVER' | 'BOTH';

/** A replacement request the office has not answered yet. */
export type OpenReplacement = {
  tripId: string;
  reference: string;
  needs: ReplacementNeed | null;
};

/**
 * The trip a notification points at, or null if it points somewhere else.
 *
 * Tolerates an absolute link, a trailing slash, a query and a fragment, because
 * the server writes these by hand and only the segment after `/trips/` is
 * wanted. The segment may be an id or a reference; both are returned as-is and
 * matched against both below.
 */
export function tripKeyOf(link: string | null | undefined): string | null {
  const path = String(link ?? '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .split(/[?#]/)[0];
  const match = /^\/?trips\/([^/]+)\/?$/.exec(path);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * An open entry for the trip a link names, matched on id or reference.
 *
 * The alerts the server raises today link by id, but older rows and hand-made
 * ones link by reference — the thing someone reads out over the phone — so a
 * reference is accepted too rather than leaving those rows without a button.
 */
function openFor<T extends { tripId: string; reference: string }>(
  link: string | null | undefined,
  open: readonly T[],
): T | null {
  const key = tripKeyOf(link);
  if (!key) {
    return null;
  }
  const bare = key.replace(/^#/, '');
  return (
    open.find(row => row.tripId === key) ??
    open.find(row => row.reference === bare) ??
    null
  );
}

/**
 * The live off-route alert this row is, or null.
 *
 * The row has to be the alert itself — "Driver back on route" on the same trip
 * is news, not a decision waiting to be made.
 */
export function deviationOffer(
  item: { title: string; link?: string | null },
  open: readonly OpenDeviation[],
): OpenDeviation | null {
  if (!/off route/i.test(item.title)) {
    return null;
  }
  return openFor(item.link, open);
}

/** The screen's name for the half being replaced — the route param's spelling. */
export type ReassignNeed = 'vehicle' | 'driver' | 'both';

export type ReplacementOffer = {
  tripId: string;
  reference: string;
  /** The button's words — which half was asked for, so it need not be re-read. */
  label: string;
  /** Absent when the server could not read the note; the screen is then ungated. */
  need?: ReassignNeed;
};

/**
 * The handover this row asks for, or null once it has been answered.
 *
 * Matched loosely on the title because the server now names the half — "Lorry
 * replacement requested" — while rows raised before that read plain
 * "Replacement requested". "Trip started" on the same run is not a prompt.
 */
export function replacementOffer(
  item: { title: string; link?: string | null },
  open: readonly OpenReplacement[],
): ReplacementOffer | null {
  if (!/replacement requested/i.test(item.title)) {
    return null;
  }
  const ask = openFor(item.link, open);
  if (!ask) {
    return null;
  }
  switch (ask.needs) {
    case 'BOTH':
      return {
        tripId: ask.tripId,
        reference: ask.reference,
        label: 'Reassign both',
        need: 'both',
      };
    case 'VEHICLE':
      return {
        tripId: ask.tripId,
        reference: ask.reference,
        label: 'Reassign lorry',
        need: 'vehicle',
      };
    case 'DRIVER':
      return {
        tripId: ask.tripId,
        reference: ask.reference,
        label: 'Reassign driver',
        need: 'driver',
      };
    default:
      /* Wording the server could not read — the button promises no more than
         the screen will allow. */
      return {
        tripId: ask.tripId,
        reference: ask.reference,
        label: 'Reassign',
      };
  }
}

/**
 * Where a row's decision button leads — the contract with the trip screens.
 *
 * An off-route alert opens the trip with `focus: 'deviation'`, which puts the
 * allow/deny prompt in front of the operator (the web feed's `?deviation=1`).
 * A replacement request opens the reassign screen, told which half the driver
 * asked for so it can be offered first. Kept here, beside the offers, so the
 * route and its parameters are tested rather than only drawn.
 */
export type AlertRoute =
  | {
      screen: 'TripDetails';
      params: { tripId: string; focus: 'deviation' };
    }
  | {
      screen: 'ReassignTrip';
      params: { tripId: string; need?: ReassignNeed };
    };

export type AlertAction = {
  label: string;
  tone: 'red' | 'gold';
  kind: 'deviation' | 'replacement';
  route: AlertRoute;
};

export function alertAction(
  item: { title: string; link?: string | null },
  deviations: readonly OpenDeviation[],
  replacements: readonly OpenReplacement[],
): AlertAction | null {
  const detour = deviationOffer(item, deviations);
  if (detour) {
    return {
      label: 'Allow or deny',
      tone: 'red',
      kind: 'deviation',
      route: {
        screen: 'TripDetails',
        params: { tripId: detour.tripId, focus: 'deviation' },
      },
    };
  }
  const ask = replacementOffer(item, replacements);
  if (ask) {
    return {
      label: ask.label,
      tone: 'gold',
      kind: 'replacement',
      route: {
        screen: 'ReassignTrip',
        params: ask.need
          ? { tripId: ask.tripId, need: ask.need }
          : { tripId: ask.tripId },
      },
    };
  }
  return null;
}
