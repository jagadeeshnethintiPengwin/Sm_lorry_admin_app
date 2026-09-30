/**
 * The "driver away from the lorry" alarm — which alerts are ringing, which are
 * new, and how each one is worded.
 *
 * The API compares every live trip's driver phone with the lorry's GPS unit and
 * opens an alert once they have been more than 100 m apart for a few minutes.
 * The push reaches a phone once; this is the part that keeps saying so while
 * the app is open, until someone silences it or the pair are back together.
 */

/** One open alert, as `GET /trips/separations` lists it. */
export type Separation = {
  tripId: string;
  reference: string;
  registration: string;
  driverName: string;
  metres: number;
  place: string | null;
  since: string;
  alertedAt: string;
};

/**
 * One episode, not one trip.
 *
 * Silencing is per episode: a driver who walks off, comes back and walks off
 * again has raised a second alert, and a silence given to the first must not
 * swallow it. The server stamps each episode's `alertedAt`, so the pair is the
 * key.
 */
export const separationKey = (
  alert: Pick<Separation, 'tripId' | 'alertedAt'>,
) => `${alert.tripId}@${alert.alertedAt}`;

/** The alerts not yet silenced — the ones the banner shows. */
export function ringing(
  alerts: readonly Separation[],
  silenced: ReadonlySet<string>,
): Separation[] {
  return alerts.filter(alert => !silenced.has(separationKey(alert)));
}

/**
 * The episodes seen for the first time in this read, and the set to remember.
 *
 * The first read of a session only learns what is already open — the push has
 * already rung for those — so it reports nothing new. Every read after that
 * rings for what it has not seen before.
 */
export function freshAlerts(
  known: ReadonlySet<string> | null,
  alerts: readonly Separation[],
): { fresh: Separation[]; known: Set<string> } {
  const next = new Set(known ?? []);
  const fresh: Separation[] = [];
  for (const alert of alerts) {
    const key = separationKey(alert);
    if (!next.has(key)) {
      next.add(key);
      if (known) {
        fresh.push(alert);
      }
    }
  }
  return { fresh, known: next };
}

/**
 * Silences that still mean something.
 *
 * Once an episode closes its key can never ring again, so it is dropped rather
 * than kept for the life of the app.
 */
export function pruneSilenced(
  silenced: ReadonlySet<string>,
  alerts: readonly Separation[],
): Set<string> {
  const open = new Set(alerts.map(separationKey));
  return new Set([...silenced].filter(key => open.has(key)));
}

/** `80 m`, `1.4 km`. */
export function metresLabel(metres: number): string {
  const m = Number.isFinite(metres) ? Math.max(0, metres) : 0;
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

/** `3:05 pm`, or an empty string for a time that will not parse. */
export function clockOf(iso: string): string {
  const when = new Date(iso);
  return Number.isNaN(when.getTime())
    ? ''
    : when.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

/** The banner's sentence, as the web panel words it. */
export function separationDetail(alert: Separation): string {
  const near = alert.place ? ` near ${alert.place}` : '';
  const since = clockOf(alert.since);
  return (
    `${alert.driverName}'s phone is ${metresLabel(alert.metres)} from ` +
    `${alert.registration}'s GPS unit${near}${
      since ? ` · since ${since}` : ''
    }.`
  );
}
