/**
 * Finding a lorry in the replay: by any part of its plate, or by where it is.
 *
 * The web panel's `PlatePicker` / `FleetReplay` rules, so both surfaces find
 * the same lorries for the same words. Pure, so they are tested on their own
 * (`__tests__/fleetReplayParity.test.tsx`).
 */

/** `AP 31 TE-6165` and `ap31te6165` are one plate to a search. */
export const squashPlate = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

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

/** A row of the replay's list: the lorry, and where it is at the replay's moment. */
type ListRow = {
  v: { registration: string };
  pos: { point: { place?: string | null } } | null;
};

/**
 * The replay's list narrowed by what was typed — a plate (any part, as
 * `matchPlates`) or a place ("gajuwaka"), in the list's own order.
 */
export function filterReplayRows<T extends ListRow>(rows: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase();
  if (!words) {
    return [...rows];
  }
  const plates = new Set(matchPlates(rows.map(row => row.v.registration), words));
  return rows.filter(
    row =>
      plates.has(row.v.registration) ||
      Boolean(row.pos?.point.place?.toLowerCase().includes(words)),
  );
}

/**
 * The lorry the map shows alone: the one picked in the list (or on the map),
 * while the whole fleet is loaded and it is among it. With one lorry already
 * loaded on its own (`plate`) there is nothing to narrow.
 */
export function soloPlateOf(
  plate: string | null,
  focusPlate: string | null,
  vehicles: readonly { registration: string }[],
): string | null {
  return !plate && focusPlate && vehicles.some(v => v.registration === focusPlate)
    ? focusPlate
    : null;
}
