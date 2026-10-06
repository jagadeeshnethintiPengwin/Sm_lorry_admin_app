import React, { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { alpha, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * A row of filter chips, each with its count — the status tabs of the fleet
 * lists, the document kinds, a request's states, a record's sections.
 *
 * One component for all of them because they are one idea: pick a slice of
 * the list and see how big every slice is before picking. The chips scroll
 * sideways rather than wrapping, so seven document kinds cost one line, and
 * the look is the date filter's (navy when on) so the two rows read as a set.
 */
export type FilterChip<K extends string> = {
  key: K;
  label: string;
  /** Omitted for a chip that is not a count (a section tab). */
  count?: number;
  /** A status colour dot before the label (the Fleet screen's motions). */
  dot?: string;
};

export type FilterChipsProps<K extends string> = {
  chips: ReadonlyArray<FilterChip<K>>;
  value: K;
  onChange: (key: K) => void;
  style?: StyleProp<ViewStyle>;
  /** Accessibility name for the row, e.g. "Vehicle status". */
  label?: string;
};

function FilterChipsComponent<K extends string>({
  chips,
  value,
  onChange,
  style,
  label,
}: FilterChipsProps<K>) {
  return (
    <View style={[styles.wrap, style]} accessibilityLabel={label}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        keyboardShouldPersistTaps="handled"
      >
        {chips.map((chip, index) => {
          const on = chip.key === value;
          return (
            <Pressable
              key={chip.key}
              onPress={() => onChange(chip.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={
                chip.count === undefined ? chip.label : `${chip.label}, ${chip.count}`
              }
              style={({ pressed }) => [
                styles.chip,
                index > 0 && styles.chipGap,
                on && styles.chipOn,
                pressed && styles.pressed,
              ]}
            >
              {chip.dot ? (
                <View style={[styles.dot, { backgroundColor: chip.dot }]} />
              ) : null}
              <Text style={on ? styles.textOn : styles.text}>{chip.label}</Text>
              {chip.count !== undefined ? (
                <View style={[styles.count, on && styles.countOn]}>
                  <Text style={on ? styles.countTextOn : styles.countText}>
                    {chip.count}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export const FilterChips = memo(FilterChipsComponent) as typeof FilterChipsComponent;

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: s(12), paddingTop: s(10) },
  row: { alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  chipGap: { marginLeft: s(6) },
  chipOn: { backgroundColor: palette.navy, borderColor: palette.navy },
  pressed: { opacity: 0.8 },
  dot: { width: s(7), height: s(7), borderRadius: radius.full, marginRight: s(5) },
  text: font(9.5, '700', { color: palette.slate500 }),
  textOn: font(9.5, '800', { color: palette.white }),
  count: {
    marginLeft: s(5),
    minWidth: s(16),
    paddingHorizontal: s(4),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
  },
  countOn: { backgroundColor: alpha.white25 },
  countText: font(8.5, '800', { color: palette.navy, lineHeight: 1.5 }),
  countTextOn: font(8.5, '800', { color: palette.white, lineHeight: 1.5 }),
});
