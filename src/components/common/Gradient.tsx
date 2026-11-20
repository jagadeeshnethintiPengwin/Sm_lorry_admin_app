import React, { memo } from 'react';
import {
  StyleProp,
  StyleSheet,
  View,
  ViewProps,
  ViewStyle,
} from 'react-native';
import LinearGradientNative from 'react-native-linear-gradient';

/**
 * A New-Architecture-safe drop-in for `react-native-linear-gradient`.
 *
 * `react-native-linear-gradient` 2.8.3 ships no Fabric component, so under the
 * New Architecture it runs through the legacy-interop layer — and on iOS that
 * layer **ignores the gradient view's own `padding` and mislays its
 * children**. The customer and driver apps hit it first: a header came through
 * as an empty band shoved below the status bar, a hero's tile bled out of the
 * left corner while its button was clipped off the right. Android's interop
 * lays it out correctly, which is why nobody saw it there. This app's heroes,
 * dialog headers, sign-in field and floating buttons all put their padding and
 * children *on* the gradient in exactly the same way.
 *
 * The gradient itself paints fine — only its box model is broken. So the
 * native gradient is kept purely as an absolute-fill *background*, and the
 * padding and children go to a normal `View`, which Fabric lays out. For a
 * gradient used as a plain fill (no padding, no children) the result is the
 * same; for a padded container it is the fix. The props mirror the ones used
 * here, so the swap is import-only — every `<LinearGradient>` stays as written.
 *
 * Unlike the sibling apps' wrapper, the container is not `overflow: hidden`.
 * Several of these gradients carry a shadow (the floating add buttons, the
 * booking cards, the dashboard call to action), and on iOS clipping a view
 * clips its shadow with it. The square-cornered gradient is clipped to the
 * container's radius by a plain inner view instead, which leaves the shadow —
 * and any child that deliberately overhangs the edge — exactly as before.
 *
 * `ProgressBar` (an animated gradient) and `Avatar` (a centred disc with no
 * padding) stay on the raw library, as they do in the sibling apps.
 */
type GradientPoint = { x: number; y: number };

export type GradientProps = Omit<ViewProps, 'children'> & {
  colors: readonly string[];
  locations?: readonly number[] | null;
  start?: GradientPoint;
  end?: GradientPoint;
  useAngle?: boolean;
  angle?: number;
  angleCenter?: GradientPoint;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/** The corner radii a container may declare, carried over to the clip. */
const RADIUS_KEYS = [
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderTopStartRadius',
  'borderTopEndRadius',
  'borderBottomStartRadius',
  'borderBottomEndRadius',
] as const;

/**
 * A colour that certainly paints solid — `#rgb`, `#rrggbb` or `rgb(…)`.
 *
 * Only a solid first stop is used as the container's backing: it removes the
 * one-frame flash before the gradient paints and gives an iOS shadow something
 * opaque to cast from. A translucent stop must not be laid under the whole
 * gradient, or a fade would arrive already filled in.
 */
const isSolid = (color: string | undefined): color is string =>
  typeof color === 'string' &&
  (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim()) ||
    /^rgb\(/i.test(color.trim()));

const GradientComponent: React.FC<GradientProps> = ({
  colors,
  locations,
  start,
  end,
  useAngle,
  angle,
  angleCenter,
  style,
  children,
  ...rest
}) => {
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const radii: ViewStyle = {};
  for (const key of RADIUS_KEYS) {
    if (flat[key] !== undefined) {
      (radii as Record<string, unknown>)[key] = flat[key];
    }
  }
  const backing = colors && colors.length > 0 ? colors[0] : undefined;

  return (
    <View
      style={[
        isSolid(backing) ? { backgroundColor: backing } : null,
        // A `style` that sets its own background still wins: spread last.
        style,
      ]}
      {...rest}
    >
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, radii, styles.clip]}
      >
        <LinearGradientNative
          colors={colors as string[]}
          locations={locations as number[] | undefined}
          start={start}
          end={end}
          useAngle={useAngle}
          angle={angle}
          angleCenter={angleCenter}
          style={StyleSheet.absoluteFill}
        />
      </View>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});

export const Gradient = memo(GradientComponent);
Gradient.displayName = 'Gradient';
