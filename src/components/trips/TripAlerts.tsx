import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@components/buttons/Button';
import { BlinkDot } from '@components/common/Animations';
import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  REPLACEMENT_WORDS,
  replacementNeedOf,
  replacementReason,
  type TripEventLike,
} from '@utils/tripAlerts';

/**
 * The alarms at the head of Trip Details — what the web panel's trip screen
 * raises above everything else, and what this app did not show at all.
 *
 * Each is derived from the trip's own events (see `utils/tripAlerts`), so it
 * disappears the moment the office's answer lands on the timeline.
 */

const when = (iso: string | null | undefined): string => {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';
};

/**
 * The driver's emergency, while it is the last thing on the trip. The answer
 * is a reassignment (another driver, another lorry, or both), so that is the
 * button.
 */
export const EmergencyBanner: React.FC<{
  event: TripEventLike;
  onReassign?: () => void;
}> = memo(({ event, onReassign }) => (
  <View style={[styles.box, styles.sos]} accessibilityRole="alert">
    <View style={styles.head}>
      <BlinkDot color={palette.red} size={6} />
      <Text style={[styles.kicker, styles.sosKicker]}>EMERGENCY · DRIVER ALERT</Text>
    </View>
    <Text style={styles.title}>{event.label || 'Emergency raised'}</Text>
    {event.note ? <Text style={styles.body}>{event.note}</Text> : null}
    <Text style={styles.meta}>
      {[when(event.occurredAt), 'Ring the driver, or move the trip to another pair.']
        .filter(Boolean)
        .join(' · ')}
    </Text>
    {onReassign ? (
      <Button
        label="Reassign driver / vehicle"
        variant="red"
        icon="user-cog"
        iconSize={13}
        padding={9}
        fontSize={11}
        gap={6}
        onPress={onReassign}
        style={styles.action}
      />
    ) : null}
  </View>
));
EmergencyBanner.displayName = 'EmergencyBanner';

/**
 * The driver asking to be replaced — what they need (a lorry, a driver, or
 * both), why, and the swap that answers it.
 */
export const ReplacementBanner: React.FC<{
  event: TripEventLike;
  driverName: string;
  registration: string;
  onAnswer: () => void;
}> = memo(({ event, driverName, registration, onAnswer }) => {
  const need = replacementNeedOf(event.note);
  const words = REPLACEMENT_WORDS[need ?? 'unknown'];
  const reason = replacementReason(event.note);
  return (
    <View style={[styles.box, styles.ask]} accessibilityRole="alert">
      <View style={styles.head}>
        <Icon name="alert-triangle" size={13} color={palette.goldText} />
        <Text style={[styles.kicker, styles.askKicker]}>
          REPLACEMENT REQUESTED
        </Text>
        <View style={styles.chip}>
          <Text style={styles.chipText}>Needs: {words.needs}</Text>
        </View>
      </View>
      <Text style={styles.title}>{reason || 'No reason given.'}</Text>
      <Text style={styles.meta}>
        Asked {when(event.occurredAt) || 'recently'} · currently {driverName} on{' '}
        {registration}
      </Text>
      <Button
        label={words.action}
        variant="gold"
        icon="user-cog"
        iconSize={13}
        padding={9}
        fontSize={11}
        gap={6}
        onPress={onAnswer}
        style={styles.action}
      />
    </View>
  );
});
ReplacementBanner.displayName = 'ReplacementBanner';

/** Why a cancelled trip was called off — said on the trip, not only in its timeline. */
export const CancelledBanner: React.FC<{ reason: string }> = memo(({ reason }) => (
  <View style={[styles.box, styles.cancelled]}>
    <View style={styles.head}>
      <Icon name="x" size={13} color={palette.slate700} />
      <Text style={[styles.kicker, styles.cancelKicker]}>TRIP CANCELLED</Text>
    </View>
    <Text style={styles.title}>{reason}</Text>
  </View>
));
CancelledBanner.displayName = 'CancelledBanner';

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: s(12),
    marginBottom: s(10),
  },
  sos: { backgroundColor: palette.redTint, borderColor: palette.redSoft },
  ask: { backgroundColor: palette.goldTint, borderColor: palette.goldSoft },
  cancelled: { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  kicker: {
    ...font(8.5, '800', { letterSpacing: 0.9 }),
    marginLeft: s(6),
  },
  sosKicker: { color: palette.redDark },
  askKicker: { color: palette.goldText },
  cancelKicker: { color: palette.slate700 },
  chip: {
    marginLeft: 'auto',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
  },
  chipText: font(8.5, '800', { color: palette.goldText }),
  title: {
    ...font(11.5, '800', { color: palette.navy, lineHeight: 1.35 }),
    marginTop: s(6),
  },
  body: {
    ...font(10, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(3),
  },
  meta: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(4),
  },
  action: { marginTop: s(10) },
});
