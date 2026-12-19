import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { palette } from '@theme/colors';
import { SOURCE_META } from '@utils/liveFleet';
import type { TrackSource } from '@utils/mapGraphics';

/**
 * The truck every SMT map draws — the web panel's `TruckTopDown`, path for
 * path: a lorry seen from above, nose up, cab and mirrors ahead of a long
 * ribbed body, in the colour of what it is doing. Its marker turns it to the
 * heading; this draws it facing north.
 *
 * Sizes are the shared spec's, in points, not run through `s()`: the same
 * truck in every app, as the two-colour road is the same weight in every app.
 */

/** The glyph's own size — the spec's `viewBox="0 0 18 40"`, drawn 1:1. */
export const TRUCK_WIDTH = 18;
export const TRUCK_LENGTH = 40;
/** The square it turns in — its length and a little, so no heading clips it. */
export const TRUCK_BOX = 44;
/** The corner badge that says which feed placed the lorry. */
export const SOURCE_BADGE = 14;

export const TruckGlyph: React.FC<{
  colour: string;
  /** Scale for a legend swatch; 1 on the map. */
  scale?: number;
}> = memo(({ colour, scale = 1 }) => (
  <Svg width={TRUCK_WIDTH * scale} height={TRUCK_LENGTH * scale} viewBox="0 0 18 40">
    {/* Mirrors */}
    <Rect x={0.4} y={4.2} width={2.6} height={3.2} rx={1} fill="#1f2937" />
    <Rect x={15} y={4.2} width={2.6} height={3.2} rx={1} fill="#1f2937" />
    {/* Cab, a shade darker than the body */}
    <Rect x={2.5} y={1} width={13} height={10} rx={3} fill={colour} />
    <Rect
      x={2.5}
      y={1}
      width={13}
      height={10}
      rx={3}
      fill="#000"
      fillOpacity={0.18}
      stroke="#111827"
      strokeOpacity={0.5}
    />
    <Path d="M4.6 3.2h8.8l-1 3H5.6z" fill="#e0f2fe" fillOpacity={0.95} />
    {/* Coupling */}
    <Rect x={7} y={10.6} width={4} height={1.8} fill="#374151" />
    {/* Body, ribbed like a tarpaulin, with a sheen down one side */}
    <Rect
      x={1.5}
      y={12}
      width={15}
      height={27}
      rx={2}
      fill={colour}
      stroke="#111827"
      strokeOpacity={0.5}
    />
    <Path d="M2.6 18.5h12.8M2.6 25h12.8M2.6 31.5h12.8" stroke="#000" strokeOpacity={0.18} />
    <Rect x={3} y={13.6} width={2.6} height={23.8} rx={1.3} fill="#fff" fillOpacity={0.25} />
  </Svg>
));

/**
 * The truck for a legend row: small and on its side, in a box the size it
 * shows, so the label beside it lines up as it would beside a dot.
 */
export const LegendTruck: React.FC<{ colour: string; scale?: number }> = memo(
  ({ colour, scale = 0.4 }) => (
    <View
      style={[
        styles.legendBox,
        { width: TRUCK_LENGTH * scale, height: TRUCK_WIDTH * scale },
      ]}
    >
      <View style={styles.legendTurn}>
        <TruckGlyph colour={colour} scale={scale} />
      </View>
    </View>
  ),
);

/**
 * Which feed is placing the lorry, on the corner of its marker — the web's
 * `SourceBadge`: a handset for the driver's phone, a broadcasting unit for
 * the lorry's GPS box, a clock for a point that is only history. Kept upright
 * while the truck turns.
 */
export const SourceBadge: React.FC<{
  source: TrackSource;
  style?: StyleProp<ViewStyle>;
}> = memo(({ source, style }) => {
  // A feed the app doesn't know (an older build meeting a newer API, say) must
  // grey the badge, never white-screen the whole map — fall back to last-known.
  const meta = SOURCE_META[source] ?? SOURCE_META['last-known'];
  return (
  <View style={[styles.badge, { backgroundColor: meta.color }, style]}>
    <Svg
      width={8}
      height={8}
      viewBox="0 0 24 24"
      fill="none"
      stroke={palette.white}
      strokeWidth={3}
    >
      {source === 'app' ? (
        <>
          <Rect x={6} y={2} width={12} height={20} rx={2} />
          <Path d="M11 18h2" />
        </>
      ) : source === 'tracker' ? (
        <>
          <Path d="M12 20v-8" />
          <Path d="M8 8a5 5 0 0 1 8 0" />
          <Path d="M5 5a9 9 0 0 1 14 0" />
        </>
      ) : (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 7v5l3 2" />
        </>
      )}
    </Svg>
  </View>
  );
});

const styles = StyleSheet.create({
  legendBox: { alignItems: 'center', justifyContent: 'center' },
  legendTurn: { transform: [{ rotate: '90deg' }] },
  badge: {
    width: SOURCE_BADGE,
    height: SOURCE_BADGE,
    borderRadius: SOURCE_BADGE / 2,
    borderWidth: 2,
    borderColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
