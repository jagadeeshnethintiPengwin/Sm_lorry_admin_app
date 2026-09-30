import React, { memo } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  deviationState,
  haltStatus,
  type TripDeviation,
} from '@utils/tripAlerts';

/**
 * What the office is watching on a running trip, each with its switch — the
 * web panel's "Idle-halt alerts" and route-deviation rows.
 *
 * Neither existed in the app: an off-route alert arrived on the phone with
 * nothing to do about it, and a trip whose halt alerts had been switched off
 * looked exactly like one that simply had not stopped.
 */

const formatTime = (iso: string | null): string => {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : '';
};

const ROUTE_LOOK: Record<
  ReturnType<typeof deviationState>,
  { icon: IconName; title: string; bg: string; border: string; tint: string }
> = {
  allowed: {
    icon: 'route',
    title: 'Detour allowed',
    bg: palette.navyTint,
    border: '#c7d5e6',
    tint: palette.navy,
  },
  off: {
    icon: 'alert-triangle',
    title: 'Off the planned route',
    bg: palette.redTint,
    border: palette.redSoft,
    tint: palette.redDark,
  },
  on: {
    icon: 'route',
    title: 'On the planned route',
    bg: '#f7f9fc',
    border: '#eef2f7',
    tint: palette.navy,
  },
};

/**
 * The route watch: whether the lorry is on the road it was quoted, and the
 * switch that lets this driver leave it. Allowing stops the off-route alarms
 * for this trip only; the deviation is still logged.
 */
export const RouteWatchCard: React.FC<{
  deviation: TripDeviation;
  /** Only while the trip is on the road; otherwise it reads, and says so. */
  editable: boolean;
  busy?: boolean;
  onChange: (allowed: boolean) => void;
}> = memo(({ deviation, editable, busy, onChange }) => {
  const state = deviationState(deviation);
  const look = ROUTE_LOOK[state];
  const help =
    state === 'allowed'
      ? 'This driver may leave the route — no off-route alerts for this trip.'
      : state === 'off'
        ? `Left the route${
            deviation.since ? ` at ${formatTime(deviation.since)}` : ''
          }. Ring the driver, or allow the detour.`
        : `Alerts if the lorry goes more than ${deviation.limitMeters} m off route.`;
  return (
    <View
      style={[styles.row, { backgroundColor: look.bg, borderColor: look.border }]}
      accessibilityRole={state === 'off' ? 'alert' : undefined}
    >
      <Icon name={look.icon} size={16} color={look.tint} />
      <View style={styles.body}>
        <Text style={[styles.title, { color: look.tint }]}>{look.title}</Text>
        <Text style={styles.help}>{help}</Text>
      </View>
      {editable ? (
        <Switch
          value={deviation.allowed}
          onValueChange={onChange}
          disabled={busy}
          trackColor={{ false: palette.slate300, true: palette.navy }}
          thumbColor={deviation.allowed ? palette.gold : palette.white}
          accessibilityLabel="Allow this driver to leave the route"
        />
      ) : null}
    </View>
  );
});
RouteWatchCard.displayName = 'RouteWatchCard';

/**
 * Idle-halt alerts, read at a glance — and unmistakable when they are off,
 * which is the case that matters: a lorry standing for three hours raises
 * nothing on a trip where they were switched off. "Change" opens the status
 * screen, where they are switched and their threshold set.
 */
export const HaltWatchRow: React.FC<{
  trip: { haltEnabled?: unknown; haltMinutes?: unknown } | null;
  fleetMinutes: number;
  onChange?: () => void;
}> = memo(({ trip, fleetMinutes, onChange }) => {
  const halt = haltStatus(trip, fleetMinutes);
  return (
    <View
      style={[styles.row, halt.on ? styles.haltOn : styles.haltOff]}
      accessibilityLabel={`Idle-halt alerts ${halt.on ? 'on' : 'off'}. ${halt.line}`}
    >
      <Icon
        name={halt.on ? 'bell-ring' : 'bell'}
        size={16}
        color={halt.on ? palette.navy : palette.red}
      />
      <View style={styles.body}>
        <Text style={[styles.title, halt.on ? null : styles.offTitle]}>
          Idle-halt alerts · {halt.on ? 'On' : 'OFF'}
        </Text>
        <Text style={halt.on ? styles.help : styles.offHelp}>{halt.line}</Text>
      </View>
      {onChange ? (
        <Pressable
          onPress={onChange}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Change idle-halt alerts"
          style={({ pressed }) => [styles.change, pressed && styles.pressed]}
        >
          <Text style={styles.changeText}>Change</Text>
        </Pressable>
      ) : null}
    </View>
  );
});
HaltWatchRow.displayName = 'HaltWatchRow';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: s(10),
    paddingHorizontal: s(11),
    marginTop: s(8),
  },
  body: { flex: 1, minWidth: 0, marginLeft: s(10), marginRight: s(8) },
  title: font(11, '800', { color: palette.navy }),
  help: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  haltOn: { backgroundColor: palette.navyTint, borderColor: '#c7d5e6' },
  haltOff: { backgroundColor: palette.redTint, borderColor: palette.redSoft },
  offTitle: { color: palette.redDark },
  offHelp: {
    ...font(9, '700', { color: palette.redDark, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  change: {
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  changeText: font(9.5, '800', { color: palette.navy }),
  pressed: { opacity: 0.7 },
});
