import React, { memo, useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Button } from '../buttons/Button';
import { Card } from '../common/Card';
import { Icon } from '../common/Icon';
import type { IconName } from '../common/Icon';
import { IconWell } from '../common/IconWell';
import { ConfirmDialog } from '../modals/ConfirmDialog';
import { ReportReplySheet } from '../modals/ReportReplySheet';
import type { ReportThreadState } from '@hooks/useReportThread';
import {
  authorLabel,
  groupThread,
  istFull,
  messageTime,
  statusPill,
  threadResolution,
  type ReplyTone,
  type ReportThread,
} from '@utils/reportReplies';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The office's conversation with the customer about their delivery report,
 * under the report on the trip screen.
 *
 *   status pill (Open · awaiting reply / Open / Resolved by X · time) with
 *   Mark resolved or Reopen · the messages — the office's on the right in
 *   navy, the customer's on the left — under a heading per day · Reply,
 *   which opens the composer sheet.
 *
 * The thread itself is read and kept current by `useReportThread`, which the
 * screen owns, since the completion card above also shows whether the
 * problem is resolved.
 */
export type ReportConversationCardProps = {
  /** The customer reported damage or a shortage. */
  problem: boolean;
  replies: ReportThreadState;
  customerName?: string | null;
  /** A one-line result to show — the screen's toast. */
  onNotice?: (message: string) => void;
  style?: StyleProp<ViewStyle>;
};

const TONE: Record<
  ReplyTone,
  { bg: string; border: string; text: string; icon: IconName; accent: string }
> = {
  good: {
    bg: palette.greenTint,
    border: 'rgba(22,163,74,0.28)',
    text: palette.green,
    icon: 'check-circle-2',
    accent: palette.green,
  },
  warn: {
    bg: palette.goldTint,
    border: palette.goldSoft,
    text: palette.goldText,
    icon: 'clock',
    accent: palette.gold,
  },
  bad: {
    bg: palette.redTint,
    border: palette.redSoft,
    text: palette.redDark,
    icon: 'alert-circle',
    accent: palette.red,
  },
  neutral: {
    bg: palette.surfaceAlt,
    border: palette.border,
    text: palette.slate500,
    icon: 'message-circle',
    accent: palette.navy,
  },
};

const EMPTY: ReportThread = { replies: [], resolvedAt: null, resolvedBy: null };

const ReportConversationCardComponent: React.FC<
  ReportConversationCardProps
