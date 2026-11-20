import React, { memo, useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { Input } from '@components/inputs/Input';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  REVIEW_NOTE_MAX,
  REVOKE_NOTE,
  rejectNoteRequired,
  suggestedRejectNote,
  validateRejectNote,
} from '@utils/docReview';

/**
 * Reject a paper, with the reason the owner will read.
 *
 * The tick-and-cross on a paper used to reject on the spot with no reason, so
 * a driver learned only that their licence was "rejected". The web panel asks
 * why, and insists when the paper has expired (there is exactly one fix, a
 * renewal, and the owner has to be told which). This is that step on the
 * phone; the reason travels with the verdict as `note`.
 */
export type RejectReasonSheetProps = {
  /** `Insurance` — the paper being rejected. */
  paperName: string;
  /** The server's reason it cannot be approved (it has expired), or null. */
  blocker: string | null;
  /**
   * The paper is approved already, and this overturns it — the web viewer's
   * "Reject instead". The sheet says what that does (the paper goes back to
   * the owner, and the lorry or driver stops being assignable until a new one
   * is approved) and the button says "Reject instead", so a mistaken approval
   * is pulled back knowingly rather than by a cross that looks like any other.
   */
  revoking?: boolean;
  onClose: () => void;
  /** Sends the rejection; throws on refusal. */
  onReject: (note: string | undefined) => Promise<void>;
};

const RejectReasonSheetComponent: React.FC<RejectReasonSheetProps> = ({
  paperName,
  blocker,
  revoking = false,
  onClose,
  onReject,
}) => {
  const required = rejectNoteRequired(blocker);
  const [note, setNote] = useState(() => suggestedRejectNote(paperName, blocker));
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const close = useCallback(() => {
    if (!saving) {
      onClose();
    }
  }, [onClose, saving]);

  const reject = useCallback(async () => {
    if (saving) {
      return;
    }
    const found = validateRejectNote(note, required);
    setError(found);
    setFailure(null);
    if (found) {
      return;
    }
    setSaving(true);
    try {
      await onReject(note.trim() || undefined);
      onClose();
    } catch (caught) {
      setFailure(
        caught instanceof Error && caught.message
          ? caught.message
          : 'The rejection could not be saved. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [note, onClose, onReject, required, saving]);

  /*
   * `scrollable`, as the other sheets with a form are: with the expiry notice
   * above it and a reason that grows as it is typed, the sheet can outgrow the
   * space above the keyboard — the body scrolls rather than the top being cut
   * off.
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
          icon="shield-alert"
          size={36}
          iconSize={17}
          backgroundColor={palette.redTint}
          color={palette.red}
          borderRadius={radius.lg}
        />
        <View style={styles.headBody}>
          <Text style={styles.title} numberOfLines={1}>
            {revoking ? `Reject ${paperName} instead` : `Reject ${paperName}`}
          </Text>
          <Text style={styles.sub}>
            The owner sees this reason and what to send instead.
          </Text>
        </View>
      </View>

      {revoking ? (
        <View style={styles.notice}>
          <Icon name="alert-triangle" size={12} color={palette.goldText} />
          <Text style={styles.noticeText}>{REVOKE_NOTE}</Text>
        </View>
      ) : null}

      {blocker ? (
        <View style={styles.notice}>
          <Icon name="alert-triangle" size={12} color={palette.goldText} />
          <Text style={styles.noticeText}>{blocker}</Text>
        </View>
      ) : null}

      <Input
        label="Reason"
        required={required}
        labelNote={required ? undefined : '(recommended)'}
        value={note}
        onChangeText={value => {
          setNote(value);
          setError(undefined);
        }}
        placeholder="e.g. Scan is blurred — re-upload a clear copy."
        multiline
        numberOfLines={3}
        minHeight={64}
        maxLength={REVIEW_NOTE_MAX}
        marginBottom={0}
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
          label={saving ? 'Rejecting…' : revoking ? 'Reject instead' : 'Reject'}
          variant="red"
          icon="x"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={saving}
          disabled={saving}
          onPress={reject}
        />
      </View>
    </BottomSheet>
  );
};

export const RejectReasonSheet = memo(RejectReasonSheetComponent);
RejectReasonSheet.displayName = 'RejectReasonSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(12) },
  headBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.goldTint,
    borderRadius: radius.md,
  },
  noticeText: {
    ...font(9, '700', { color: palette.goldText, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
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
