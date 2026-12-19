import { Dimensions, PixelRatio, StyleSheet } from 'react-native';
import {
  widthPercentageToDP,
  heightPercentageToDP,
} from 'react-native-responsive-screen';

/**
 * `customer-app.html` authors every screen inside a `.phone > .screen` box of
 * exactly 310 x 640 CSS pixels. Every dimension in this codebase is lifted
 * verbatim from that mock-up and converted through the helpers below, so the
 * rendered output keeps identical proportions on any device.
 *
 * The conversion is expressed through `react-native-responsive-screen`:
 * a value of `x` design-px is `x / 310` of the screen width, i.e.
 * `widthPercentageToDP((x / 310) * 100)`.
 */
export const DESIGN_WIDTH = 310;
export const DESIGN_HEIGHT = 640;

const { width, height } = Dimensions.get('window');

export const SCREEN_WIDTH = width;
export const SCREEN_HEIGHT = height;

/**
 * The base dimensions that drive scaling.
 *
 * `scale(size)` is `(size / 310) * width`, taken from the 310px-wide mock. On a
 * phone that factor is ~1.2–1.3; on an 820dp tablet it is ~2.6, so every font,
 * padding and radius nearly tripled and the UI looked blown up. On a tablet the
 * base is capped to a large-phone size (kept in the mock's 310:640 aspect) so
 * text and spacing stay premium and centred; phones are left exactly as before.
 */
const IS_TABLET = Math.min(width, height) >= 600;
const TABLET_BASE_WIDTH = 430;
const BASE_WIDTH = IS_TABLET ? TABLET_BASE_WIDTH : width;
const BASE_HEIGHT = IS_TABLET
  ? Math.round(TABLET_BASE_WIDTH * (DESIGN_HEIGHT / DESIGN_WIDTH))
  : height;

/** Horizontal scale — widths, padding, font sizes, radii. */
export const scale = (size: number): number =>
  IS_TABLET
    ? (size / DESIGN_WIDTH) * BASE_WIDTH
    : widthPercentageToDP(`${(size / DESIGN_WIDTH) * 100}%`);

/** Vertical scale — heights that should track viewport height. */
export const verticalScale = (size: number): number =>
  IS_TABLET
    ? (size / DESIGN_HEIGHT) * BASE_HEIGHT
    : heightPercentageToDP(`${(size / DESIGN_HEIGHT) * 100}%`);

/**
 * Moderate scale — softens the curve so text/controls do not become oversized
 * on tablets. `factor` 0 = no scaling, 1 = full scaling.
 */
export const moderateScale = (size: number, factor = 0.5): number =>
  size + (scale(size) - size) * factor;

/** Rounds to the nearest device pixel so hairlines stay crisp. */
const round = (value: number): number => PixelRatio.roundToNearestPixel(value);

// Short aliases used throughout the app.
export const s = (size: number) => round(scale(size));
export const vs = (size: number) => round(verticalScale(size));
export const ms = (size: number, factor = 0.5) =>
  round(moderateScale(size, factor));

/** Font scale — typography ranges from 7px to 20px in the mock. */
export const fs = (size: number) => round(scale(size));

/**
 * A straight percentage of the viewport, for the few places that want one.
 *
 * `s()` and friends convert a measurement taken from the 310px mock, which is
 * what almost everything here needs. These are the escape hatch for a value
 * expressed as a share of the screen in its own right — a dialog inset that
 * should breathe with the display rather than track a number lifted from the
 * design.
 */
export const wp = (percent: number) => round(widthPercentageToDP(`${percent}%`));
export const hp = (percent: number) =>
  round(heightPercentageToDP(`${percent}%`));

/**
 * The mock uses `1px` borders. `hairlineWidth` is the thinnest line the device
 * can draw without anti-aliasing blur — the closest visual equivalent.
 */
export const hairline = StyleSheet.hairlineWidth;

export const isSmallDevice = width < 350;
export const isTablet = Math.min(width, height) >= 600;
export const isLandscape = width > height;
