import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/**
 * The fleet replay's two lorry controls, floated under the top bar: the
 * searchable lorry picker ("All lorries · search a registration", gold once
 * one lorry is loaded alone, with a × back to all), and the chip that says
 * the map is showing one lorry only — the web panel's `PlatePicker` button
 * and `SoloChip`.
 */

/** Opens the lorry search; lit gold while one lorry is replayed alone. */
export const PlatePickerField: React.FC<{
  /** The unit replayed alone, by name — `AP31TE6165`, `SMT181 · Driver mobile`. */
  plate: string | null;
  /** That unit is a driver's phone — the field carries a handset, not a truck. */
  phone?: boolean;
  onOpen: () => void;
  onClear: () => void;
  style?: StyleProp<ViewStyle>;
}> = memo(({ plate, phone = false, onOpen, onClear, style }) => (
  <View style={[styles.pickerRow, style]}>
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={
        plate
          ? `Replaying ${plate} alone. Search another lorry`
          : 'All lorries. Search a plate, driver or mobile'
      }
      style={({ pressed }) => [
        styles.picker,
        plate ? styles.pickerOn : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon
        name={plate ? (phone ? 'smartphone' : 'truck') : 'search'}
        size={13}
        color={plate ? palette.navy : palette.slate400}
      />
      <Text style={plate ? styles.plate : styles.placeholder} numberOfLines={1}>
        {plate ?? 'All lorries · search a plate, driver or mobile'}
      </Text>
      <Icon name="chevron-down" size={12} color={plate ? palette.navy : palette.slate400} />
    </Pressable>
    {plate ? (
      <Pressable
        onPress={onClear}
        hitSlop={s(6)}
        accessibilityRole="button"
        accessibilityLabel="Show all lorries"
        style={({ pressed }) => [styles.clear, pressed ? styles.pressed : null]}
      >
        <Icon name="x" size={14} color={palette.navy} />
      </Pressable>
    ) : null}
  </View>
));
PlatePickerField.displayName = 'PlatePickerField';

/**
 * "Showing AP31TE6165 only · Show all lorries" — while the map shows one
 * lorry alone: the replay, a picked trip, a picked GPS unit.
 */
export const SoloChip: React.FC<{
  label: string;
  onShowAll: () => void;
  style?: StyleProp<ViewStyle>;
}> = memo(({ label, onShowAll, style }) => (
  <View style={[styles.soloRow, style]} pointerEvents="box-none">
    <View style={styles.solo} accessibilityRole="text" accessibilityLabel={`Showing ${label} only`}>
      <Icon name="eye" size={12} color={palette.gold} />
      <Text style={styles.soloText} numberOfLines={1}>
        {'Showing '}
        <Text style={styles.soloPlate}>{label}</Text>
        {' only'}
      </Text>
      <Pressable
        onPress={onShowAll}
        hitSlop={s(6)}
        accessibilityRole="button"
        accessibilityLabel="Show all lorries"
        style={({ pressed }) => [styles.showAll, pressed ? styles.pressed : null]}
      >
        <Text style={styles.showAllText}>Show all lorries</Text>
      </Pressable>
    </View>
  </View>
));
SoloChip.displayName = 'SoloChip';

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },

  pickerRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: s(12) },
  picker: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: s(34),
    paddingHorizontal: s(12),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    ...shadows.mapMarker,
  },
  pickerOn: { backgroundColor: palette.gold },
  placeholder: {
    ...font(10.5, '600', { color: palette.slate500 }),
    flex: 1,
    marginHorizontal: s(8),
  },
  plate: {
    ...font(11, '800', { color: palette.navy, letterSpacing: 0.5 }),
    flex: 1,
    marginHorizontal: s(8),
  },
  clear: {
    width: s(34),
    height: s(34),
    marginLeft: s(8),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapMarker,
  },

  soloRow: { alignItems: 'center', marginHorizontal: s(12) },
  solo: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    height: s(30),
    paddingLeft: s(11),
    paddingRight: s(4),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    ...shadows.mapMarker,
  },
  soloText: {
    ...font(9.5, '700', { color: palette.navy }),
    flexShrink: 1,
    marginLeft: s(6),
    marginRight: s(8),
  },
  soloPlate: font(9.5, '800', { color: palette.navy, letterSpacing: 0.4 }),
  showAll: {
    height: s(22),
    paddingHorizontal: s(10),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
    justifyContent: 'center',
  },
  showAllText: font(9, '800', { color: palette.white }),
});
