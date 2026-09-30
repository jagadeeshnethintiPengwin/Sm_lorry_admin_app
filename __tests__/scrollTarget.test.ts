/**
 * "View report" / "Reply" on Trip Details scroll to sections at the foot of
 * the page — never past the end of the content.
 */
import { scrollTargetY } from '../src/utils/scrollTarget';

describe('scrollTargetY', () => {
  it('leaves a little room above the section', () => {
    expect(scrollTargetY(500, { lead: 8 })).toBe(492);
  });

  it('stops at the furthest the content can scroll', () => {
    expect(
      scrollTargetY(2800, {
        contentHeight: 3000,
        viewportHeight: 600,
        lead: 8,
      }),
    ).toBe(2400);
    expect(
      scrollTargetY(1000, {
        contentHeight: 3000,
        viewportHeight: 600,
        lead: 8,
      }),
    ).toBe(992);
  });

  it('never scrolls above the top', () => {
    expect(scrollTargetY(4, { lead: 8 })).toBe(0);
    expect(
      scrollTargetY(300, { contentHeight: 400, viewportHeight: 600 }),
    ).toBe(0);
    expect(scrollTargetY(NaN)).toBe(0);
  });

  it('goes straight to the section before the sizes are known', () => {
    expect(scrollTargetY(1500, { contentHeight: 0, viewportHeight: 600 })).toBe(
      1500,
    );
  });
});
