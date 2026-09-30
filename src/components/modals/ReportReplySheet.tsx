import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';

import { Button } from '../buttons/Button';
import { Checkbox } from '../common/Checkbox';
import { Icon } from '../common/Icon';
import { IconWell } from '../common/IconWell';
import { Input } from '../inputs/Input';
import { UploadSheetFrame } from './DocumentUploadSheet';
import {
  MAX_REPLY_CHARS,
  applyQuickReply,
  counterOf,
  draftProblem,
  quickRepliesFor,
  type ReplyTone,
} from '@utils/reportReplies';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The office's reply to a customer's delivery report.
 *
 * A sheet rather than a box at the foot of the trip screen: the keyboard
 * would cover a field that far down a long page, and the sheet keeps the
 * message, the quick replies and Send together above it.
 *
 * The draft lives with the caller, so dismissing the sheet by accident does
 * not throw away what was written. Sending is the caller's `onSend`; this
 * sheet checks the message first, shows the server's refusal if there is one,
 * and stays open until the reply is in.
 */
export type ReportReplySheetProps = {
  visible: boolean;
  /** Whose report — `Reply to Sri Sai Traders`. */
  customerName?: string | null;
  /** The customer reported a problem: the resolve box and the problem chips. */
  problem: boolean;
  /** The problem is already resolved — no box to tick. */
  resolved: boolean;
  draft: string;
  onDraftChange: (draft: string) => void;
  resolve: boolean;
  onResolveChange: (resolve: boolean) => void;
  onClose: () => void;
  /** Sends it; throws with the reason when it was not sent. */
  onSend: (message: string, resolve: boolean) => Promise<void>;
};

const COUNTER_COLOR: Record<ReplyTone, string> = {
  good: palette.green,
  warn: palette.goldText,
  bad: palette.redDark,
  neutral: palette.slate400,
};

