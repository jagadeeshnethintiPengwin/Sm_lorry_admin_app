import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { LineSticker } from '@components/map/PathLines';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { TripDistance } from '@utils/distance';
import { LINE_COLOURS } from '@utils/mapGraphics';
import {
  routeLegendOf,
  twoToneLine,
  type RouteSplit,
  type TwoToneLine,
} from '@utils/routeSplit';

/**
 * A trip's line in its two colours, and the legend that reads it out.
 *
 * The same premium look on every SMT map: the part already driven solid blue
 * (`completed`), the road still to go a soft slate (`toComplete`), each on a
 * white casing over a soft shadow, round caps — and nothing else on the line.
 * The lorry's own marker sits where the colours meet.
 *
 * `TwoToneLines` draws a worked-out `TwoToneLine` (`twoToneLine`);
 * `TwoToneRoute` is the planned road alone, cut at the trip's progress. Both
 * are fragments of map children — render them inside a `MapView`, before the
 * markers.
 */

export const ROUTE_COLORS = {
  /** Blue — the road already driven. */
  completed: LINE_COLOURS.completed,
  /** Soft slate — the road still to go. */
  remaining: LINE_COLOURS.toComplete,
} as const;

export const TwoToneLines: React.FC<{ line: TwoToneLine | null | undefined }> = memo(
  ({ line }) =>
    line ? (
      <>
        <LineSticker coordinates={line.toComplete} tone="toComplete" />
        <LineSticker coordinates={line.completed} tone="completed" />
      </>
    ) : null,
);
TwoToneLines.displayName = 'TwoToneLines';

export const TwoToneRoute: React.FC<{
  route: RouteSplit;
  /** False once the trip is finished — the whole road is then completed. */
  running?: boolean;
}> = ({ route, running = true }) => {
  const line = useMemo(() => twoToneLine({ route, running }), [route, running]);
  return <TwoToneLines line={line} />;
};

/**
 * `● Completed 128 km   ● To complete 492 km   Total 620 km` — a compact white card
 * floated over the map. `On the way to pickup · Total 620 km` before the load
 * is on board, `Delivered · 620 km` once handed over (see `routeLegendOf`).
 */
export const RouteLegend: React.FC<{
  distance: TripDistance;
  style?: StyleProp<ViewStyle>;
}> = memo(({ distance, style }) => {
  const items = routeLegendOf(distance);
  return (
    <View
      style={[styles.legend, style]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={items.map(item => item.text).join(', ')}
      pointerEvents="none"
    >
      {items.map((item, index) => (
        <View
          key={item.tone ?? 'plain'}
          style={[styles.item, index < items.length - 1 ? styles.itemSpacer : null]}
        >
          {item.tone ? (
            <View
              style={[
                styles.dot,
                item.tone === 'covered'
                  ? { backgroundColor: ROUTE_COLORS.completed }
                  : { backgroundColor: ROUTE_COLORS.remaining, ...styles.dotOutlined },
              ]}
            />
          ) : null}
          <Text
            style={item.tone || items.length === 1 ? styles.text : styles.textTotal}
            numberOfLines={1}
          >
            {item.text}
          </Text>
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  // A pale swatch on a white card needs an edge to be seen.
  dotOutlined: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: palette.slate500,
  },

  legend: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.lg,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: s(1),
  },
  itemSpacer: { marginRight: s(10) },
  dot: {
    width: s(8),
    height: s(8),
    borderRadius: radius.full,
    marginRight: s(4),
  },
  text: font(9, '800', { color: palette.navy }),
  textTotal: font(9, '700', { color: palette.slate700 }),
});
