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

/**
 * `<input type="date">` from the mocks, as a native calendar.
 *
 * Renders like the other `.field-input` controls — same 1.5px border, 8px
 * radius and 9/11px type — but tapping opens the platform date picker instead
 * of a keyboard, so nobody has to hand-type `YYYY-MM-DD`.
 *
 * Value stays an ISO `YYYY-MM-DD` string so callers, validation counters and
 * the mock's quick-date chips keep working unchanged.
 */
export type DateFieldProps = {
  label?: string;
  required?: boolean;
  /** ISO `YYYY-MM-DD`, or empty for the placeholder. */
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  marginBottom?: number;
  minimumDate?: Date;
  maximumDate?: Date;
  style?: StyleProp<ViewStyle>;
  /** Why this field was rejected, shown beneath it in red. */
  error?: string;
};

/*
 * The calendar date the person picked, from the phone's own clock.
 *
 * This was `toISOString()`, which converts to UTC first: in India a date
 * picked between midnight and 05:30 — the picker hands back that local
 * midnight — came out as the day before, so a licence "issued today" saved as
 * yesterday.
 */
const toIso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;

/**
 * `2026-09-29` → that day at local midnight; anything else as the Date parser
 * reads it — and today when it cannot be read at all. The native picker is
 * handed this as its starting day, and an Invalid Date (a NaN timestamp) is
 * no day a native calendar can open on.
 */
const fromIso = (iso: string): Date => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const at = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(at.getTime()) ? new Date() : at;
};

const DateFieldComponent: React.FC<DateFieldProps> = ({
  label,
  required = false,
  value,
  onChange,
  placeholder = 'Select date',
  marginBottom = 0,
  minimumDate,
  maximumDate,
  style,
  error,
}) => {
  const [open, setOpen] = useState(false);

  const handleChange = useCallback(
    (event: { type: string }, selected?: Date) => {
      // Android's dialog is modal and reports dismissal; iOS's inline spinner
      // stays mounted until the field is tapped again.
      if (Platform.OS === 'android') {
        setOpen(false);
      }
      if (event.type === 'set' && selected) {
        onChange(toIso(selected));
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
        /*
         * A second tap folds iOS's wheel away again, as in `TimeField`. It
         * used to only ever open: the comment above says the spinner "stays
         * mounted until the field is tapped again", but tapping again set it
         * open once more, so on iOS a date wheel, once out, could not be put
         * away. Android's dialog closes itself.
         */
        onPress={() => setOpen(current => (Platform.OS === 'ios' ? !current : true))}
        accessibilityRole="button"
        accessibilityLabel={[
          value
            ? `${label ?? 'Date'} ${value}. Change`
            : `Choose ${label ?? 'date'}`,
          error,
        ]
          .filter(Boolean)
          .join(', ')}
        style={({ pressed }) => [
          styles.field,
          error && styles.fieldInvalid,
          pressed && styles.pressed,
        ]}
      >
        <Text style={value ? styles.value : styles.placeholder}>
          {value || placeholder}
        </Text>
        <Icon name="calendar-days" size={13} color={palette.slate400} />
      </Pressable>

      <FieldError>{error}</FieldError>

      {open ? (
        <DateTimePicker
          value={value ? fromIso(value) : new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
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
  fieldInvalid: {
    borderColor: palette.red,
  },
  pressed: { opacity: 0.8 },
  value: font(11, '700', { color: palette.navy }),
  placeholder: font(11, '600', { color: palette.slate400 }),
});

export const DateField = memo(DateFieldComponent);
DateField.displayName = 'DateField';
