import React, { memo } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';

import { IconWell } from '@components/common/IconWell';
import type { IconName } from '@components/common/Icon';
import { FieldLabel } from './Input';
import type { TrackingSource } from '@services/fleet.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The three ways a trip can be followed, in the web panel's order: the driver's
 * phone first (every driver has the app), then vehicle GPS, then SIM.
 */
export const TRACKING_SOURCES: ReadonlyArray<{
  value: TrackingSource;
  label: string;
  icon: IconName;
}> = [
  { value: 'DRIVER', label: 'Driver mobile', icon: 'smartphone' },
  { value: 'VEHICLE', label: 'Vehicle GPS', icon: 'truck' },
  { value: 'SIM', label: 'SIM tracking', icon: 'signal' },
];

/** One line on what each choice means for the live map — the web panel's words. */
export const TRACKING_HELP: Record<TrackingSource, string> = {
  DRIVER: 'The driver’s app drives the live map; the lorry’s box fills in only when the phone goes quiet.',
  VEHICLE: 'The lorry’s GPS box drives the live map — works even if the driver never opens the app.',
  SIM: 'The driver’s SIM is tracked by the carrier (Freight Tiger) — keeps reporting with the app closed or no data, once the driver allows it (a Yes in their app, then a missed call / reply Y).',
  BOTH: 'The driver’s app and the lorry’s GPS box both report — the map shows whichever is newest, so tracking carries on if either goes quiet.',
};

/** How the choice reads once the trip exists, e.g. on an approved booking. */
export const TRACKING_LABEL: Record<TrackingSource, string> = {
  DRIVER: 'Driver mobile',
  VEHICLE: 'Vehicle GPS',
  SIM: 'SIM tracking',
  BOTH: 'Driver mobile + vehicle GPS',
};

/** A value off the wire, narrowed; anything unrecognised reads as the default. */
export const asTrackingSource = (value: unknown): TrackingSource =>
  value === 'DRIVER' || value === 'VEHICLE' || value === 'SIM' || value === 'BOTH'
    ? value
    : 'DRIVER';

export type TrackingSourcePickerProps = {
  value: TrackingSource;
  onChange: (value: TrackingSource) => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * "Track this trip via" — where the live position of the trip being approved
 * comes from.
 *
 * The web panel asks this as a select; here all three sit on screen as radio
 * rows, because there are only three and the office should see the choice it
 * is making rather than open a sheet to find it. The line beneath explains the
 * one that is selected.
 */
const TrackingSourcePickerComponent: React.FC<TrackingSourcePickerProps> = ({
  value,
  onChange,
  disabled = false,
  style,
}) => (
  <View style={style}>
    <FieldLabel marginBottom={6}>Track this trip via</FieldLabel>
    <View accessibilityRole="radiogroup">
      {TRACKING_SOURCES.map((option, index) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: on, disabled }}
            style={({ pressed }) => [
              styles.option,
              on ? styles.optionOn : styles.optionOff,
              index > 0 ? styles.optionGap : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <IconWell
              icon={option.icon}
              size={26}
              iconSize={14}
              backgroundColor={on ? palette.white : palette.navyTint}
              color={on ? palette.gold : palette.navy}
              borderRadius={8}
              style={styles.optionIcon}
            />
            <Text style={[styles.optionLabel, on && styles.optionLabelOn]}>
              {option.label}
            </Text>
            <View style={[styles.radio, on && styles.radioOn]}>
              {on ? <View style={styles.radioDot} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
    <Text style={styles.help}>{TRACKING_HELP[value]}</Text>
  </View>
);

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    borderWidth: s(1.5),
  },
  optionOn: { backgroundColor: palette.navyTint, borderColor: palette.navy },
  optionOff: { backgroundColor: palette.white, borderColor: palette.gray200 },
  optionGap: { marginTop: s(6) },
  optionIcon: { marginRight: s(9) },
  optionLabel: {
    ...font(11, '700', { color: palette.slate700 }),
    flex: 1,
    minWidth: 0,
    marginRight: s(9),
  },
  optionLabelOn: font(11, '800', { color: palette.navy }),
  radio: {
    width: s(16),
    height: s(16),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.slate300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: palette.navy },
  radioDot: {
    width: s(8),
    height: s(8),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
  },
  help: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(8),
  },
  pressed: { opacity: 0.8 },
});

export const TrackingSourcePicker = memo(TrackingSourcePickerComponent);
TrackingSourcePicker.displayName = 'TrackingSourcePicker';
