import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { PATH_BLUE } from '@utils/mapGraphics';

/**
 * The Map | Satellite switch a fleet tracker carries bottom-right — the web
 * panel's: a white pill, the chosen side tinted blue. The caller places it.
 */
export type MapKind = 'standard' | 'hybrid';

const OPTIONS: Array<{ value: MapKind; label: string }> = [
  { value: 'standard', label: 'Map' },
  { value: 'hybrid', label: 'Satellite' },
];

export const MapTypeToggle: React.FC<{
  value: MapKind;
  onChange: (value: MapKind) => void;
  style?: StyleProp<ViewStyle>;
}> = memo(({ value, onChange, style }) => (
  <View style={[styles.pill, style]} accessibilityRole="radiogroup" accessibilityLabel="Map type">
    {OPTIONS.map((option, index) => {
      const on = option.value === value;
      return (
        <Pressable
          key={option.value}
          onPress={() => onChange(option.value)}
          accessibilityRole="radio"
          accessibilityState={{ checked: on }}
          accessibilityLabel={option.value === 'standard' ? 'Map view' : 'Satellite view'}
          hitSlop={4}
          style={[styles.segment, index > 0 ? styles.segmentSpaced : null, on ? styles.segmentOn : null]}
        >
          <Text style={on ? styles.textOn : styles.text}>{option.label}</Text>
        </Pressable>
      );
    })}
  </View>
));
MapTypeToggle.displayName = 'MapTypeToggle';

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    padding: s(3),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    ...shadows.mapMarker,
  },
  segment: {
    paddingVertical: s(5),
    paddingHorizontal: s(11),
    borderRadius: radius.full,
  },
  segmentSpaced: { marginLeft: s(2) },
  segmentOn: { backgroundColor: '#eff6ff' },
  text: font(10, '700', { color: palette.slate500 }),
  textOn: font(10, '800', { color: PATH_BLUE }),
});
