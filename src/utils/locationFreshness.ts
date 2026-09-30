/**
 * How fresh a phone's last position is.
 *
 * The driver's screen drew every fix the same way — a pin on a map — so a
 * position the phone sent two days ago read exactly like one sent a minute
 * ago, and the office took a stale spot for the driver's current one. The web
 * panel calls a fix older than half an hour "not live"; these helpers make the
 * app say the same thing about the same driver.
 */

/** The same half hour the fleet board and the web panel use. */
export const LIVE_FIX_MAX_AGE_MS = 30 * 60 * 1000;

const msOf = (value: string | Date | null | undefined): number | null => {
  if (!value) {
    return null;
  }
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
};

/** `just now` / `12 min ago` / `3 hr ago` / `2 days ago`, or '' with no time. */
export function sinceLabel(
  at: string | Date | null | undefined,
  now: Date = new Date(),
): string {
  const ms = msOf(at);
  if (ms === null) {
    return '';
  }
  const mins = Math.round((now.getTime() - ms) / 60000);
  if (mins < 1) {
    return 'just now';
  }
  if (mins < 60) {
    return `${mins} min ago`;
  }
  const hrs = Math.round(mins / 60);
  if (hrs < 24) {
    return `${hrs} hr ago`;
  }
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export type FixFreshness = {
  /** A position is on file at all. */
  has: boolean;
  /** On file, but older than half an hour (or of unknown age). */
  stale: boolean;
  /** `12 min ago`, or '' when the time is unknown. */
  since: string;
};

/**
 * Whether a fix describes where someone is, or only where they were.
 *
 * A position with no time on it is treated as stale: it cannot be shown to be
 * current, and calling it live is the mistake this exists to stop.
 */
export function fixFreshness(
  lat: number | null | undefined,
  lng: number | null | undefined,
  at: string | Date | null | undefined,
  now: Date = new Date(),
): FixFreshness {
  const has =
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);
  if (!has) {
    return { has: false, stale: false, since: '' };
  }
  const ms = msOf(at);
  const stale = ms === null || now.getTime() - ms > LIVE_FIX_MAX_AGE_MS;
  return { has, stale, since: sinceLabel(at, now) };
}

/** `17.3850, 78.4867` — the honest fallback when a fix has no place name. */
export const coordsLabel = (lat: number, lng: number): string =>
  `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
