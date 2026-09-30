import React, { memo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Card } from '../common/Card';
import { Icon } from '../common/Icon';
import type { IconName } from '../common/Icon';
import { IconWell } from '../common/IconWell';
import { ImageViewerModal } from '../modals/ImageViewerModal';
import {
  photoCountText,
  problemLine,
  ratingText,
  type DeliveryReport,
  type ReportTone,
} from '@utils/deliveryReport';
import { authedImageSource } from '@utils/mediaUrl';
import {
  resolvedLine,
  type ProblemMark,
  type Resolution,
} from '@utils/reportReplies';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The customer's delivery report, in the three places the trip screen shows it.
 *
 *  - `DeliveryReportSummary` — two or three lines under "Customer confirmed" in
 *    the completion checklist: stars, the condition, the problem in red and
 *    the customer's comment, with "View report" to the full block.
 *  - `DeliveryReportCard` — the full block: everything the customer said, and
 *    their photographs, each opening full size in the app's image viewer.
 *  - `DeliveryProblemBanner` — the red warning the completion card leads with
 *    when the customer reported damage or a shortage, so nobody approves the
 *    trip without having read it — green once the office has resolved it.
 *
 * Each renders only what the customer actually gave — no rating, no stars; no
 * photos, no photo strip. A trip the office confirmed for the customer has no
 * report at all, and the screen keeps showing the office's note as before.
 */

/** Chip colours per tone: green good, amber minor damage, red damaged / short. */
const TONE: Record<
  ReportTone,
  { bg: string; border: string; text: string; icon: IconName }
> = {
  good: {
    bg: palette.greenTint,
    border: 'rgba(22,163,74,0.28)',
    text: palette.green,
    icon: 'check-circle-2',
  },
  warn: {
    bg: palette.goldTint,
    border: palette.goldSoft,
    text: palette.goldText,
    icon: 'alert-circle',
  },
  bad: {
    bg: palette.redTint,
    border: palette.redSoft,
    text: palette.redDark,
    icon: 'alert-triangle',
  },
};

/** `29 Sep, 04:30 pm`, or blank when unreadable. */
function formatWhen(iso: string | null): string {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
}

/** Five stars, the first `rating` filled gold, the rest outlined. */
export const ReportStars: React.FC<{ rating: number; size?: number }> = memo(
  ({ rating, size = 12 }) => (
    <View
      style={styles.stars}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Rated ${rating} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map(n => (
        <View key={n} style={n > 1 ? styles.starGap : null}>
          <Icon
            name="star"
            size={size}
            color={n <= rating ? palette.gold : palette.slate300}
            fill={n <= rating ? palette.gold : 'none'}
          />
        </View>
      ))}
    </View>
  ),
);
ReportStars.displayName = 'ReportStars';

