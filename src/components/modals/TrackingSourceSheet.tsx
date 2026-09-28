import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';

import { BottomSheet } from './BottomSheet';
import { Button } from '@components/buttons/Button';
import { Callout } from '@components/common/Callout';
import { Icon } from '@components/common/Icon';
import {
  TRACKING_LABEL,
  TrackingSourcePicker,
} from '@components/inputs/TrackingSourcePicker';
import {
  tripService,
  type AdminTrip,
  type TrackingSource,
} from '@services/fleet.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Whether the office may still switch how a trip is tracked — the server's own
 * rule: only while it is on the road (scheduled or in transit) and not yet
 * handed over. A delivered or cancelled trip has nothing left to follow.
 */
export const canChangeTracking = (
  trip: { status?: unknown; deliveredAt?: unknown } | null | undefined,
): boolean =>
  (trip?.status === 'SCHEDULED' || trip?.status === 'IN_TRANSIT') &&
  !trip?.deliveredAt;

/**
 * The "Edit" beside a trip's live-tracking row.
 *
 * A content-sized pill rather than the shared `Button`, which is full width by
 * design and would push the row's text off the card.
 */
const TrackingEditChipComponent: React.FC<{
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}> = ({ onPress, style }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel="Edit how this trip is tracked"
    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    style={({ pressed }) => [
      styles.editChip,
      pressed && styles.pressed,
      style,
    ]}
  >
    <Icon name="edit-3" size={12} color={palette.navy} />
    <Text style={styles.editChipText}>Edit</Text>
  </Pressable>
);

export const TrackingEditChip = memo(TrackingEditChipComponent);
TrackingEditChip.displayName = 'TrackingEditChip';

export type TrackingSourceSheetProps = {
  visible: boolean;
  tripId: string;
  /** How the trip is tracked now — preselected, and what Save compares with. */
  current: TrackingSource;
  onClose: () => void;
  /**
   * The server took the change. The sheet does not close itself: the screen
   * closes it, re-reads the trip and says so.
   */
  onSaved: (source: TrackingSource, trip: AdminTrip) => void;
};

/**
 * "Change tracking" — switching a live trip between the driver's phone, the
 * lorry's GPS box and both, after it was approved.
 *
 * Shared by Trip Details and an approved booking's review, so the choice reads
 * and saves the same wherever the office finds it. It saves on its own and
 * shows the server's refusal where the choice is made — a lorry with no box
 * reporting, or a trip that left the road while the sheet was open — in the
 * server's words, which already say what to pick instead.
 */
const TrackingSourceSheetComponent: React.FC<TrackingSourceSheetProps> = ({
  visible,
  tripId,
  current,
  onClose,
  onSaved,
}) => {
  const [choice, setChoice] = useState<TrackingSource>(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Every opening starts from what the trip is tracked by now, with no
  // leftover refusal from the last attempt.
  useEffect(() => {
    if (visible) {
      setChoice(current);
      setError('');
    }
  }, [visible, current]);

  const pick = useCallback((next: TrackingSource) => {
    setChoice(next);
    setError('');
  }, []);

  // Not while the request is out — its answer would land on a closed sheet.
  const close = useCallback(() => {
    if (!saving) {
      onClose();
    }
  }, [saving, onClose]);

  const save = useCallback(async () => {
    setSaving(true);
    setError('');
    try {
      const trip = await tripService.updateTrackingSource(tripId, choice);
      onSaved(choice, trip);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'The change did not go through. Check your signal and try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [tripId, choice, onSaved]);

  const unchanged = choice === current;

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      dismissOnBackdropPress={!saving}
    >
      <View style={styles.head}>
        <Text style={styles.title}>Change tracking</Text>
        <Text style={styles.sub}>Now tracked via {TRACKING_LABEL[current]}</Text>
      </View>

      <TrackingSourcePicker value={choice} onChange={pick} disabled={saving} />

      {/* The GPS poller reads the setting afresh every minute. */}
      <Callout
        icon="clock"
        iconSize={14}
        text="The change applies within a minute — the live map picks up the new feed on its next update."
        style={styles.note}
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        <Button
          label="Cancel"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={saving}
          onPress={close}
          style={styles.btnGap}
        />
        <Button
          label={saving ? 'Saving…' : 'Save'}
          variant="gold"
          icon="check"
          iconSize={14}
          flex={1.4}
          padding={10}
          fontSize={12}
          gap={6}
          loading={saving}
          // Nothing to send until the choice differs from what is on the trip.
          disabled={saving || unchanged}
          onPress={save}
        />
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  head: { marginBottom: s(12) },
  title: font(15, '800', { color: palette.navy }),
  sub: { ...font(10, '600', { color: palette.slate500 }), marginTop: s(2) },
  note: { marginTop: s(12) },
  error: {
    ...font(10, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(10),
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  /** The row gap on the first of the two side-by-side buttons. */
  btnGap: { marginRight: s(8) },

  editChip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.navy,
    backgroundColor: palette.white,
  },
  // The Icon takes no style, so the icon-to-label spacing sits on the label.
  editChipText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(4) },
  pressed: { opacity: 0.7 },
});

export const TrackingSourceSheet = memo(TrackingSourceSheetComponent);
TrackingSourceSheet.displayName = 'TrackingSourceSheet';