const ReportReplySheetComponent: React.FC<ReportReplySheetProps> = ({
  visible,
  customerName,
  problem,
  resolved,
  draft,
  onDraftChange,
  resolve,
  onResolveChange,
  onClose,
  onSend,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A fresh open starts without the last attempt's error.
  useEffect(() => {
    if (visible) {
      setError(null);
    }
  }, [visible]);

  const close = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  const offerResolve = problem && !resolved;
  const chips = quickRepliesFor(problem);
  const counter = counterOf(draft);
  const blocked = draftProblem(draft);

  const submit = useCallback(async () => {
    const why = draftProblem(draft);
    if (why) {
      setError(why);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSend(draft.trim(), offerResolve && resolve);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The reply was not sent. Check your signal and try again.',
      );
    } finally {
      setBusy(false);
    }
  }, [draft, offerResolve, resolve, onSend]);

  const who = customerName?.trim() || 'the customer';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={close}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        {visible ? (
          <UploadSheetFrame onBackdropPress={close}>
            <View style={styles.head}>
              <IconWell
                icon="message-circle"
                size={38}
                iconSize={18}
                backgroundColor={palette.navyTint}
                color={palette.navy}
                borderRadius={radius.lg}
              />
              <View style={styles.headBody}>
                <Text style={styles.title} numberOfLines={1}>
                  Reply to {who}
                </Text>
                <Text style={styles.sub}>
                  They get it in the SMT app, with a notification.
                </Text>
              </View>
              <Pressable
                onPress={close}
                disabled={busy}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={({ pressed }) => [
                  styles.closeBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Icon
                  name="x"
                  size={15}
                  color={palette.slate500}
                  strokeWidth={2.4}
                />
              </Pressable>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <Text style={styles.label}>QUICK REPLIES</Text>
              <View style={styles.chips}>
                {chips.map(chip => (
                  <Pressable
                    key={chip.key}
                    disabled={busy}
                    onPress={() => {
                      onDraftChange(applyQuickReply(draft, chip.message));
                      if (chip.resolves && offerResolve) {
                        onResolveChange(true);
                      }
                      setError(null);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Quick reply: ${chip.message}`}
                    style={({ pressed }) => [
                      styles.chip,
                      chip.resolves && styles.chipResolve,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Icon
                      name={chip.resolves ? 'check-circle-2' : 'plus'}
                      size={10}
                      color={chip.resolves ? palette.green : palette.navy}
                      strokeWidth={2.6}
                    />
                    <Text
                      style={[
                        styles.chipText,
                        chip.resolves && styles.chipTextResolve,
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Input
                label="Your reply"
                required
                placeholder="Write to the customer — an apology, what you will do, or a thank-you…"
                value={draft}
                onChangeText={text => {
                  onDraftChange(text);
                  if (error) {
                    setError(null);
                  }
                }}
                maxLength={MAX_REPLY_CHARS}
                multiline
                minHeight={96}
                editable={!busy}
                autoFocus={!draft}
                textAlignVertical="top"
                containerStyle={styles.field}
              />
              <Text
                style={[styles.counter, { color: COUNTER_COLOR[counter.tone] }]}
              >
                {counter.text}
              </Text>

              {offerResolve ? (
                <Pressable
                  onPress={() => onResolveChange(!resolve)}
                  disabled={busy}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: resolve, disabled: busy }}
                  accessibilityLabel="Mark as resolved with this reply"
                  style={({ pressed }) => [
                    styles.resolveRow,
                    resolve && styles.resolveRowOn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Checkbox
                    checked={resolve}
                    size={18}
                    borderRadius={5}
                    checkedColor={palette.green}
                  />
                  <View style={styles.resolveBody}>
                    <Text style={styles.resolveTitle}>
                      Mark as resolved with this reply
                    </Text>
                    <Text style={styles.resolveHint}>
                      The customer is told their report is resolved. If they
                      answer, it opens again.
                    </Text>
                  </View>
                </Pressable>
              ) : null}

              {error ? (
                <View style={styles.error} accessibilityRole="alert">
                  <Icon
                    name="alert-triangle"
                    size={13}
                    color={palette.redDark}
                    strokeWidth={2.4}
                  />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.actions}>
              <Button
                label="Cancel"
                variant="ghost"
                flex={1}
                padding={10}
                fontSize={12}
                disabled={busy}
                onPress={close}
                style={styles.actionGap}
              />
              <Button
                label={
                  busy
                    ? 'Sending…'
                    : offerResolve && resolve
                    ? 'Send & resolve'
                    : 'Send reply'
                }
                variant="primary"
                icon="send"
                iconSize={13}
                flex={1.6}
                padding={10}
                fontSize={12}
                gap={6}
                loading={busy}
                disabled={busy || blocked !== null}
                accessibilityHint="Sends your reply to the customer's app and notifies them"
                onPress={submit}
              />
            </View>
          </UploadSheetFrame>
        ) : null}
      </SafeAreaProvider>
    </Modal>
  );
};

export const ReportReplySheet = memo(ReportReplySheetComponent);
ReportReplySheet.displayName = 'ReportReplySheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(12) },
  headBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(1) },
  closeBtn: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    backgroundColor: palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Sized to its content until the sheet's ceiling, then it scrolls.
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingBottom: s(4) },

  label: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
    marginBottom: s(6),
  },
  // Wrapped chips carry right/bottom margins; the row takes the last back.
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: s(6),
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(6),
    paddingHorizontal: s(10),
    marginRight: s(6),
    marginBottom: s(6),
    borderRadius: radius.full,
    borderWidth: s(1),
    borderColor: palette.border,
    backgroundColor: palette.surfaceAlt,
  },
  chipResolve: {
    borderColor: 'rgba(22,163,74,0.28)',
    backgroundColor: palette.greenTint,
  },
  chipText: {
    ...font(10, '700', { color: palette.navy }),
    marginLeft: s(4),
  },
  chipTextResolve: { color: palette.green },

  field: { marginBottom: 0 },
  counter: {
    ...font(9, '700'),
    alignSelf: 'flex-end',
    marginTop: s(4),
  },

  resolveRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    padding: s(10),
    borderRadius: radius.md,
    borderWidth: s(1),
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  resolveRowOn: {
    borderColor: 'rgba(22,163,74,0.35)',
    backgroundColor: palette.greenTint,
  },
  resolveBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  resolveTitle: font(11, '800', { color: palette.navy }),
  resolveHint: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },

  error: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    padding: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
    borderWidth: s(1),
    borderColor: palette.redSoft,
  },
  errorText: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },

  actions: { flexDirection: 'row', marginTop: s(12) },
  actionGap: { marginRight: s(8) },

  pressed: { opacity: 0.7 },
});
