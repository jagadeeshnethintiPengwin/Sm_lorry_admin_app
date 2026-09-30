import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { Input } from '@components/inputs/Input';
import {
  DeliveryProblemBanner,
  DeliveryReportSummary,
} from '@components/cards/DeliveryReport';
import { tripService } from '@services/fleet.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  approveAnywayQuestion,
  type DeliveryReport,
} from '@utils/deliveryReport';
import { authedImageSource } from '@utils/mediaUrl';
import type { ProblemMark, Resolution } from '@utils/reportReplies';
import {
  TRIP_DOC_META,
  type TripDocumentRow,
} from '@utils/tripDocuments';
import { reviewDocuments } from '@utils/tripFacts';
import { APPROVAL_NOTE_MAX, approvalNoteError } from '@utils/officeForms';

/**
 * "Complete the trip" — the office's review before it signs a run off, the
 * web panel's approval dialog.
 *
 * Trip Complete used to raise a yes/no that said "check the photos and papers
 * on this screen first" and trusted the office to have scrolled. The review
 * is now in front of them: what the customer said about the hand-over (and a
 * reported problem first, in red), who received the load with their number
 * and remarks, the photos from the drop and from the loading, the papers on
 * file, and an optional note that goes on the record beside the approval.
 * With a problem still open, completing asks once more, in the customer's
 * words, before it goes.
 */
export type CompletionReviewSheetProps = {
  visible: boolean;
  tripId: string;
  reference: string;
  deliveredAt: string | null;
  receiver: { name: string | null; phone: string | null; remarks: string | null };
  report: DeliveryReport | null;
  resolution: Resolution | null;
  mark: ProblemMark | null;
  /** A reported problem nobody has resolved. */
  openProblem: boolean;
  /** Driver delivered and customer confirmed (or an older trip). */
  readyToComplete: boolean;
  documents: readonly TripDocumentRow[];
  onClose: () => void;
  /** The server closed it; the screen re-reads and says so. */
  onCompleted: () => void;
};

const when = (iso: string | null): string => {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';
};

/** A strip of photos, decoded small — there is no thumbnail on the server. */
const Shots: React.FC<{ title: string; shots: readonly TripDocumentRow[] }> = ({
  title,
  shots,
}) => (
  <View style={styles.block}>
    <Text style={styles.blockTitle}>
      {title} · {shots.length}
    </Text>
    {shots.length ? (
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {shots.map((shot, index) => {
          const source = authedImageSource(
            typeof shot.fileUrl === 'string' ? shot.fileUrl : null,
          );
          return source ? (
            <Image
              key={shot.id}
              source={source}
              style={[styles.shot, index > 0 ? styles.shotGap : null]}
              resizeMode="cover"
              resizeMethod="resize"
              accessibilityLabel={shot.name}
            />
          ) : null;
        })}
      </ScrollView>
    ) : (
      <Text style={styles.none}>None filed.</Text>
    )}
  </View>
);

