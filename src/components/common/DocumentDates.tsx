import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Icon } from './Icon';
import type { IconName } from './Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  canonicalKind,
  compactDateParts,
  dateParts,
  validity as validityOf,
  type DateLike,
  type Validity,
  type ValidityTone,
} from '@utils/documentDates';
import type { KeyPaper } from '@utils/fleetPapers';

/**
 * A paper's dates as the review screens show them.
 *
 *   Issued 12 Mar 2021 · Valid till 11 Mar 2041
 *   ( ● Valid · 14 yrs left )   ✎ Edit dates
 *
 * The dates are set a weight heavier than the words around them — they are
 * what the office compares against the scan. The chip under them says in
 * words how long the paper has left, coloured green / amber / red, so a
 * reviewer never does date arithmetic to decide whether to approve.
 *
 * Shared by the driver and vehicle profiles so both read a paper the same way
 * — and, as the `compact` row and `PaperList`, by every other screen that
 * shows a driver's or a truck's papers: the roster, the fleet list, the assign
 * pickers and the trip.
 */
const TONE: Record<ValidityTone, { bg: string; fg: string; dot: string }> = {
  ok: { bg: '#e8f7ee', fg: palette.green, dot: palette.green },
  warn: { bg: palette.goldTint, fg: palette.goldText, dot: palette.gold },
  bad: { bg: palette.redTint, fg: palette.red, dot: palette.red },
};

