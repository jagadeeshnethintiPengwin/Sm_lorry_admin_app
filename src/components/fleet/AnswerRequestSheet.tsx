import React, { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { FieldLabel, Input } from '@components/inputs/Input';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  NOTE_MAX,
  answerBody,
  answersFor,
  defaultAnswer,
  type RequestAnswer,
} from '@utils/vehicleRequests';

/**
 * Answer a customer's vehicle request — quote it, confirm a lorry, close it,
 * or cancel it — with the note the customer reads on their request.
 *
 * The web panel's "Answer this request" dialog. The answers are a list of
 * radio rows rather than a dropdown (a dropdown would open a second modal over
 * the sheet), and a request that has already become a booking is not offered
 * Cancel, which the server refuses for it.
 */
export type AnswerRequestSheetProps = {
  status: string;
  bookingId?: string | null;
  /** The note on file — prefilled, as the panel does, so a reply builds on it. */
  note?: string | null;
  subject: string;
  onClose: () => void;
  onSubmit: (body: { status: RequestAnswer; note?: string }) => Promise<void>;
};

const AnswerRequestSheetComponent: React.FC<AnswerRequestSheetProps> = ({
  status,
  bookingId,
  note: initialNote,
  subject,
  onClose,
  onSubmit,
}) => {
  const options = useMemo(() => answersFor(bookingId), [bookingId]);
  const [answer, setAnswer] = useState<RequestAnswer>(() => defaultAnswer(status));
  const [note, setNote] = useState(initialNote ?? '');
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const close = useCallback(() => {
    if (!saving) {
      onClose();
    }
  }, [onClose, saving]);

  const submit = useCallback(async () => {
    if (saving) {
      return;
    }
    const { body, error: problem } = answerBody(answer, note);
    setError(problem);
    setFailure(null);
    if (!body) {
      return;
    }
    setSaving(true);
    try {
      await onSubmit(body);
      onClose();
    } catch (caught) {
      setFailure(
        caught instanceof Error && caught.message
          ? caught.message
          : 'The answer could not be saved. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [answer, note, onClose, onSubmit, saving]);

  /*
   * `scrollable`: four answers, a hint and a three-line note make this one of
   * the taller sheets. Lifted whole above the keyboard, its head and the
   * answers ran off the top of a small phone with nothing to scroll them back
   * — the scrolling body shrinks above the keyboard instead, the note in view.
   */
  return (
    <BottomSheet
      visible
      onClose={close}
      dismissOnBackdropPress={!saving}
      paddingTop={12}
      paddingBottom={12}
      scrollable
    >
      <View style={styles.head}>
        <IconWell
          icon="send"
          size={36}
          iconSize={17}
          backgroundColor={palette.goldTint}
          color={palette.gold}
          borderRadius={radius.lg}
        />
        <View style={styles.headBody}>
          <Text style={styles.title}>Answer this request</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {subject} · the customer is notified
          </Text>
        </View>
      </View>

      <FieldLabel required>Answer</FieldLabel>
      <View style={styles.options}>
        {options.map((option, index) => {
          const on = option.value === answer;
          return (
            <Pressable
              key={option.value}
              onPress={() => setAnswer(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.option, index > 0 && styles.optionDivider]}
            >
              <View style={[styles.radio, on && styles.radioOn]}>
                {on ? <View style={styles.radioDot} /> : null}
              </View>
              <Text style={on ? styles.optionTextOn : styles.optionText}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Cancelling is the one choice that is not an answer, so it says what
          it does rather than leaving the office to infer it from the word. */}
      {answer === 'CANCELLED' ? (
        <Text style={styles.hint}>
          Takes the request off the books as though it had not been asked. Use
          Closed instead if you are turning it down.
        </Text>
      ) : answer === 'CONFIRMED' && !bookingId ? (
        <Text style={styles.hint}>
          Confirming turns the request into a booking the office can dispatch.
        </Text>
      ) : null}

      <Input
        label="Note to the customer"
        labelNote="(optional)"
        value={note}
        onChangeText={value => {
          setNote(value);
          setError(undefined);
        }}
        placeholder="e.g. 32 ft trailer available Thursday, ₹48,000"
        multiline
        numberOfLines={3}
        minHeight={60}
        maxLength={NOTE_MAX}
        marginBottom={0}
        containerStyle={styles.noteField}
        error={error}
      />

      {failure ? (
        <View style={styles.failure} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={12} color={palette.red} />
          <Text style={styles.failureText}>{failure}</Text>
        </View>
      ) : null}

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
          style={styles.cancel}
        />
        <Button
          label={saving ? 'Sending…' : 'Send answer'}
          variant="gold"
          icon="send"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={saving}
          disabled={saving}
          onPress={submit}
        />
      </View>
    </BottomSheet>
  );
};

export const AnswerRequestSheet = memo(AnswerRequestSheetComponent);
AnswerRequestSheet.displayName = 'AnswerRequestSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(12) },
  headBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  options: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    backgroundColor: palette.white,
  },
  optionDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  radio: {
    width: s(14),
    height: s(14),
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: palette.slate300,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(8),
  },
  radioOn: { borderColor: palette.navy },
  radioDot: {
    width: s(7),
    height: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
  },
  optionText: { flex: 1, ...font(10.5, '600', { color: palette.slate700 }) },
  optionTextOn: { flex: 1, ...font(10.5, '800', { color: palette.navy }) },
  hint: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  noteField: { marginTop: s(10) },
  failure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.redTint,
    borderRadius: radius.md,
  },
  failureText: {
    ...font(9, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  cancel: { marginRight: s(8) },
});
