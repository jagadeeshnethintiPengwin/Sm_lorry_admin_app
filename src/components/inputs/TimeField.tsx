import React, { memo, useCallback, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { Icon } from '@components/common/Icon';
import { FieldError } from './Input';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { timeLabel } from '@utils/bookingEdit';

/**
 * `DateField`'s twin for a time of day — the same box, the platform's clock
 * picker behind it (Android's dialog, iOS's wheel under the field).
 *
 * The value is a 24-hour `HH:mm` string, shown as `2:30 pm`. It is built and
 * read back on the phone's own clock, so the hour picked is the hour stored
 * whatever zone the handset is in; the caller decides which zone it means
 * (Edit Booking: India time).
 */
export type TimeFieldProps = {
  label?: string;
  required?: boolean;
  /** `HH:mm`, or empty for the placeholder. */
  value: string;
  onChange: (time: string) => void;
  placeholder?: string;
  marginBottom?: number;
  style?: StyleProp<ViewStyle>;
  error?: string;
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** `14:30` → today at 2:30 pm on the phone's clock; empty → now. */
const toDate = (time: string): Date => {
  const at = new Date();
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (m) {
    at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  }
  return at;
};

const TimeFieldComponent: React.FC<TimeFieldProps> = ({
  label,
  required = false,
  value,
  onChange,
  placeholder = 'Select time',
  marginBottom = 0,
  style,
  error,
}) => {
  const [open, setOpen] = useState(false);

  const handleChange = useCallback(
    (event: { type: string }, selected?: Date) => {
      // Android's dialog is modal and reports dismissal; iOS's wheel stays
      // mounted until the field is tapped again — as in `DateField`.
      if (Platform.OS === 'android') {
        setOpen(false);
      }
      if (event.type === 'set' && selected) {
        onChange(`${pad(selected.getHours())}:${pad(selected.getMinutes())}`);
      }
    },
    [onChange],
  );

  return (
    <View style={[{ marginBottom: s(marginBottom) }, style]}>
      {label ? (
        <Text style={styles.label}>
          {label}
          {required ? <Text style={styles.required}> *</Text> : null}
        </Text>
      ) : null}

      <Pressable
        onPress={() => setOpen(current => (Platform.OS === 'ios' ? !current : true))}
        accessibilityRole="button"
        accessibilityLabel={[
          value ? `${label ?? 'Time'} ${timeLabel(value)}. Change` : `Choose ${label ?? 'time'}`,
          error,
        ]
          .filter(Boolean)
          .join(', ')}
        style={({ pressed }) => [
          styles.field,
          error ? styles.fieldInvalid : null,
          pressed && styles.pressed,
        ]}
      >
        <Text style={value ? styles.value : styles.placeholder}>
          {value ? timeLabel(value) : placeholder}
        </Text>
        <Icon name="clock" size={13} color={palette.slate400} />
      </Pressable>

      <FieldError>{error}</FieldError>

      {open ? (
        <DateTimePicker
          value={toDate(value)}
          mode="time"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleChange}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  label: {
    ...font(9, '800', { color: palette.slate500 }),
    textTransform: 'uppercase',
    marginBottom: s(4),
  },
  required: { color: palette.red },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
  },
  fieldInvalid: { borderColor: palette.red },
  pressed: { opacity: 0.8 },
  value: font(11, '700', { color: palette.navy }),
  placeholder: font(11, '600', { color: palette.slate400 }),
});

export const TimeField = memo(TimeFieldComponent);
TimeField.displayName = 'TimeField';
