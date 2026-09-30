/**
 * Paging through a set of photos full screen — the arithmetic behind the
 * image viewer's gallery mode (swipe, or the ‹ › arrows), kept here so it can
 * be tested without a phone.
 *
 * The arrows wrap round, as the web panel's viewer does: › on the last photo
 * shows the first. A swipe cannot wrap — it rests on whichever page the
 * scroll stopped at.
 *
 * Pure: no React, no network.
 */

/** Any index folded into `0 … count-1`; 0 for an empty set. */
export function wrapIndex(index: number, count: number): number {
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(index)) {
    return 0;
  }
  const whole = Math.trunc(index);
  return ((whole % count) + count) % count;
}

/** One photo back (-1) or on (+1) from `index`, wrapping round at either end. */
export function stepIndex(index: number, delta: number, count: number): number {
  return wrapIndex(index + delta, count);
}

/**
 * The photo a paged, horizontal scroll has come to rest on — the nearest
 * whole page to its offset, never past either end.
 */
export function pageAtOffset(
  offsetX: number,
  pageWidth: number,
  count: number,
): number {
  if (!(pageWidth > 0) || !(count > 0) || !Number.isFinite(offsetX)) {
    return 0;
  }
  const page = Math.round(offsetX / pageWidth);
  return Math.min(count - 1, Math.max(0, page));
}

/** `3 of 7` for the viewer's bar; nothing for a single photo. */
export function pageCounter(index: number, count: number): string {
  return count > 1 ? `${wrapIndex(index, count) + 1} of ${count}` : '';
}

/**
 * Whether moving between two photos should be animated: a neighbour slides
 * in; a wrap from the last photo to the first (or back) jumps, rather than
 * scrolling past every photo in between.
 */
export function slidesTo(from: number, to: number): boolean {
  return Math.abs(to - from) === 1;
}