> = ({ problem, replies, customerName, onNotice, style }) => {
  const { thread, loading, error, reload, send, setResolved } = replies;
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const [resolveWithReply, setResolveWithReply] = useState(false);
  const [confirmResolve, setConfirmResolve] = useState(false);
  const [changing, setChanging] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const shown = thread ?? EMPTY;
  const now = Date.now();
  const resolution = threadResolution(thread);
  const pill = statusPill(problem, shown, now);
  const tone = TONE[pill.tone];
  const items = groupThread(shown.replies, now);
  const who = customerName?.trim() || 'the customer';

  const onSend = useCallback(
    async (message: string, resolve: boolean) => {
      await send(message, resolve);
      setDraft('');
      setResolveWithReply(false);
      setComposing(false);
      setActionError(null);
      onNotice?.(
        resolve
          ? 'Reply sent and marked resolved — the customer has been notified'
          : 'Reply sent — the customer has been notified',
      );
    },
    [send, onNotice],
  );

  const changeResolved = useCallback(
    async (resolved: boolean) => {
      setChanging(true);
      setActionError(null);
      try {
        await setResolved(resolved);
        setConfirmResolve(false);
        onNotice?.(
          resolved
            ? 'Marked resolved — the customer has been notified'
            : 'Reopened — the problem is open again',
        );
      } catch (caught) {
        setConfirmResolve(false);
        setActionError(
          caught instanceof Error
            ? caught.message
            : 'That did not save. Check your signal and try again.',
        );
      } finally {
        setChanging(false);
      }
    },
    [setResolved, onNotice],
  );

  return (
    <>
      <Card padding={12} accentColor={tone.accent} style={style}>
        <View style={styles.head}>
          <IconWell
            icon="message-square-text"
            size={32}
            iconSize={16}
            backgroundColor={palette.navyTint}
            color={palette.navy}
            borderRadius={radius.md}
          />
          <View style={styles.headBody}>
            <Text style={styles.title}>Replies to the customer</Text>
            <Text style={styles.sub}>
              {shown.replies.length
                ? `${shown.replies.length} message${
                    shown.replies.length === 1 ? '' : 's'
                  } · shown in the customer's app`
                : "Shown in the customer's app"}
            </Text>
          </View>
        </View>

        {/* Where it stands, and the one decision on it. */}
        {thread ? (
          <View style={styles.statusRow}>
            <View
              style={[
                styles.pill,
                { backgroundColor: tone.bg, borderColor: tone.border },
              ]}
              accessibilityLabel={`Status: ${pill.label}`}
            >
              <Icon
                name={tone.icon}
                size={11}
                color={tone.text}
                strokeWidth={2.4}
              />
              <Text
                style={[styles.pillText, { color: tone.text }]}
                numberOfLines={2}
              >
                {pill.label}
              </Text>
            </View>
            {problem && !resolution ? (
              <Button
                label="Mark resolved"
                variant="outline"
                icon="check-circle-2"
                iconSize={12}
                padding={6}
                paddingHorizontal={10}
                fontSize={10}
                gap={4}
                color={palette.green}
                borderColor="rgba(22,163,74,0.35)"
                disabled={changing}
                accessibilityHint="Tells the customer their reported problem is resolved"
                onPress={() => setConfirmResolve(true)}
                style={styles.statusAction}
              />
            ) : resolution ? (
              <Button
                label={changing ? 'Reopening…' : 'Reopen'}
                variant="outline"
                icon="rotate-ccw"
                iconSize={12}
                padding={6}
                paddingHorizontal={10}
                fontSize={10}
                gap={4}
                borderColor={palette.border}
                loading={changing}
                disabled={changing}
                accessibilityHint="Opens the customer's reported problem again"
                onPress={() => changeResolved(false)}
                style={styles.statusAction}
              />
            ) : null}
          </View>
        ) : null}

        {actionError ? (
          <Text style={styles.actionError} accessibilityRole="alert">
            {actionError}
          </Text>
        ) : null}

        {/* The messages. */}
        {loading && !thread ? (
          <View style={styles.loading}>
            <ActivityIndicator size="small" color={palette.navy} />
            <Text style={styles.loadingText}>Loading replies…</Text>
          </View>
        ) : error && !thread ? (
          <View style={styles.failed}>
            <Text style={styles.failedText}>{error}</Text>
            <Pressable
              onPress={reload}
              hitSlop={8}
              accessibilityRole="button"
              style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
            >
              <Icon
                name="refresh-cw"
                size={11}
                color={palette.navy}
                strokeWidth={2.6}
              />
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : items.length ? (
          <View style={styles.thread}>
            {items.map(item =>
              item.kind === 'day' ? (
                <View key={item.key} style={styles.day}>
                  <Text style={styles.dayText}>{item.label}</Text>
                </View>
              ) : (
                <Bubble key={item.key} item={item} now={now} />
              ),
            )}
          </View>
        ) : (
          <View style={styles.empty}>
            <IconWell
              icon="message-circle"
              size={34}
              iconSize={16}
              backgroundColor={palette.surfaceAlt}
              color={palette.slate400}
              borderRadius={radius.full}
            />
            <Text style={styles.emptyTitle}>No reply yet</Text>
            <Text style={styles.emptyHint}>
              The customer will be notified when you reply.
            </Text>
          </View>
        )}

        <Button
          label={shown.replies.length ? 'Reply' : `Reply to ${who}`}
          variant="primary"
          icon="send"
          iconSize={13}
          padding={10}
          fontSize={12}
          gap={6}
          disabled={loading && !thread}
          accessibilityHint="Opens the reply box — the customer is notified when you send"
          onPress={() => {
            setActionError(null);
            setComposing(true);
          }}
          style={styles.reply}
        />
      </Card>

      <ReportReplySheet
        visible={composing}
        customerName={customerName}
        problem={problem}
        resolved={resolution !== null}
        draft={draft}
        onDraftChange={setDraft}
        resolve={resolveWithReply}
        onResolveChange={setResolveWithReply}
        onClose={() => setComposing(false)}
        onSend={onSend}
      />

      <ConfirmDialog
        visible={confirmResolve}
        tone="success"
        icon="check-circle-2"
        title="Mark this problem resolved?"
        message="The customer is told in their app that SMT has resolved their report. If they answer, it opens again."
        confirmLabel="Mark resolved"
        cancelLabel="Not yet"
        busy={changing}
        onConfirm={() => changeResolved(true)}
        onCancel={() => setConfirmResolve(false)}
      />
    </>
  );
};

/** One message — the office's on the right in navy, the customer's on the left. */
const Bubble: React.FC<{
  item: Extract<ReturnType<typeof groupThread>[number], { kind: 'message' }>;
  now: number;
}> = memo(({ item, now }) => {
  const { reply, first, last } = item;
  const office = reply.author === 'OFFICE';
  const name = authorLabel(reply);
  return (
    <View
      style={[
        styles.row,
        office ? styles.rowOffice : styles.rowCustomer,
        first ? styles.rowFirst : styles.rowNext,
      ]}
    >
      {first ? (
        <Text style={styles.meta} numberOfLines={1}>
          <Text style={styles.metaName}>{name}</Text>
          {office ? ' · SMT' : ' · Customer'}
          {' · '}
          {messageTime(reply.createdAt, now)}
        </Text>
      ) : null}
      <View
        accessible
        accessibilityLabel={`${
          office ? 'SMT office' : 'Customer'
        }, ${name}, ${istFull(reply.createdAt)}: ${reply.message}`}
        style={[
          styles.bubble,
          office ? styles.bubbleOffice : styles.bubbleCustomer,
          last && (office ? styles.tailOffice : styles.tailCustomer),
        ]}
      >
        <Text style={office ? styles.textOffice : styles.textCustomer}>
          {reply.message}
        </Text>
      </View>
    </View>
  );
});
Bubble.displayName = 'ReportReplyBubble';

export const ReportConversationCard = memo(ReportConversationCardComponent);
ReportConversationCard.displayName = 'ReportConversationCard';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  headBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  title: font(11, '800', { color: palette.navy }),
  sub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: s(10),
    marginBottom: -s(6),
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    marginRight: s(8),
    marginBottom: s(6),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillText: { ...font(9.5, '800'), marginLeft: s(5), flexShrink: 1 },
  statusAction: { marginBottom: s(6) },
  actionError: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    marginTop: s(8),
  },

  loading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(18),
  },
  loadingText: {
    ...font(10, '600', { color: palette.slate500 }),
    marginLeft: s(8),
  },
  failed: { alignItems: 'center', paddingVertical: s(14) },
  failedText: {
    ...font(10, '600', { color: palette.redDark, lineHeight: 1.4 }),
    textAlign: 'center',
  },
  retry: { flexDirection: 'row', alignItems: 'center', marginTop: s(8) },
  retryText: {
    ...font(10, '800', { color: palette.navy }),
    marginLeft: s(4),
    textDecorationLine: 'underline',
  },

  thread: { marginTop: s(6) },
  day: {
    alignSelf: 'center',
    marginTop: s(12),
    paddingVertical: s(2),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
  },
  dayText: font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),

  row: { maxWidth: '86%' },
  rowOffice: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  rowCustomer: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  rowFirst: { marginTop: s(10) },
  rowNext: { marginTop: s(3) },
  meta: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginBottom: s(3),
    marginHorizontal: s(4),
  },
  metaName: font(8.5, '800', { color: palette.slate700 }),
  bubble: {
    paddingVertical: s(8),
    paddingHorizontal: s(11),
    borderRadius: radius.card,
  },
  bubbleOffice: { backgroundColor: palette.navy },
  bubbleCustomer: {
    backgroundColor: palette.surfaceAlt,
    borderWidth: s(1),
    borderColor: palette.border,
  },
  tailOffice: { borderBottomRightRadius: radius.xs },
  tailCustomer: { borderBottomLeftRadius: radius.xs },
  textOffice: font(10.5, '500', { color: palette.white, lineHeight: 1.45 }),
  textCustomer: font(10.5, '500', {
    color: palette.slate800,
    lineHeight: 1.45,
  }),

  empty: { alignItems: 'center', paddingVertical: s(16) },
  emptyTitle: {
    ...font(11, '800', { color: palette.navy }),
    marginTop: s(8),
  },
  emptyHint: {
    ...font(9.5, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
    textAlign: 'center',
  },

  reply: { marginTop: s(14) },
  pressed: { opacity: 0.7 },
});