export type ValidityChipProps = {
  validity: Validity | null;
  /** The smaller pill a list row or a picker option carries. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** The coloured "Valid · 4 yrs left" / "Expired 12 days ago" pill on its own. */
const ValidityChipComponent: React.FC<ValidityChipProps> = ({
  validity,
  compact = false,
  style,
}) => {
  if (!validity) {
    return null;
  }
  const tone = TONE[validity.tone];
  return (
    <View
      style={[
        styles.chip,
        compact ? styles.chipCompact : null,
        { backgroundColor: tone.bg },
        style,
      ]}
      accessible
      accessibilityLabel={validity.label}
    >
      <View style={[styles.dot, { backgroundColor: tone.dot }]} />
      <Text
        style={[
          styles.chipText,
          compact ? styles.chipTextCompact : null,
          { color: tone.fg },
        ]}
        numberOfLines={1}
      >
        {validity.label}
      </Text>
    </View>
  );
};

export const ValidityChip = memo(ValidityChipComponent);
ValidityChip.displayName = 'ValidityChip';

/** Which compact rows carry their chip: every one, only a paper in trouble, or none. */
export type ChipMode = 'always' | 'issues' | 'never';

export type DocumentDatesProps = {
  kind: string;
  issuedAt?: DateLike;
  expiresAt?: DateLike;
  /** Pinned in tests; the screen's render time otherwise. */
  now?: Date;
  /** A small link after the chip — "Edit dates" / "Add dates". */
  actionLabel?: string;
  onAction?: () => void;
  /**
   * One row for a list or a picker, rather than the review screens' block:
   *
   *   [INS]  Issued 03 Oct 2025 · Valid till 02 Oct 2026  ( ● Expiring in 3 days )
   *
   * The tag is tinted with the validity tone, so a column of papers reads at a
   * glance; the chip flows after the dates and wraps under them when the row
   * is narrow. `actionLabel` / `onAction` are the review screens' and ignored.
   */
  compact?: boolean;
  /** The tag at the start of a compact row. The kind (`DL`, `RC`) by default. */
  label?: string;
  /** Compact rows only — see `ChipMode`. */
  chip?: ChipMode;
  /** Compact rows only: false when nothing is on file, which the row says. */
  recorded?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** The tag of a compact row: the validity tone, navy for a paper without one. */
const TAG_NEUTRAL = { bg: palette.navyTint, fg: palette.navy };
const TAG_MISSING = { bg: palette.surfaceAlt, fg: palette.slate400 };

const CompactDates: React.FC<{
  kind: string;
  issuedAt?: DateLike;
  expiresAt?: DateLike;
  validity: Validity | null;
  label?: string;
  chip: ChipMode;
  recorded: boolean;
  style?: StyleProp<ViewStyle>;
}> = ({ kind, issuedAt, expiresAt, validity, label, chip, recorded, style }) => {
  const parts = recorded ? compactDateParts(kind, issuedAt, expiresAt) : null;
  const tag = !recorded
    ? TAG_MISSING
    : validity
      ? TONE[validity.tone]
      : TAG_NEUTRAL;
  const showChip =
    recorded &&
    validity !== null &&
    (chip === 'always' || (chip === 'issues' && validity.tone !== 'ok'));
  const tagText = label ?? canonicalKind(kind);

  return (
    <View style={[styles.compactRow, style]}>
      <View style={[styles.tag, { backgroundColor: tag.bg }]}>
        <Text style={[styles.tagText, { color: tag.fg }]} numberOfLines={1}>
          {tagText}
        </Text>
      </View>
      <View style={styles.compactBody}>
        {!recorded ? (
          <Text style={styles.compactMissing}>Not on file</Text>
        ) : (
          <View style={styles.compactFlow}>
            {parts ? (
              <Text style={styles.compactLine}>
                {parts.map((part, index) => (
                  <Text key={part.label}>
                    {index > 0 ? <Text style={styles.sep}>{' · '}</Text> : null}
                    {part.label}{' '}
                    <Text style={part.value ? styles.compactValue : styles.compactDash}>
                      {part.value ?? '—'}
                    </Text>
                  </Text>
                ))}
              </Text>
            ) : null}
            {showChip ? (
              <ValidityChip
                validity={validity}
                compact
                style={parts ? styles.compactChip : null}
              />
            ) : null}
          </View>
        )}
      </View>
    </View>
  );
};

const DocumentDatesComponent: React.FC<DocumentDatesProps> = ({
  kind,
  issuedAt,
  expiresAt,
  now,
  actionLabel = 'Edit dates',
  onAction,
  compact = false,
  label,
  chip = 'always',
  recorded = true,
  style,
}) => {
  const validity = validityOf(expiresAt, kind, now ?? new Date());
  if (compact) {
    return (
      <CompactDates
        kind={kind}
        issuedAt={issuedAt}
        expiresAt={expiresAt}
        validity={validity}
        label={label}
        chip={chip}
        recorded={recorded}
        style={style}
      />
    );
  }

  const parts = dateParts(kind, issuedAt, expiresAt);

  if (!parts && !validity && !onAction) {
    return null;
  }

  return (
    <View style={style}>
      {parts ? (
        <Text style={styles.line}>
          {parts.map((part, index) => (
            <Text key={part.label}>
              {index > 0 ? <Text style={styles.sep}>{' · '}</Text> : null}
              {part.value ? (
                <>
                  {part.label} <Text style={styles.value}>{part.value}</Text>
                </>
              ) : (
                <Text style={styles.missing}>{part.label}</Text>
              )}
            </Text>
          ))}
        </Text>
      ) : null}

      {validity || onAction ? (
        <View style={[styles.chipRow, parts ? styles.chipRowBelow : null]}>
          {validity ? <ValidityChip validity={validity} /> : null}
          {onAction ? (
            <Pressable
              onPress={onAction}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              style={({ pressed }) => [
                styles.action,
                validity ? styles.actionAfterChip : null,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="calendar-days" size={10} color={palette.navy} />
              <Text style={styles.actionText}>{actionLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

export const DocumentDates = memo(DocumentDatesComponent);
DocumentDates.displayName = 'DocumentDates';

export type PaperListProps = {
  /** From `driverPapers` / `vehiclePapers` (`utils/fleetPapers`). */
  papers: readonly KeyPaper[];
  chip?: ChipMode;
  now?: Date;
  style?: StyleProp<ViewStyle>;
};

/**
 * A driver's or a truck's key papers, one compact row each — the licence on
 * the roster, RC / INS / FIT / PUC on the fleet list, both in the pickers.
 */
const PaperListComponent: React.FC<PaperListProps> = ({
  papers,
  chip = 'always',
  now,
  style,
}) => {
  if (papers.length === 0) {
    return null;
  }
  return (
    <View style={style}>
      {papers.map((paper, index) => (
        <DocumentDates
          key={paper.kind}
          compact
          kind={paper.kind}
          issuedAt={paper.issuedAt}
          expiresAt={paper.expiresAt}
          recorded={paper.recorded}
          chip={chip}
          now={now}
          style={index > 0 ? styles.paperGap : null}
        />
      ))}
    </View>
  );
};

export const PaperList = memo(PaperListComponent);
PaperList.displayName = 'PaperList';

export type DocumentNoticeProps = {
  /** `bad` — Approve is blocked; `warn` — worth fixing before approving. */
  tone: 'warn' | 'bad';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * The line under a paper that explains its review state — why Approve is
 * greyed out on an expired paper, or that a paper which should carry an
 * expiry has none yet, with the action that fixes it.
 */
const DocumentNoticeComponent: React.FC<DocumentNoticeProps> = ({
  tone,
  message,
  actionLabel,
  onAction,
  style,
}) => {
  const bad = tone === 'bad';
  const icon: IconName = bad ? 'alert-circle' : 'alert-triangle';
  return (
    <View
      style={[styles.notice, bad ? styles.noticeBad : styles.noticeWarn, style]}
      accessibilityLiveRegion="polite"
    >
      <Icon
        name={icon}
        size={12}
        color={bad ? palette.red : palette.goldDark}
      />
      <View style={styles.noticeBody}>
        <Text style={[styles.noticeText, bad ? styles.noticeTextBad : styles.noticeTextWarn]}>
          {message}
        </Text>
        {actionLabel && onAction ? (
          <Pressable
            onPress={onAction}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            style={({ pressed }) => [styles.noticeAction, pressed && styles.pressed]}
          >
            <Icon name="calendar-days" size={11} color={palette.navy} />
            <Text style={styles.noticeActionText}>{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

export const DocumentNotice = memo(DocumentNoticeComponent);
DocumentNotice.displayName = 'DocumentNotice';

const styles = StyleSheet.create({
  line: font(9, '500', { color: palette.slate500, lineHeight: 1.45 }),
  value: font(9, '800', { color: palette.navy }),
  missing: font(9, '600', { color: palette.slate400 }),
  sep: { color: palette.slate300 },

  chipRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  chipRowBelow: { marginTop: s(5) },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: s(2.5),
    paddingLeft: s(6),
    paddingRight: s(8),
    borderRadius: radius.pill,
  },
  dot: { width: s(5), height: s(5), borderRadius: radius.full },
  chipText: {
    ...font(8, '800', { letterSpacing: 0.2 }),
    marginLeft: s(4),
  },
  chipCompact: { paddingVertical: s(1.5), paddingLeft: s(5), paddingRight: s(6) },
  chipTextCompact: { ...font(7, '800', { letterSpacing: 0.2 }), marginLeft: s(3) },

  /*
   * The compact row. The tag keeps a fixed width so a column of papers lines
   * its dates up; the dates and the chip flow in the space after it, the chip
   * wrapping under the dates rather than squeezing them on a narrow card.
   */
  compactRow: { flexDirection: 'row', alignItems: 'flex-start' },
  tag: {
    width: s(26),
    paddingVertical: s(1.5),
    borderRadius: s(4),
    alignItems: 'center',
    flexShrink: 0,
  },
  tagText: font(7, '800', { letterSpacing: 0.3 }),
  compactBody: { flex: 1, minWidth: 0, marginLeft: s(6) },
  compactFlow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  compactLine: {
    ...font(8, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginRight: s(6),
  },
  compactValue: font(8, '800', { color: palette.navy }),
  compactDash: font(8, '700', { color: palette.slate400 }),
  compactMissing: font(8, '600', { color: palette.slate400, lineHeight: 1.45 }),
  compactChip: { marginVertical: s(1) },
  paperGap: { marginTop: s(4) },

  action: { flexDirection: 'row', alignItems: 'center', paddingVertical: s(2) },
  actionAfterChip: { marginLeft: s(10) },
  actionText: {
    ...font(8, '800', { color: palette.navy, letterSpacing: 0.2 }),
    marginLeft: s(3),
  },

  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(7),
    paddingHorizontal: s(9),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeBad: { backgroundColor: palette.redTint, borderColor: palette.redSoft },
  noticeWarn: { backgroundColor: palette.goldTint, borderColor: palette.goldSoft },
  noticeBody: { flex: 1, minWidth: 0, marginLeft: s(6) },
  noticeText: font(9, '600', { lineHeight: 1.4 }),
  noticeTextBad: { color: palette.redDark },
  noticeTextWarn: { color: palette.goldText },
  noticeAction: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(6),
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.pill,
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
  },
  noticeActionText: {
    ...font(9, '800', { color: palette.navy }),
    marginLeft: s(4),
  },

  pressed: { opacity: 0.75 },
});