/** The condition as a coloured chip — `Goods damaged` on red. */
export const ConditionChip: React.FC<{
  label: string;
  tone: ReportTone;
  small?: boolean;
}> = memo(({ label, tone, small }) => {
  const t = TONE[tone];
  return (
    <View
      style={[
        styles.chip,
        small && styles.chipSmall,
        { backgroundColor: t.bg, borderColor: t.border },
      ]}
    >
      <Icon name={t.icon} size={small ? 9 : 11} color={t.text} strokeWidth={2.4} />
      <Text
        style={[small ? styles.chipTextSmall : styles.chipText, { color: t.text }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
});
ConditionChip.displayName = 'ConditionChip';

/**
 * Where the office's reply to a reported problem stands, as a chip beside the
 * condition — nothing while the thread has not been read.
 */
const MARK_CHIP: Partial<
  Record<ProblemMark, { label: string; tone: ReportTone }>
> = {
  resolved: { label: 'Resolved', tone: 'good' },
  awaiting: { label: 'Awaiting reply', tone: 'bad' },
  customer: { label: 'Customer replied', tone: 'warn' },
  replied: { label: 'Replied', tone: 'warn' },
};

/**
 * Two or three lines under "Customer confirmed" — the gist of the report where
 * the office is deciding, and the way to the whole of it. `mark` says where
 * the office's reply to a reported problem stands; once resolved the problem
 * is no longer printed in red.
 */
export const DeliveryReportSummary: React.FC<{
  report: DeliveryReport;
  /** Scrolls to the full report, at the foot of the trip screen. */
  onViewReport?: () => void;
  /** Scrolls to the conversation with the customer — offered when there is one. */
  onReply?: () => void;
  mark?: ProblemMark | null;
}> = memo(({ report, onViewReport, onReply, mark }) => {
  const rating = ratingText(report.rating);
  const photos = photoCountText(report.photos.length);
  const chip = mark ? MARK_CHIP[mark] : undefined;
  const alarming = report.problem && mark !== 'resolved';
  return (
    <View style={styles.summary}>
      {report.rating !== null || report.conditionLabel || chip ? (
        <View style={styles.summaryHead}>
          {report.rating !== null ? (
            <View style={styles.summaryRating}>
              <ReportStars rating={report.rating} size={10} />
              <Text style={styles.ratingSmall}>{rating}</Text>
            </View>
          ) : null}
          {report.conditionLabel && report.tone ? (
            <View style={styles.summaryChip}>
              <ConditionChip
                label={report.conditionLabel}
                tone={report.tone}
                small
              />
            </View>
          ) : null}
          {chip ? (
            <View style={styles.summaryChip}>
              <ConditionChip label={chip.label} tone={chip.tone} small />
            </View>
          ) : null}
        </View>
      ) : null}

      {report.issue ? (
        <Text
          style={[styles.summaryIssue, !alarming && styles.summaryIssueQuiet]}
          numberOfLines={2}
        >
          {report.issue}
        </Text>
      ) : null}

      {report.comment ? (
        <Text style={styles.summaryComment} numberOfLines={1}>
          “{report.comment}”
        </Text>
      ) : null}

      {onViewReport || onReply ? (
        <View style={styles.links}>
          {onViewReport ? (
            <Pressable
              onPress={onViewReport}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="View the customer's full delivery report"
              style={({ pressed }) => [styles.viewLink, pressed && styles.pressed]}
            >
              <Text style={styles.viewLinkText}>
                View report{photos ? ` · ${photos}` : ''}
              </Text>
              <Icon name="chevron-right" size={11} color={palette.navy} strokeWidth={2.6} />
            </Pressable>
          ) : null}
          {onReply ? (
            <Pressable
              onPress={onReply}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Go to the conversation with the customer"
              style={({ pressed }) => [
                styles.viewLink,
                onViewReport ? styles.linkGap : null,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="message-circle" size={11} color={palette.navy} strokeWidth={2.4} />
              <Text style={[styles.viewLinkText, styles.replyLinkText]}>Reply</Text>
              <Icon name="chevron-right" size={11} color={palette.navy} strokeWidth={2.6} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});
DeliveryReportSummary.displayName = 'DeliveryReportSummary';

/**
 * The red warning the completion card opens with when the customer reported
 * a problem — said before the checklist, so it is read before the approval.
 */
export const DeliveryProblemBanner: React.FC<{
  report: DeliveryReport;
  /** The office has resolved it — the banner turns green and says so. */
  resolution?: Resolution | null;
  /** Takes the office down to the conversation, to reply to the customer. */
  onReply?: () => void;
  style?: StyleProp<ViewStyle>;
}> = memo(({ report, resolution, onReply, style }) =>
  resolution ? (
    <View style={[styles.banner, styles.bannerResolved, style]}>
      <IconWell
        icon="check-circle-2"
        size={30}
        iconSize={16}
        backgroundColor={palette.white}
        color={palette.green}
        borderRadius={radius.md}
      />
      <View style={styles.bannerBody}>
        <Text style={[styles.bannerTitle, styles.bannerTitleResolved]}>
          {'Customer\u2019s problem resolved'}
        </Text>
        <Text
          style={[styles.bannerLine, styles.bannerLineResolved]}
          numberOfLines={3}
        >
          {problemLine(report)}
        </Text>
        <Text style={styles.bannerHint}>{resolvedLine(resolution)}.</Text>
      </View>
    </View>
  ) : (
    <View style={[styles.banner, style]} accessibilityRole="alert">
      <IconWell
        icon="alert-triangle"
        size={30}
        iconSize={16}
        backgroundColor={palette.white}
        color={palette.red}
        borderRadius={radius.md}
      />
      <View style={styles.bannerBody}>
        <Text style={styles.bannerTitle}>Customer reported a problem</Text>
        <Text style={styles.bannerLine} numberOfLines={3}>
          {problemLine(report)}
        </Text>
        <Text style={styles.bannerHint}>
          Read their report{report.photos.length ? ' and photos' : ''} before
          you approve this trip — you can reply to them below.
        </Text>
        {onReply ? (
          <Pressable
            onPress={onReply}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Reply to the customer"
            style={({ pressed }) => [styles.bannerReply, pressed && styles.pressed]}
          >
            <Icon name="message-circle" size={12} color={palette.redDark} strokeWidth={2.4} />
            <Text style={styles.bannerReplyText}>Reply to the customer</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  ),
);
DeliveryProblemBanner.displayName = 'DeliveryProblemBanner';

/**
 * Everything the customer said about the hand-over, with their photographs.
 * A photo opens full size in the app's own viewer.
 */
export const DeliveryReportCard: React.FC<{
  report: DeliveryReport;
  style?: StyleProp<ViewStyle>;
}> = memo(({ report, style }) => {
  const [open, setOpen] = useState<number | null>(null);
  const tone = report.tone ? TONE[report.tone] : null;
  const when = formatWhen(report.confirmedAt);
  const count = report.photos.length;

  return (
    <>
      <Card
        padding={12}
        accentColor={report.problem ? palette.red : tone ? tone.text : undefined}
        style={style}
      >
        <View style={styles.cardHead}>
          <IconWell
            icon="user-check"
            size={32}
            iconSize={16}
            backgroundColor={palette.navyTint}
            color={palette.navy}
            borderRadius={radius.md}
          />
          <View style={styles.cardHeadBody}>
            <Text style={styles.cardTitle}>From the customer</Text>
            <Text style={styles.cardSub}>
              {when ? `Confirmed ${when}` : 'Confirmed in the customer app'}
            </Text>
          </View>
        </View>

        {report.rating !== null ? (
          <View style={styles.block}>
            <Text style={styles.label}>RATING</Text>
            <View style={styles.ratingRow}>
              <ReportStars rating={report.rating} size={15} />
              <Text style={styles.ratingBig}>{ratingText(report.rating)}</Text>
            </View>
          </View>
        ) : null}

        {report.conditionLabel && report.tone ? (
          <View style={styles.block}>
            <Text style={styles.label}>CONDITION OF GOODS</Text>
            <View style={styles.chipRow}>
              <ConditionChip label={report.conditionLabel} tone={report.tone} />
            </View>
          </View>
        ) : null}

        {report.issue ? (
          <View
            style={[
              styles.block,
              styles.issueBox,
              !report.problem && styles.issueBoxQuiet,
            ]}
          >
            <Text style={[styles.label, report.problem && styles.labelRed]}>
              {report.problem ? 'WHAT WENT WRONG' : 'NOTE'}
            </Text>
            <Text style={[styles.issue, !report.problem && styles.issueQuiet]}>
              {report.issue}
            </Text>
          </View>
        ) : null}

        {count ? (
          <View style={styles.block}>
            <Text style={styles.label}>PHOTOS · {count}</Text>
            <View style={styles.thumbRow}>
              {report.photos.map((url, i) => {
                const src = authedImageSource(url);
                return src ? (
                  <Pressable
                    key={`${i}-${url}`}
                    onPress={() => setOpen(i)}
                    style={({ pressed }) => [styles.thumbWrap, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`Open the customer's photo ${i + 1} of ${count}`}
                  >
                    <Image source={src} style={styles.thumb} resizeMode="cover" />
                  </Pressable>
                ) : null;
              })}
            </View>
          </View>
        ) : null}

        {report.comment ? (
          <View style={styles.block}>
            <Text style={styles.label}>{'CUSTOMER\u2019S COMMENTS'}</Text>
            <Text style={styles.comment}>“{report.comment}”</Text>
          </View>
        ) : null}
      </Card>

      {/* One photo full size — the signed link opens as it is. */}
      <ImageViewerModal
        visible={open !== null}
        uri={open !== null ? report.photos[open] : null}
        title={
          open !== null ? `Customer's photo ${open + 1} of ${count}` : undefined
        }
        onClose={() => setOpen(null)}
      />
    </>
  );
});
DeliveryReportCard.displayName = 'DeliveryReportCard';

const styles = StyleSheet.create({
  stars: { flexDirection: 'row', alignItems: 'center' },
  starGap: { marginLeft: s(2) },

  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipSmall: { paddingVertical: s(2), paddingHorizontal: s(7) },
  chipText: { ...font(10, '800'), marginLeft: s(5), flexShrink: 1 },
  chipTextSmall: { ...font(8.5, '800'), marginLeft: s(4), flexShrink: 1 },

  // Summary — under "Customer confirmed" in the checklist.
  summary: { marginTop: s(6) },
  // Wrapped items carry a bottom margin; the negative one takes the last back.
  summaryHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginBottom: -s(4),
  },
  summaryRating: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: s(8),
    marginBottom: s(4),
  },
  summaryChip: { marginRight: s(6), marginBottom: s(4) },
  ratingSmall: {
    ...font(9, '800', { color: palette.navy }),
    marginLeft: s(4),
  },
  summaryIssue: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    marginTop: s(9),
  },
  summaryIssueQuiet: { color: palette.slate700 },
  summaryComment: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    fontStyle: 'italic',
    marginTop: s(4),
  },
  links: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  viewLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(6),
  },
  linkGap: { marginLeft: s(14) },
  viewLinkText: {
    ...font(9.5, '800', { color: palette.navy }),
    marginRight: s(2),
    textDecorationLine: 'underline',
  },
  replyLinkText: { marginLeft: s(3) },

  // Banner — the completion card's first line when there is a problem.
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(10),
    borderRadius: radius.lg,
    backgroundColor: palette.redTint,
    borderWidth: s(1),
    borderColor: palette.redSoft,
  },
  bannerResolved: {
    backgroundColor: palette.greenTint,
    borderColor: 'rgba(22,163,74,0.28)',
  },
  bannerBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  bannerTitle: font(11, '800', { color: palette.redDark }),
  bannerTitleResolved: { color: palette.green },
  bannerLineResolved: { color: palette.slate700 },
  bannerLine: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    marginTop: s(3),
  },
  bannerHint: {
    ...font(9, '500', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(4),
  },
  bannerReply: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(6),
  },
  bannerReplyText: {
    ...font(9.5, '800', { color: palette.redDark }),
    marginLeft: s(4),
    textDecorationLine: 'underline',
  },

  // Full card.
  cardHead: { flexDirection: 'row', alignItems: 'center' },
  cardHeadBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  cardTitle: font(11, '800', { color: palette.navy }),
  cardSub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  block: { marginTop: s(12) },
  label: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
    marginBottom: s(5),
  },
  labelRed: { color: palette.redDark },
  ratingRow: { flexDirection: 'row', alignItems: 'center' },
  ratingBig: {
    ...font(12, '800', { color: palette.navy }),
    marginLeft: s(8),
  },
  chipRow: { flexDirection: 'row' },
  issueBox: {
    padding: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
    borderWidth: s(1),
    borderColor: palette.redSoft,
  },
  issueBoxQuiet: {
    backgroundColor: palette.surfaceAlt,
    borderColor: palette.border,
  },
  issue: font(11, '700', { color: palette.redDark, lineHeight: 1.45 }),
  issueQuiet: { color: palette.slate700 },
  // Wrapped thumbs carry right/bottom margins; the negative bottom takes the
  // last row's back.
  thumbRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: -s(8),
  },
  thumbWrap: {
    marginRight: s(8),
    marginBottom: s(8),
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.surfaceAlt,
  },
  thumb: { width: s(68), height: s(68) },
  comment: {
    ...font(10.5, '500', { color: palette.slate700, lineHeight: 1.45 }),
    fontStyle: 'italic',
  },

  pressed: { opacity: 0.7 },
});
