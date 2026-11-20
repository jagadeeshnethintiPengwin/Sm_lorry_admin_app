import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { MapSignals } from '@utils/gpsSignals';
import { gpsPointsCaption, hasSignalsToShow } from '@utils/signalMap';

/**
 * "Show GPS points" — the route history's optional diagnostic switch for its
 * map's dots (off by default), with how many there are ("512 points"). Off,
 * the map draws nothing but the two-tone line; gaps are never drawn — the GPS
 * signals panel lists them. The web panel's `GpsPointsToggle`, a checkbox
 * row; hidden when the history carries nothing to show (an older server sends
 * no `signals` at all).
 */
export const GpsPointsToggle: React.FC<{
  signals: MapSignals | null;
  shown: boolean;
  onChange: (next: boolean) => void;
  style?: StyleProp<ViewStyle>;
}> = memo(({ signals, shown, onChange, style }) => {
  if (!hasSignalsToShow(signals)) {
    return null;
  }
  const caption = gpsPointsCaption(signals);
  return (
    <Pressable
      onPress={() => onChange(!shown)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: shown }}
      accessibilityLabel="Show GPS points"
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null, style]}
      testID="gps-points-toggle"
    >
      <View style={[styles.box, shown ? styles.boxOn : null]}>
        {shown ? <Icon name="check" size={10} color={palette.white} /> : null}
      </View>
      <Text style={styles.label}>Show GPS points</Text>
      <Text style={styles.caption} numberOfLines={1}>
        {caption.points}
      </Text>
    </Pressable>
  );
});
GpsPointsToggle.displayName = 'GpsPointsToggle';

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(7),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.gray200,
    backgroundColor: palette.white,
  },
  box: {
    width: s(15),
    height: s(15),
    borderRadius: radius.xs,
    borderWidth: s(1.5),
    borderColor: palette.slate400,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { borderColor: palette.navy, backgroundColor: palette.navy },
  label: { ...font(10.5, '800', { color: palette.navy }), marginLeft: s(8) },
  caption: {
    ...font(9, '700', { color: palette.slate500 }),
    flex: 1,
    textAlign: 'right',
    marginLeft: s(8),
  },
});
