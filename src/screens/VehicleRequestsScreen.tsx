import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  vehicleRequestService,
  type AdminVehicleRequest,
} from '@services/fleet.service';
import { allVehicleRequests } from '@services/fleetRecords.service';
import { useApi } from '@hooks/useApi';

import {
  AppHeader,
  Card,
  Content,
  Icon,
  ListState,
  Screen,
  Toast,
} from '@components/index';
import { AnswerRequestSheet } from '@components/fleet/AnswerRequestSheet';
import { FilterChips, type FilterChip } from '@components/fleet/FilterChips';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import {
  REQUEST_STATUSES,
  canAnswer,
  companyBadge,
  requestCounts,
  statusLabel,
  type RequestAnswer,
} from '@utils/vehicleRequests';

/**
 * Vehicle Requests — the customer app's "Request a Vehicle" queue.
 *
 *   Open / Quoted / Confirmed / Closed / Cancelled / All, each with its count ·
 *   request cards (customer, lorry and load, route, when it is needed, the
 *   latest note, the booking it became) · "Answer" on any request still open
 *   to one
 *
 * A customer files one of these when the lorry they need is not in the
 * catalogue. The app could read the queue but never answer it; the Answer
 * sheet is the web panel's dialog — quote, confirm, close or cancel, with the
 * note the customer reads — and the customer is notified on send.
 *
 * The whole queue is read in one request, as the panel reads it, so every tab
 * carries its own count; asking the server for one status would count only
 * that status.
 */

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Tab = (typeof REQUEST_STATUSES)[number] | 'ALL';

/** `21 Sep, 5:30 PM` — the app's stamp for a moment in time. */
function stamp(iso?: string | null): string {
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      });
}

const TONE: Record<string, { bg: string; fg: string }> = {
  OPEN: { bg: '#fef3c7', fg: '#92400e' },
  QUOTED: { bg: '#e0e7ff', fg: '#3730a3' },
  CONFIRMED: { bg: '#dcfce7', fg: '#166534' },
  CLOSED: { bg: '#f1f5f9', fg: '#475569' },
  CANCELLED: { bg: '#fee2e2', fg: '#991b1b' },
};

