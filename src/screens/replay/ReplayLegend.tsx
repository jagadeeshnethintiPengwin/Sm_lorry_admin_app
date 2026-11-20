import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { END_COLOURS, LINE_COLOURS, STOP_COLOURS } from '@utils/mapGraphics';

/**
 * The replay map's key — the web replay's `Legend`: the line (the whole run
 * replayed was driven, so it is all "Completed" — one clean line, nothing on
 * it), the trip's pins (pickup, drop and the numbered stops) and the halts.
 * Only what the map is showing is listed, so a trip with no halts carries no
 * "Halts" entry.
 *
 * Drawn as the map draws them: the pickup pin and drop flag are the app's
 * `EndPin` glyphs, the stops and halts the orange `StopPin`.
 */
export type ReplayLegendItems = {
  /** The driven line is drawn — keyed "Completed". */
  route: boolean;
  pickup: boolean;
  drop: boolean;
  stops: boolean;
  halts: boolean;
};

const Dot: React.FC<{ colour: string; letter?: string; icon?: IconName; spaced?: boolean }> = ({
  colour,
  letter,
  icon,
  spaced,
}) => (
  <View style={[styles.dot, { backgroundColor: colour }, spaced ? styles.dotSpaced : null]}>
    {icon ? (
      <Icon name={icon} size={8} color={palette.white} strokeWidth={2.8} />
    ) : (
      <Text style={styles.dotText}>{letter}</Text>
    )}
  </View>
);

/** Every entry the legend might hold, in the web's order. */
export function legendLabels(items: ReplayLegendItems): string[] {
  const labels: string[] = [];
  if (items.route) {
    labels.push('Completed');
  }
  if (items.pickup || items.drop || items.stops) {
    labels.push('Stops');
  }
  if (items.halts) {
    labels.push('Halts');
  }
  return labels;
}

const ReplayLegendComponent: React.FC<{ items: ReplayLegendItems }> = ({ items }) => {
  const labels = legendLabels(items);
  if (!labels.length) {
    return null;
  }
  const pins = items.pickup || items.drop || items.stops;
  return (
    <View
      style={styles.card}
      pointerEvents="none"
      accessible
      accessibilityLabel={`Map legend: ${labels.join(', ')}`}
    >
      {items.route ? (
        <View style={styles.item}>
          <View style={styles.bar} />
          <Text style={styles.text}>Completed</Text>
        </View>
      ) : null}
      {pins ? (
        <View style={styles.item}>
          {items.pickup ? <Dot colour={END_COLOURS.pickup} icon="map-pin" /> : null}
          {items.drop ? <Dot colour={END_COLOURS.drop} icon="flag" spaced={items.pickup} /> : null}
          {items.stops ? (
            <Dot colour={STOP_COLOURS.done} letter="#" spaced={items.pickup || items.drop} />
          ) : null}
          <Text style={styles.text}>Stops</Text>
        </View>
      ) : null}
      {items.halts ? (
        <View style={styles.item}>
          <Dot colour={STOP_COLOURS.done} letter="H" />
          <Text style={styles.text}>Halts</Text>
        </View>
      ) : null}
    </View>
  );
};

export const ReplayLegend = memo(ReplayLegendComponent);
ReplayLegend.displayName = 'ReplayLegend';

const DOT = 14;

const styles = StyleSheet.create({
  card: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingTop: s(3),
    paddingBottom: s(5),
    paddingLeft: s(9),
    paddingRight: s(1),
    borderRadius: radius.lg,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },
  // Row gaps by margins — `gap` misbehaves on this New Architecture build.
  item: { flexDirection: 'row', alignItems: 'center', marginTop: s(2), marginRight: s(9) },
  text: { ...font(8.5, '800', { color: palette.navy }), marginLeft: s(5) },
  // The line in small: the colour on its white casing.
  bar: {
    width: 18,
    height: 6,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: palette.white,
    backgroundColor: LINE_COLOURS.completed,
    ...shadows.subtle,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotSpaced: { marginLeft: 3 },
  dotText: font(8, '800', { color: palette.white }),
});
