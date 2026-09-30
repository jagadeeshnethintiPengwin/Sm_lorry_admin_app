/**
 * The image viewer's gallery mode: arrows that wrap round, a swipe that rests
 * on the nearest page, and the `3 of 7` in its bar.
 */
import {
  pageAtOffset,
  pageCounter,
  slidesTo,
  stepIndex,
  wrapIndex,
} from '../src/utils/photoPager';

describe('wrapIndex', () => {
  it('folds any index into the set', () => {
    expect(wrapIndex(0, 3)).toBe(0);
    expect(wrapIndex(3, 3)).toBe(0);
    expect(wrapIndex(-1, 3)).toBe(2);
    expect(wrapIndex(7, 3)).toBe(1);
    expect(wrapIndex(1.8, 3)).toBe(1);
  });

  it('is 0 for an empty set or nonsense', () => {
    expect(wrapIndex(2, 0)).toBe(0);
    expect(wrapIndex(NaN, 3)).toBe(0);
    expect(wrapIndex(1, NaN)).toBe(0);
  });
});

describe('stepIndex', () => {
  it('moves one either way and wraps at the ends, like the web viewer', () => {
    expect(stepIndex(0, 1, 4)).toBe(1);
    expect(stepIndex(3, 1, 4)).toBe(0);
    expect(stepIndex(0, -1, 4)).toBe(3);
    expect(stepIndex(0, 1, 1)).toBe(0);
  });
});

describe('pageAtOffset', () => {
  it('rests on the nearest whole page', () => {
    expect(pageAtOffset(0, 360, 5)).toBe(0);
    expect(pageAtOffset(720, 360, 5)).toBe(2);
    expect(pageAtOffset(890, 360, 5)).toBe(2);
    expect(pageAtOffset(910, 360, 5)).toBe(3);
  });

  it('never goes past either end', () => {
    expect(pageAtOffset(-50, 360, 5)).toBe(0);
    expect(pageAtOffset(9999, 360, 5)).toBe(4);
  });

  it('is 0 before the stage is measured', () => {
    expect(pageAtOffset(720, 0, 5)).toBe(0);
    expect(pageAtOffset(720, 360, 0)).toBe(0);
  });
});

describe('pageCounter', () => {
  it('counts from one, and says nothing for a single photo', () => {
    expect(pageCounter(2, 7)).toBe('3 of 7');
    expect(pageCounter(0, 1)).toBe('');
    expect(pageCounter(0, 0)).toBe('');
  });
});

describe('slidesTo', () => {
  it('slides to a neighbour and jumps on a wrap', () => {
    expect(slidesTo(1, 2)).toBe(true);
    expect(slidesTo(2, 1)).toBe(true);
    expect(slidesTo(4, 0)).toBe(false);
    expect(slidesTo(0, 4)).toBe(false);
  });
});
