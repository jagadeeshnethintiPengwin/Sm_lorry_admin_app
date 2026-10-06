import { palette } from '@theme/colors';
import type { LengthTone } from '@utils/routeHistory';

/**
 * A stop's length pill: red from an hour (or while it is still going on),
 * amber from a quarter of one, slate below — `lengthTone` decides which.
 */
export const TONE_STYLE: Record<LengthTone, { fg: string; bg: string }> = {
  long: { fg: palette.redDark, bg: palette.redTint },
  medium: { fg: palette.goldText, bg: palette.goldTint },
  short: { fg: palette.slate700, bg: palette.screenBg },
};

/** The route history's two colours: green for running, red for stopped. */
export const RUNNING = palette.green;
export const STOPPED = palette.red;
/** The kilometres card's tint, under the route blue — the web panel's. */
export const BLUE_TINT = '#eff6ff';
