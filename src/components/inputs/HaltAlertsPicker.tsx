import React, { memo, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Icon } from '@components/common/Icon';
import { apiClient } from '@services/api.client';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Idle-halt alerts for a trip, chosen as it is approved — the web panel's
 * HALT ALERTS card.
 *
 * Whether the office, the driver and the customer are warned when the lorry
 * stands too long on this run, and after how many minutes. The minutes are
 * asked the moment the alerts are on and hidden when they are off, where the
 * number means nothing. Fives on the steppers — the office thinks in
 * quarter-hours — and the field stays typeable for an exact figure, bounded
 * 5–240 as the API is.
 */

export type HaltChoice = { enabled: boolean; minutes: string };

export const HALT_MIN = 5;
export const HALT_MAX = 240;

/** The approval body's halt fields — minutes only when the alerts are on. */
export function haltBody(choice: HaltChoice, fleetMinutes: number) {
  if (!choice.enabled) {
    return { haltEnabled: false };
  }
  const typed = Number(choice.minutes);
  const minutes = Number.isFinite(typed) && typed > 0 ? typed : fleetMinutes;
  return {
    haltEnabled: true,
    haltMinutes: Math.min(HALT_MAX, Math.max(HALT_MIN, Math.round(minutes))),
  };
}

/**
 * The fleet-wide halt threshold from Settings, so the stepper starts where
 * the office has set it. An unreachable Settings leaves 30 — the same figure
 * the server falls back to.
 */
export function useFleetHaltMinutes(): number {
  const [minutes, setMinutes] = useState(30);
  useEffect(() => {
    let alive = true;
    apiClient
      .get<{ operations?: { haltMinutes?: string | number } }>('/settings')
      .then(({ data }) => {
        const raw = Number(data?.operations?.haltMinutes);
        if (alive && Number.isFinite(raw) && raw > 0) {
          setMinutes(raw);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return minutes;
}

type Props = {
  value: HaltChoice;
  onChange: (next: HaltChoice) => void;
  /** The fleet default, for the "affects this trip only" line. */
  fleetMinutes: number;
  disabled?: boolean;
};

const HaltAlertsPickerComponent: React.FC<Props> = ({
  value,
  onChange,
  fleetMinutes,
  disabled,
}) => {
  const step = (by: number) => {
    const current = Number(value.minutes) || fleetMinutes;
    const next = Math.min(HALT_MAX, Math.max(HALT_MIN, current + by));
    onChange({ ...value, minutes: String(next) });
  };
  const typed = Number(value.minutes);
  const outOfRange =
    value.minutes !== '' && (typed < HALT_MIN || typed > HALT_MAX);

  return (
    <View>
      <View style={[styles.row, value.enabled ? styles.rowOn : styles.rowOff]}>
        <View style={styles.body}>
          <Text style={styles.title}>
            Idle-halt alerts · {value.enabled ? 'On' : 'Off'}
          </Text>
          <Text style={styles.help}>
            {value.enabled
              ? 'The office, driver and customer are warned when the lorry stops too long.'
              : 'No stop alerts on this trip, and the driver app hides its halt controls.'}
          </Text>
        </View>
        <Switch
          value={value.enabled}
          onValueChange={enabled => onChange({ ...value, enabled })}
          disabled={disabled}
          trackColor={{ false: palette.slate300, true: palette.navy }}
          thumbColor={value.enabled ? palette.gold : palette.white}
          accessibilityLabel="Idle-halt alerts"
        />
      </View>

      {value.enabled ? (
        <View style={styles.minutesRow}>
          <View style={styles.body}>
            <Text style={styles.minutesTitle}>Flag a stop after</Text>
            <Text style={outOfRange ? styles.helpWarn : styles.help}>
              {outOfRange
                ? `Between ${HALT_MIN} and ${HALT_MAX} minutes.`
                : typed === fleetMinutes || value.minutes === ''
                  ? 'The fleet default. Changing it here affects this trip only.'
                  : `The fleet default is ${fleetMinutes} min; this trip will use ${value.minutes}.`}
            </Text>
          </View>
          <View style={styles.stepper}>
            <Pressable
              onPress={() => step(-5)}
              disabled={disabled}
              style={styles.stepBtn}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Five minutes less"
            >
              <Icon name="minus" size={14} color={palette.navy} />
            </Pressable>
            <TextInput
              value={value.minutes}
              onChangeText={text =>
                onChange({ ...value, minutes: text.replace(/[^0-9]/g, '') })
              }
              keyboardType="number-pad"
              maxLength={3}
              editable={!disabled}
              style={styles.input}
              accessibilityLabel="Halt time in minutes"
            />
            <Text style={styles.unit}>min</Text>
            <Pressable
              onPress={() => step(5)}
              disabled={disabled}
              style={styles.stepBtn}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Five minutes more"
            >
              <Icon name="plus" size={14} color={palette.navy} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
};

export const HaltAlertsPicker = memo(HaltAlertsPickerComponent);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: s(10),
    paddingHorizontal: s(11),
  },
  rowOn: { backgroundColor: palette.navyTint, borderColor: '#c7d5e6' },
  rowOff: { backgroundColor: '#f7f9fc', borderColor: '#eef2f7' },
  body: { flex: 1, minWidth: 0, marginRight: s(10) },
  title: font(11, '800', { color: palette.navy }),
  help: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  helpWarn: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  minutesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(8),
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    paddingVertical: s(10),
    paddingHorizontal: s(11),
  },
  minutesTitle: font(10, '800', { color: palette.navy }),
  stepper: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.white,
  },
  input: {
    ...font(13, '800', { color: palette.navy }),
    width: s(44),
    height: s(32),
    marginLeft: s(6),
    paddingVertical: 0,
    textAlign: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.border,
  },
  unit: {
    ...font(9, '700', { color: palette.slate500 }),
    marginLeft: s(4),
    marginRight: s(6),
  },
});
