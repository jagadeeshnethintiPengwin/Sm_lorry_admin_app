/**
 * Where to scroll a screen so one of its sections comes into view — for the
 * trip screen's "View report" and "Reply" links, which reach the customer's
 * delivery report and the conversation at the very end of the page.
 *
 * A section at the foot of a page can sit less than a screen from the bottom,
 * and asking the scroll view for an offset past its end leaves blank space on
 * iOS until the next touch. So the target stops at the furthest the content
 * can actually scroll, once that is known.
 *
 * Pure: no React.
 */
export function scrollTargetY(
  anchorY: number,
  options: {
    /** The scroll content's full height, when measured. */
    contentHeight?: number;
    /** The visible height of the scroll view, when measured. */
    viewportHeight?: number;
    /** Room to leave above the section, so its heading is not flush to the top. */
    lead?: number;
  } = {},
): number {
  const { contentHeight = 0, viewportHeight = 0, lead = 0 } = options;
  const wanted = Math.max(0, (Number.isFinite(anchorY) ? anchorY : 0) - lead);
  if (contentHeight > 0 && viewportHeight > 0) {
    const furthest = Math.max(0, contentHeight - viewportHeight);
    return Math.min(wanted, furthest);
  }
  return wanted;
}
