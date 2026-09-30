import React, { memo, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Input } from '@components/inputs/Input';
import { bookingsOpsService } from '@services/bookings.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  REJECT_REASON_MAX,
  rejectReasonError,
} from '@utils/officeForms';

/**
 * Turning a booking down — asked, with the reason the customer will be sent.
 *
 * The list's Reject used to fire on one tap with "Rejected from the panel",
 * and Review Booking's with "Rejected by the office": a customer whose load
 * was declined was never told why, the office kept no record of it, and a
 * thumb brushing the card declined a job for good. Both now open this sheet,
 * which asks for the reason (3–300 characters, as the API requires), says
 * the step cannot be undone, and only then sends it. A refusal from the
 * server — the booking was approved meanwhile — is shown here, in its words.
 */
export type RejectBookingSheetProps = {
  visible: boolean;
  bookingId: string | null;
  /** `#SMB214` — names the booking in the title. */
  reference?: string;
  customerName?: string;
  onClose: () => void;
  /** Sent and accepted; the screen closes the sheet and re-reads. */
  onRejected: (reason: string) => void;
};

const QUICK_REASONS = [
  'No vehicle of that type free',
  'Pickup date not possible',
  'Route not served',
];

const RejectBookingSheetComponent: React.FC<RejectBookingSheetProps> = ({
  visible,
  bookingId,
  reference,
  customerName,
  onClose,
  onRejected,
}) => {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  // Every opening starts clean — no reason typed for another booking.
  useEffect(() => {
    if (visible) {
      setReason('');
      setTouched(false);
      setFailure('');
    }
  }, [visible, bookingId]);

  const problem = rejectReasonError(reason);

  const close = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  const send = useCallback(async () => {
    setTouched(true);
    if (!bookingId || rejectReasonError(reason)) {
      return;
    }
    setBusy(true);
    setFailure('');
    try {
      await bookingsOpsService.reject(bookingId, reason);
      onRejected(reason.trim());
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : 'The booking was not rejected. Check your signal and try again.',
      );
    } finally {
      setBusy(false);
    }
  }, [bookingId, reason, onRejected]);

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      dismissOnBackdropPress={!busy}
      scrollable
    >
      <Text style={styles.title}>
        Reject {reference ? reference : 'this booking'}?
      </Text>
      <Text style={styles.sub}>
        {customerName ? `${customerName} is` : 'The customer is'} told it was
        declined, with the reason below. This cannot be undone.
      </Text>

      {/* The common answers, one tap each — the field stays editable. */}
      <View style={styles.quick}>
        {QUICK_REASONS.map(quick => (
          <Pressable
            key={quick}
            disabled={busy}
            onPress={() => {
              setReason(quick);
              setTouched(true);
              setFailure('');
            }}
            accessibilityRole="button"
            accessibilityLabel={`Reason: ${quick}`}
            style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
          >
            <Text style={styles.chipText}>{quick}</Text>
          </Pressable>
        ))}
      </View>

      <Input
        label="Reason"
        required
        labelNote={`${reason.trim().length}/${REJECT_REASON_MAX}`}
        labelNoteColor={palette.slate400}
        value={reason}
        onChangeText={text => {
          setReason(text);
          setFailure('');
        }}
        onBlur={() => setTouched(true)}
        placeholder="e.g. No 17 Ft truck available for that slot"
        maxLength={REJECT_REASON_MAX}
        multiline
        minHeight={70}
        editable={!busy}
        error={touched && problem ? problem : undefined}
        accessibilityLabel="Reason for rejecting the booking"
      />

      {failure ? <Text style={styles.error}>{failure}</Text> : null}

      <View style={styles.actions}>
        <Button
          label="Keep it"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={close}
          style={styles.btnGap}
        />
        <Button
          label={busy ? 'Rejecting…' : 'Reject booking'}
          variant="red"
          icon="x"
          iconSize={13}
          flex={1.4}
          padding={10}
          fontSize={12}
          gap={5}
          loading={busy}
          disabled={busy || Boolean(problem)}
          onPress={send}
        />
      </View>
    </BottomSheet>
  );
};

export const RejectBookingSheet = memo(RejectBookingSheetComponent);
RejectBookingSheet.displayName = 'RejectBookingSheet';

const styles = StyleSheet.create({
  title: font(15, '800', { color: palette.navy }),
  sub: {
    ...font(10, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(3),
    marginBottom: s(12),
  },
  quick: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: s(6) },
  chip: {
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    marginRight: s(6),
    marginBottom: s(6),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.screenBg,
  },
  chipText: font(10, '700', { color: palette.navy }),
  pressed: { opacity: 0.7 },
  error: {
    ...font(10, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  btnGap: { marginRight: s(8) },
});
