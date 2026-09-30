import React, { memo, useCallback, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@components/buttons/Button';
import { Card } from '@components/common/Card';
import { Icon } from '@components/common/Icon';
import {
  StatusTimeline,
  type TimelineStep,
} from '@components/common/StatusTimeline';
import type { IconName } from '@components/common/Icon';
import { exportTripDocumentByRef } from '@services/tripReport.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { bookingLog, rejectReasonOf } from '@utils/bookingLog';

/**
 * The foot of Review Booking: why it was turned down, the trip's papers once
 * it ran, and everything that has happened to it — the web panel's Activity
 * card and its Download POD / Trip report PDF / Excel buttons.
 *
 * A rejected booking used to show only a red chip; the reason the customer
 * was sent is now the first thing under it. A completed one needed a detour
 * through View Trip for its report; the three files are here.
 */
type Props = {
  booking: Record<string, unknown> | null;
};

const ICON_FOR: Record<string, IconName> = {
  PLACED: 'clipboard-list',
  REJECTED: 'x',
  ASSIGNED: 'user-check',
  STARTED: 'truck',
  PICKUP_COMPLETED: 'package-check',
  DELIVERED: 'package-check',
  CUSTOMER_CONFIRMED: 'badge-check',
  COMPLETION_APPROVED: 'check-circle-2',
  EMERGENCY: 'alert-triangle',
  CANCELLED: 'alert-circle',
  TRACKING_CHANGED: 'locate-fixed',
  DOCUMENTS_UPDATED: 'file-pen',
};

const stamp = (iso: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? ''
    : at.toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
};

type DocKind = 'pdf' | 'excel' | 'pod';

const BookingActivityComponent: React.FC<Props> = ({ booking }) => {
  const reason = rejectReasonOf(booking);
  const trip = (booking?.trip ?? null) as Record<string, unknown> | null;
  const tripKey = trip?.id ? String(trip.id) : '';
  const delivered = Boolean(trip?.deliveredAt) || trip?.status === 'DELIVERED';

  const steps = useMemo<TimelineStep[]>(
    () =>
      bookingLog(booking).map(entry => ({
        title: entry.label,
        detail: [stamp(entry.at), entry.note].filter(Boolean).join(' · '),
        state: 'done',
        icon: ICON_FOR[entry.stage] ?? 'check',
        ...(entry.tone === 'red'
          ? { badge: entry.stage === 'EMERGENCY' ? 'SOS' : 'REJECTED', tone: 'red' as const }
          : null),
      })),
    [booking],
  );

  const [busy, setBusy] = useState<DocKind | null>(null);
  const download = useCallback(
    async (kind: DocKind) => {
      if (!tripKey) {
        return;
      }
      setBusy(kind);
      try {
        await exportTripDocumentByRef(tripKey, kind);
      } catch (failure) {
        Alert.alert(
          kind === 'pod' ? 'Could not open the proof of delivery' : 'Could not create the report',
          failure instanceof Error ? failure.message : 'Try again.',
        );
      } finally {
        setBusy(null);
      }
    },
    [tripKey],
  );

  return (
    <View style={styles.wrap}>
      {reason ? (
        <Card padding={12} style={styles.rejected}>
          <View style={styles.rejectedHead}>
            <Icon name="x" size={14} color={palette.red} />
            <Text style={styles.rejectedTitle}>REJECTED — REASON SENT</Text>
          </View>
          <Text style={styles.rejectedText}>{reason}</Text>
        </Card>
      ) : null}

      {tripKey ? (
        <>
          <Text style={styles.section}>TRIP PAPERS</Text>
          <View style={styles.row}>
            <Button
              label="Report PDF"
              variant="outline"
              icon="file-text"
              iconSize={13}
              flex={1}
              padding={9}
              fontSize={10.5}
              gap={5}
              borderColor={palette.border}
              loading={busy === 'pdf'}
              disabled={busy !== null}
              onPress={() => download('pdf')}
              style={styles.rowGap}
            />
            <Button
              label="Excel"
              variant="outline"
              icon="download"
              iconSize={13}
              flex={1}
              padding={9}
              fontSize={10.5}
              gap={5}
              borderColor={palette.border}
              loading={busy === 'excel'}
              disabled={busy !== null}
              onPress={() => download('excel')}
              style={delivered ? styles.rowGap : null}
            />
            {delivered ? (
              <Button
                label="POD"
                variant="outline"
                icon="package-check"
                iconSize={13}
                flex={1}
                padding={9}
                fontSize={10.5}
                gap={5}
                borderColor={palette.border}
                loading={busy === 'pod'}
                disabled={busy !== null}
                onPress={() => download('pod')}
              />
            ) : null}
          </View>
        </>
      ) : null}

      {steps.length ? (
        <>
          <Text style={styles.section}>ACTIVITY</Text>
          <Card padding={14} marginBottom={0}>
            <StatusTimeline steps={steps} />
          </Card>
        </>
      ) : null}
    </View>
  );
};

export const BookingActivity = memo(BookingActivityComponent);
BookingActivity.displayName = 'BookingActivity';

const styles = StyleSheet.create({
  wrap: { marginTop: s(10) },
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginTop: s(4),
    marginBottom: s(8),
  },
  row: { flexDirection: 'row', marginBottom: s(12) },
  rowGap: { marginRight: s(6) },
  rejected: {
    backgroundColor: palette.redTint,
    borderColor: palette.redSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
  },
  rejectedHead: { flexDirection: 'row', alignItems: 'center' },
  rejectedTitle: {
    ...font(9, '800', { color: palette.redDark, letterSpacing: 0.8 }),
    marginLeft: s(6),
  },
  rejectedText: {
    ...font(11, '700', { color: palette.navy, lineHeight: 1.4 }),
    marginTop: s(6),
  },
});
