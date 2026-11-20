import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import {
  TONE_COLOURS,
  pointDetail,
  pointStyle,
  type MapSignalPoint,
} from '@utils/gpsSignals';

/**
 * The card a tapped GPS point opens over the map — the web panel's point
 * card: when the fix was taken (India time), what sent it, how sure it was,
 * how fast the lorry was going, how late it arrived, and "Replayed" / "Late"
 * when it was. In the stop card's place: picking one closes the other.
 */
export const SignalPointCard: React.FC<{
  point: MapSignalPoint;
  onClose: () => void;
}> = memo(({ point, onClose }) => {
  const detail = pointDetail(point);
  const style = pointStyle(point);
  return (
    <View style={styles.card} accessibilityLabel="GPS point details" testID="signal-point-card">
      <View style={styles.head}>
        <View style={[styles.dot, { backgroundColor: style.colour, opacity: style.opacity }]} />
        <View style={styles.headBody}>
          <Text style={styles.kicker}>GPS POINT</Text>
          <Text style={styles.title} numberOfLines={1}>
            {detail.title}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={s(10)}
          accessibilityRole="button"
          accessibilityLabel="Close GPS point details"
          style={({ pressed }) => [styles.close, pressed ? styles.pressed : null]}
        >
          <Icon name="x" size={13} color={palette.slate500} />
        </Pressable>
      </View>

      <View style={styles.rows}>
        {detail.rows.map(([label, value], index) => (
          <View key={label} style={[styles.row, index > 0 ? styles.rowSpaced : null]}>
            <Text style={styles.rowLabel}>{label}</Text>
            <Text style={styles.rowValue} numberOfLines={1}>
              {value}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.foot}>
        {detail.badges.map(badge => (
          <View key={badge} style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ))}
        <Text style={styles.coords} numberOfLines={1}>
          {`${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`}
        </Text>
      </View>
    </View>
  );
});
SignalPointCard.displayName = 'SignalPointCard';

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  card: {
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    paddingTop: s(10),
    paddingBottom: s(9),
    ...shadows.elevatedCard,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: s(10) },
  dot: {
    width: s(10),
    height: s(10),
    borderRadius: radius.full,
    marginTop: s(4),
  },
  headBody: { flex: 1, minWidth: 0, marginLeft: s(8) },
  kicker: font(7.5, '800', { color: palette.slate500, letterSpacing: 1 }),
  title: { ...font(11.5, '800', { color: palette.navy }), marginTop: s(1) },
  close: {
    width: s(24),
    height: s(24),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: s(6),
  },
  rows: {
    marginTop: s(8),
    marginHorizontal: s(10),
    paddingVertical: s(6),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
    backgroundColor: palette.screenBg,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowSpaced: { marginTop: s(3) },
  rowLabel: { ...font(9, '700', { color: palette.slate500 }), width: s(62) },
  rowValue: { ...font(9.5, '800', { color: palette.navy }), flex: 1 },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: s(7),
    paddingHorizontal: s(10),
  },
  badge: {
    paddingHorizontal: s(5),
    paddingVertical: s(1),
    borderRadius: radius.xs,
    backgroundColor: TONE_COLOURS.amber.bg,
    marginRight: s(4),
  },
  badgeText: font(8.5, '800', { color: TONE_COLOURS.amber.fg }),
  coords: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginLeft: 'auto',
  },
});