const CompletionReviewSheetComponent: React.FC<CompletionReviewSheetProps> = ({
  visible,
  tripId,
  reference,
  deliveredAt,
  receiver,
  report,
  resolution,
  mark,
  openProblem,
  readyToComplete,
  documents,
  onClose,
  onCompleted,
}) => {
  const [note, setNote] = useState('');
  const [askAgain, setAskAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    if (visible) {
      setNote('');
      setAskAgain(false);
      setFailure('');
    }
  }, [visible]);

  const split = useMemo(() => reviewDocuments(documents), [documents]);
  const noteProblem = approvalNoteError(note);

  const close = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  const complete = useCallback(async () => {
    if (noteProblem) {
      return;
    }
    setBusy(true);
    setFailure('');
    try {
      await tripService.approveCompletion(tripId, note);
      onCompleted();
    } catch (error) {
      setAskAgain(false);
      setFailure(
        error instanceof Error
          ? error.message
          : 'The approval did not go through. Check your signal and try again.',
      );
    } finally {
      setBusy(false);
    }
  }, [noteProblem, tripId, note, onCompleted]);

  const press = useCallback(() => {
    if (openProblem && report && !askAgain) {
      setAskAgain(true);
      return;
    }
    complete();
  }, [openProblem, report, askAgain, complete]);

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      dismissOnBackdropPress={!busy}
      scrollable
      maxHeightRatio={0.92}
    >
      <Text style={styles.title}>Complete the trip</Text>
      <Text style={styles.sub}>
        #{reference} · delivered {when(deliveredAt)}
      </Text>

      {/* What the approval is most likely to turn on — first. */}
      {report ? (
        <View style={styles.block}>
          {report.problem ? (
            <DeliveryProblemBanner
              report={report}
              resolution={resolution}
              style={styles.banner}
            />
          ) : null}
          <Text style={styles.blockTitle}>CUSTOMER&rsquo;S DELIVERY REPORT</Text>
          <DeliveryReportSummary report={report} mark={mark} />
        </View>
      ) : null}

      <View style={styles.block}>
        <Text style={styles.blockTitle}>PROOF OF DELIVERY</Text>
        <View style={styles.pod}>
          {[
            ['Received by', receiver.name || 'Not recorded'],
            ['Phone', receiver.phone || '—'],
            ['Remarks', receiver.remarks || 'None'],
          ].map(([label, value]) => (
            <View key={label} style={styles.podRow}>
              <Text style={styles.podLabel}>{label}</Text>
              <Text style={styles.podValue}>{value}</Text>
            </View>
          ))}
        </View>
      </View>

      <Shots title="DELIVERY PHOTOS" shots={split.delivery} />
      <Shots title="LOADING / PICKUP PHOTOS" shots={split.loading} />

      <View style={styles.block}>
        <Text style={styles.blockTitle}>PAPERS ON FILE · {split.papers.length}</Text>
        {split.papers.length ? (
          split.papers.map(doc => (
            <View key={doc.id} style={styles.paper}>
              <Icon name="file-text" size={13} color={palette.navy} />
              <Text style={styles.paperName} numberOfLines={1}>
                {doc.name}
              </Text>
              <Text style={styles.paperKind}>{TRIP_DOC_META[doc.kind].short}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.none}>
            No scans or invoices were filed against this trip.
          </Text>
        )}
      </View>

      <Input
        label="Note"
        labelNote={`(optional) ${note.trim().length}/${APPROVAL_NOTE_MAX}`}
        labelNoteColor={palette.slate400}
        value={note}
        onChangeText={setNote}
        placeholder="Anything worth recording beside the approval…"
        maxLength={APPROVAL_NOTE_MAX}
        multiline
        minHeight={56}
        editable={!busy}
        error={noteProblem ?? undefined}
        accessibilityLabel="Note beside the approval"
      />

      {askAgain && report ? (
        <View style={styles.again} accessibilityRole="alert">
          <Icon name="alert-triangle" size={14} color={palette.redDark} />
          <Text style={styles.againText}>{approveAnywayQuestion(report)}</Text>
        </View>
      ) : null}

      {failure ? <Text style={styles.error}>{failure}</Text> : null}
      {!readyToComplete ? (
        <Text style={styles.lock}>
          Unlocks once the customer confirms the delivery.
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Button
          label={askAgain ? 'Go back' : 'Close'}
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={askAgain ? () => setAskAgain(false) : close}
          style={styles.btnGap}
        />
        <Button
          label={busy ? 'Completing…' : askAgain ? 'Approve anyway' : 'Trip Complete'}
          variant={askAgain ? 'red' : 'gold'}
          icon="check-circle-2"
          iconSize={14}
          flex={1.4}
          padding={10}
          fontSize={12}
          gap={6}
          loading={busy}
          disabled={busy || !readyToComplete || Boolean(noteProblem)}
          onPress={press}
        />
      </View>
    </BottomSheet>
  );
};

export const CompletionReviewSheet = memo(CompletionReviewSheetComponent);
CompletionReviewSheet.displayName = 'CompletionReviewSheet';

const styles = StyleSheet.create({
  title: font(15, '800', { color: palette.navy }),
  sub: {
    ...font(10, '600', { color: palette.slate500 }),
    marginTop: s(2),
    marginBottom: s(12),
  },
  block: { marginBottom: s(12) },
  banner: { marginBottom: s(8) },
  blockTitle: {
    ...font(8.5, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(6),
  },
  pod: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    paddingHorizontal: s(10),
    paddingVertical: s(4),
  },
  podRow: { flexDirection: 'row', paddingVertical: s(4) },
  podLabel: { ...font(9.5, '700', { color: palette.slate500 }), width: s(84) },
  podValue: { ...font(10, '800', { color: palette.navy }), flex: 1 },
  shot: {
    width: s(78),
    height: s(78),
    borderRadius: radius.md,
    backgroundColor: palette.gray200,
  },
  shotGap: { marginLeft: s(6) },
  none: font(9.5, '600', { color: palette.slate500 }),
  paper: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
  },
  paperName: {
    ...font(10, '700', { color: palette.navy }),
    flex: 1,
    marginLeft: s(6),
    marginRight: s(6),
  },
  paperKind: font(8.5, '800', { color: palette.goldText }),
  again: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(8),
    padding: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
  },
  againText: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  error: {
    ...font(10, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(8),
  },
  lock: {
    ...font(9.5, '600', { color: palette.slate500 }),
    marginTop: s(8),
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  btnGap: { marginRight: s(8) },
});
