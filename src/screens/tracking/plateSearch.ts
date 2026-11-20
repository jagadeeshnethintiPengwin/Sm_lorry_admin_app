/**
 * Finding a lorry in the replay: by any part of its plate, or by where it is.
 *
 * The web panel's `PlatePicker` / `FleetReplay` rules, so both surfaces find
 * the same lorries for the same words. Pure, so they are tested on their own
 * (`__tests__/fleetReplayParity.test.tsx`).
 */

import { mobileMatches, nameMatches, squash } from '@utils/searchNormalise';

/**
 * `AP 31 TE-6165` and `ap31te6165` are one plate to a search — the shared
 * `squash` (`@utils/searchNormalise`), upper case, A–Z and 0–9 only.
 */
export const squashPlate = (text: string): string => squash(text);

/**
 * The plates matching what was typed, best first: those that start with it,
 * then those that merely contain it ("6165" finds AP31TE6165). Spaces, dashes
 * and case are ignored on both sides; nothing typed matches every plate.
 */
export function matchPlates(plates: readonly string[], query: string): string[] {
  const q = squashPlate(query);
  if (!q) {
    return [...plates];
  }
  const starts: string[] = [];
  const contains: string[] = [];
  for (const plate of plates) {
    const squashed = squashPlate(plate);
    if (squashed.startsWith(q)) {
      starts.push(plate);
    } else if (squashed.includes(q)) {
      contains.push(plate);
    }
  }
  return [...starts, ...contains];
}

/** More lorries than this in the replay's list, and it gets its own search. */
export const LIST_FILTER_FROM = 4;

/**
 * A row of the replay's list: the unit (a lorry's box, or a driver's phone),
 * and where it is at the replay's moment.
 */
type ListRow = {
  v: { registration: string | null; driverName?: string | null; driverMobile?: string | null };
  pos: { point: { place?: string | null } } | null;
};

/**
 * The replay's list narrowed by what was typed — a plate (any part, as
 * `matchPlates`), a phone's driver by name or mobile number, or a place
 * ("gajuwaka"), in the list's own order.
 */
export function filterReplayRows<T extends ListRow>(rows: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase();
  if (!words) {
    return [...rows];
  }
  const plates = new Set(matchPlates(rows.map(row => row.v.registration ?? ''), words));
  return rows.filter(
    row =>
      (row.v.registration !== null && plates.has(row.v.registration)) ||
      nameMatches(row.v.driverName, words) ||
      mobileMatches(row.v.driverMobile, words) ||
      Boolean(row.pos?.point.place?.toLowerCase().includes(words)),
  );
}

/**
 * The unit the map shows alone: the one picked in the list (or on the map),
 * while the whole fleet is loaded and it is among it. With one unit already
 * loaded on its own (`plate`) there is nothing to narrow. `idOf` is how a row
 * is keyed — the replay keys by unit id (`unitIdOf`), so a lorry's box and its
 * driver's phone are told apart.
 */
export function soloPlateOf<T extends { registration: string | null }>(
  plate: string | null,
  focusPlate: string | null,
  vehicles: readonly T[],
  idOf: (v: T) => string | null = v => v.registration,
): string | null {
  return !plate && focusPlate && vehicles.some(v => idOf(v) === focusPlate)
    ? focusPlate
    : null;
}
