import React, { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { STOP_COLOURS } from '@utils/mapGraphics';
import { haltSpan, haltWhen, type MapStop } from '@utils/routeHistory';

import { areaKey, useAreaNames } from './areaNames';

/**
 * The picked trip's halts, under its live position — numbered as on the map,
 * oldest first, each with when, how long and where (looked up for a halt the
 * server sent without a place). Tapping one opens its card and flies the map
 * to it. A strip rather than a column, so the card stays short; it scrolls
 * sideways when a long trip has many. The web panel's `HaltStrip`.
 */
export const HaltStrip: React.FC<{
  halts: MapStop[];
  pickedKey: string | null;
  onPick: (halt: MapStop) => void;
  now: number;
}> = memo(({ halts, pickedKey, onPick, now }) => {
  const names = useAreaNames(halts.filter(h => !h.place));
  if (halts.length === 0) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.none}>No halts on this trip so far.</Text>
      </View>
    );
  }
  const total = halts.reduce((sum, h) => sum + h.minutes, 0);
  const stoppedNow = halts.some(h => h.ongoing);
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.title}>HALTS ON THIS TRIP</Text>
        <Text style={styles.totals} numberOfLines={1}>
          {`${halts.length} ${halts.length === 1 ? 'stop' : 'stops'} · ${haltSpan(total)} stopped`}
        </Text>
        {stoppedNow ? (
          <View style={styles.nowChip}>
            <Text style={styles.nowText}>STOPPED NOW</Text>
          </View>
        ) : null}
      </View>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        keyboardShouldPersistTaps="handled"
      >
        {halts.map((halt, index) => {
          const on = halt.key === pickedKey;
          const colour = halt.ongoing ? STOP_COLOURS.ongoing : STOP_COLOURS.done;
          const where =
            halt.place ??
            names[areaKey(halt.lat, halt.lng)] ??
            `${halt.lat.toFixed(4)}, ${halt.lng.toFixed(4)}`;
          return (
            <Pressable
              key={halt.key}
              // Always a pick, never a toggle: the halt the map is on flies back into view.
              onPress={() => onPick(halt)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Halt ${halt.number}, ${haltSpan(halt.minutes)}, ${where}. Show on the map`}
              style={({ pressed }) => [
                styles.chip,
                index > 0 ? styles.chipSpaced : null,
                on
                  ? {
                      borderColor: colour,
                      backgroundColor: halt.ongoing ? palette.redTint : '#fff7ed',
                    }
                  : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <View style={[styles.badge, { backgroundColor: colour }]}>
                <Text style={styles.badgeText}>{halt.number}</Text>
              </View>
              <View style={styles.chipBody}>
                <Text style={styles.when} numberOfLines={1}>
                  {haltWhen(halt, now)}
                </Text>
                <Text style={[styles.span, { color: colour }]} numberOfLines={1}>
                  {haltSpan(halt.minutes)}
                  {halt.source === 'manual' ? (
                    <Text style={styles.manual}>{' · logged by driver'}</Text>
                  ) : null}
                </Text>
                <Text style={styles.where} numberOfLines={1}>
                  {halt.note ? `${halt.note} · ${where}` : where}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
});
HaltStrip.displayName = 'HaltStrip';

const CHIP_WIDTH = s(176);

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  wrap: {
    marginTop: s(9),
    paddingTop: s(8),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  none: font(9.5, '700', { color: palette.slate500 }),
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: s(6) },
  title: {
    ...font(8, '800', { color: palette.red, letterSpacing: 0.8 }),
    marginRight: s(6),
  },
  totals: { ...font(9, '800', { color: palette.navy }), flexShrink: 1, marginRight: s(6) },
  nowChip: {
    paddingHorizontal: s(6),
    paddingVertical: s(1.5),
    borderRadius: radius.full,
    backgroundColor: STOP_COLOURS.ongoing,
  },
  nowText: font(7.5, '800', { color: palette.white, letterSpacing: 0.4 }),
  row: { paddingRight: s(2) },
  chip: {
    width: CHIP_WIDTH,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(6),
    paddingHorizontal: s(7),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  chipSpaced: { marginLeft: s(6) },
  badge: {
    width: s(20),
    height: s(20),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: font(9, '800', { color: palette.white }),
  chipBody: { flex: 1, minWidth: 0, marginLeft: s(6) },
  when: font(9, '800', { color: palette.navy }),
  span: { ...font(9, '800'), marginTop: s(1) },
  manual: font(8.5, '700', { color: palette.slate500 }),
  where: { ...font(8.5, '600', { color: palette.slate500 }), marginTop: s(1) },
});