export const VehicleRequestsScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const [tab, setTab] = useState<Tab>('OPEN');

  const { data, loading, refreshing, error, refetch } = useApi(
    () => allVehicleRequests(),
    [],
    { cacheKey: 'vehicle-requests' },
  );
  const items = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => requestCounts(items, data?.counts), [items, data?.counts]);
  const rows = useMemo(
    () => (tab === 'ALL' ? items : items.filter(r => String(r.status).toUpperCase() === tab)),
    [items, tab],
  );

  const chips = useMemo<Array<FilterChip<Tab>>>(
    () => [
      ...REQUEST_STATUSES.map(status => ({
        key: status as Tab,
        label: statusLabel(status),
        count: Number(counts[status] ?? 0),
      })),
      { key: 'ALL', label: 'All', count: items.length },
    ],
    [counts, items.length],
  );

  const [answering, setAnswering] = useState<AdminVehicleRequest | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const submitAnswer = useCallback(
    async (body: { status: RequestAnswer; note?: string }) => {
      if (!answering) {
        return;
      }
      await vehicleRequestService.setStatus(answering.id, body.status, body.note);
      setToast(`Marked ${statusLabel(body.status).toLowerCase()} — the customer is notified.`);
      refetch();
    },
    [answering, refetch],
  );

  return (
    <Screen>
      <AppHeader title="Vehicle Requests" subtitle="Customer asks for a lorry" />
      <FilterChips chips={chips} value={tab} onChange={setTab} label="Request status" />
      <Content
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} />}
      >
        <ListState
          loading={loading}
          error={error}
          empty={!loading && !error && rows.length === 0}
          what="vehicle requests"
          emptyIcon="package-search"
          emptyHint={
            tab === 'OPEN'
              ? 'Nothing waiting — requests a customer files from their app land here.'
              : 'No requests in this state.'
          }
          onRetry={refetch}
        />

        {rows.map(r => {
          const tone = TONE[String(r.status).toUpperCase()] ?? TONE.CLOSED;
          const open = canAnswer(r.status);
          const badge = companyBadge(r);
          return (
            <Card
              key={r.id}
              style={styles.card}
              onPress={() => navigation.navigate('VehicleRequestDetails', { requestId: r.id })}
              accessibilityLabel={`${r.company ?? r.contactName ?? 'Customer'}, ${r.vehicleType}, ${r.status}${badge ? `, ${badge}` : ''}`}
            >
              <View style={styles.top}>
                <Text style={styles.company} numberOfLines={1}>
                  {r.company ?? r.contactName ?? 'Customer'}
                </Text>
                <View style={[styles.pill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.pillText, { color: tone.fg }]}>{r.status}</Text>
                </View>
              </View>

              {/* Filed for a company — whose load it is, at a glance. */}
              {badge ? (
                <View style={styles.companyBadge}>
                  <Icon name="building-2" size={10} color={palette.goldText} />
                  <Text style={styles.companyBadgeText} numberOfLines={1}>
                    {badge}
                  </Text>
                </View>
              ) : null}

              <View style={styles.row}>
                <Icon name="truck" size={13} color={palette.slate500} />
                <Text style={styles.rowText} numberOfLines={1}>
                  {r.vehicleType}
                  {r.material ? ` · ${r.material}` : ''}
                  {r.weightTons != null ? ` · ${r.weightTons} Ton` : ''}
                </Text>
              </View>

              <View style={styles.row}>
                <Icon name="map-pin" size={13} color={palette.slate500} />
                <Text style={styles.rowText} numberOfLines={2}>
                  {r.pickupPlace} → {r.dropPlace}
                </Text>
              </View>

              {r.note ? (
                <View style={styles.note}>
                  <Text style={styles.noteText} numberOfLines={3}>
                    {r.note}
                  </Text>
                </View>
              ) : null}

              {/* A confirmed request became a booking — say which, and go to it. */}
              {r.bookingReference && r.bookingId ? (
                <Pressable
                  onPress={() =>
                    navigation.navigate('BookingReview', { bookingId: String(r.bookingId) })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Open booking ${r.bookingReference}`}
                  style={({ pressed }) => [styles.booked, pressed && styles.pressed]}
                >
                  <Icon name="check-circle-2" size={12} color="#166534" />
                  <Text style={styles.bookedText}>
                    Booked as #{r.bookingReference} — open the booking
                  </Text>
                </Pressable>
              ) : null}

              <View style={styles.foot}>
                <Text style={styles.footText}>
                  {r.neededAt ? `Needed ${stamp(r.neededAt)}` : `Raised ${stamp(r.createdAt)}`}
                </Text>
                {open ? (
                  <Pressable
                    onPress={() => setAnswering(r)}
                    accessibilityRole="button"
                    accessibilityLabel="Answer this request"
                    hitSlop={s(6)}
                    style={({ pressed }) => [styles.answer, pressed && styles.pressed]}
                  >
                    <Icon name="send" size={11} color={palette.navy} />
                    <Text style={styles.answerText}>Answer</Text>
                  </Pressable>
                ) : (
                  <View style={styles.view}>
                    <Text style={styles.viewText}>View details</Text>
                    <Icon name="chevron-right" size={13} color={palette.navy} />
                  </View>
                )}
              </View>
            </Card>
          );
        })}
      </Content>

      <Toast message={toast} onHide={() => setToast(null)} />

      {answering ? (
        <AnswerRequestSheet
          status={answering.status}
          bookingId={answering.bookingId}
          note={answering.note}
          subject={answering.company ?? answering.contactName ?? answering.vehicleType}
          onClose={() => setAnswering(null)}
          onSubmit={submitAnswer}
        />
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
  card: { marginBottom: s(10) },
  pressed: { opacity: 0.75 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(6),
  },
  company: { flex: 1, minWidth: 0, ...font(12, '800', { color: palette.navy }) },
  // Held off a long company name, and never squeezed by it.
  pill: {
    flexShrink: 0,
    marginLeft: s(8),
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: radius.pill,
  },
  pillText: font(9, '800'),
  companyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginBottom: s(4),
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.pill,
    backgroundColor: palette.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gold,
  },
  companyBadgeText: {
    flexShrink: 1,
    marginLeft: s(4),
    ...font(9, '800', { color: palette.goldText }),
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(3) },
  rowText: {
    flex: 1,
    marginLeft: s(6),
    ...font(11, '600', { color: palette.navy }),
  },
  note: {
    marginTop: s(7),
    paddingVertical: s(6),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
    backgroundColor: palette.surfaceAlt,
  },
  noteText: font(9.5, '500', { color: palette.navy, lineHeight: 1.4 }),
  booked: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(7),
    paddingVertical: s(6),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
    backgroundColor: '#dcfce7',
  },
  bookedText: { flexShrink: 1, marginLeft: s(5), ...font(9, '800', { color: '#166534' }) },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(8),
    borderTopWidth: 1,
    borderTopColor: palette.border,
    paddingTop: s(7),
  },
  footText: font(9, '700', { color: palette.slate500 }),
  answer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    borderRadius: radius.pill,
    backgroundColor: palette.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gold,
  },
  answerText: { marginLeft: s(4), ...font(9.5, '800', { color: palette.navy }) },
  view: { flexDirection: 'row', alignItems: 'center' },
  viewText: {
    marginRight: s(2),
    ...font(9, '800', { color: palette.navy }),
  },
});
