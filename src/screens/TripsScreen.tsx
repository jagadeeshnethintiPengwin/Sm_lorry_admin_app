import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Button,
  Card,
  Content,
  DateFilter,
  ALL_TIME,
  dateRangeParams,
  type DateRange,
  Icon,
  ListState,
  RouteView,
  Screen,
} from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { tripService } from '@services/fleet.service';
import type { AdminTrip } from '@services/fleet.service';
import { tripOpsService } from '@services/tripOps.service';
import { exportTripDocumentByRef } from '@services/tripReport.service';
import { shareCsv } from '@services/shareTable';
import { useServerPages } from '@hooks/useServerPages';
import { distanceOf, kmProgress } from '@utils/distance';
import { conditionLabel, ratingOf, reportsProblem } from '@utils/deliveryReport';
import { activeEmergency } from '@utils/tripAlerts';
import { TRIP_TABS, tripTabCounts, type TripTab } from '@utils/listPaging';
import { exportFileBase, tripsTable } from '@utils/listExports';
import {
  PROBLEM_MARK,
  listNeedsThread,
  problemMarkOf,
  type ProblemMark,
  type ReplyTone,
  type ReportThread,
} from '@utils/reportReplies';

/**
 * Screen 18 — Trips List.
 *
 *   search · All / Transit / Scheduled / Delivered / Cancelled tabs with the
 *   server's counts · trip cards with a status rail, the customer, the route,
 *   the driver and progress, and the report downloads · Load more
 *
 * The list is the server's, a page at a time. It used to read the newest
 * hundred trips once and sort them into tabs on the phone, so anything older
 * — most of a month's Delivered tab — could not be opened at all, and the
 * search only looked through what had happened to load. The status, the
 * date window and the search now go to the API, as on the web panel.
 */
type PillKind = Exclude<TripTab, 'all'> | 'awaiting';

type TripRow = {
  id: string;
  reference: string;
  customer: string;
  pickup: string;
  drop: string;
  rail: string;
  statusLabel: string;
  pillKind: PillKind;
  driverLine?: string;
  distance?: string;
  progress?: number;
  loadingNote?: string;
  started: string;
  rating: number | null;
  emergency: string | null;
  /** The customer has confirmed the delivery (in their app, or via the office). */
  customerConfirmed: boolean;
  problem: string | null;
  problemResolvedAt: string | null;
  needsThread: boolean;
};

/** How many trips one read brings — the API allows up to 100. */
const PAGE_SIZE = 20;

/** How many open problems the list reads the replies of, at most, per load. */
const MAX_THREAD_READS = 20;

/** How long typing rests before the search goes to the server. */
const SEARCH_SETTLE_MS = 400;

const STATUS_META: Record<string, { label: string; kind: PillKind; rail: string }> = {
  IN_TRANSIT: { label: 'IN TRANSIT', kind: 'transit', rail: palette.gold },
  SCHEDULED: { label: 'AT PICKUP', kind: 'scheduled', rail: palette.navy },
  DELIVERED: { label: 'DELIVERED', kind: 'delivered', rail: palette.green },
  CANCELLED: { label: 'CANCELLED', kind: 'cancelled', rail: palette.slate400 },
};

/*
 * Handed over, not yet closed: the trip stays IN_TRANSIT until the customer
 * confirms and the office approves, but it should not wear a pulsing "IN
 * TRANSIT" for a load that is already off the lorry.
 */
const AWAITING_META = {
  label: 'DELIVERED · AWAITING COMPLETION',
  kind: 'awaiting' as const,
  rail: palette.green,
};

const startedText = (iso: unknown): string => {
  const at = typeof iso === 'string' ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? `Started ${at.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
    : 'Not started';
};

function toRow(trip: AdminTrip): TripRow {
  const status = String(trip.status ?? '').toUpperCase();
  const booking = (trip.booking ?? {}) as {
    pickupPlace?: string;
    dropPlace?: string;
    material?: string;
    customer?: { company?: string; contactName?: string } | null;
  };
  const driver = trip.driver as { user?: { name?: string } } | null;
  const vehicle = trip.vehicle as { registration?: string } | null;
  const dist = distanceOf(trip);
  const hasPlan = dist.plannedKm !== null;
  const meta =
    status === 'IN_TRANSIT' && trip.deliveredAt
      ? AWAITING_META
      : (STATUS_META[status] ?? STATUS_META.SCHEDULED);
  const alarm = activeEmergency(trip.events);

  return {
    id: String(trip.id),
    reference: `#${trip.reference ?? ''}`,
    customer:
      booking.customer?.company || booking.customer?.contactName || 'Customer',
    pickup: String(booking.pickupPlace ?? '—'),
    drop: String(booking.dropPlace ?? '—'),
    rail: alarm ? palette.red : meta.rail,
    statusLabel: meta.label,
    pillKind: meta.kind,
    driverLine:
      [driver?.user?.name, vehicle?.registration].filter(Boolean).join(' · ') ||
      undefined,
    distance: hasPlan ? kmProgress(dist) : undefined,
    progress: hasPlan ? dist.percent : undefined,
    loadingNote: booking.material ? String(booking.material) : undefined,
    started: startedText(trip.startedAt),
    rating: ratingOf(trip.customerRating),
    emergency: alarm
      ? [alarm.label, alarm.note].filter(Boolean).join(' — ') || 'Emergency'
      : null,
    customerConfirmed: Boolean(trip.customerConfirmedAt),
    problem: reportsProblem(trip)
      ? (conditionLabel(trip.customerCondition) ?? 'Problem reported')
      : null,
    problemResolvedAt:
      typeof trip.customerReportResolvedAt === 'string'
        ? trip.customerReportResolvedAt
        : null,
    needsThread: listNeedsThread(
      reportsProblem(trip),
      trip.customerReportResolvedAt,
    ),
  };
}

export const TripsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<TripTab>('transit');
  const [range, setRange] = useState<DateRange>(ALL_TIME);

  // The server is asked once typing rests, not on every letter.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), SEARCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const status = TRIP_TABS.find(t => t.key === tab)?.status ?? null;
  const list = useServerPages<AdminTrip>(
    page =>
      tripOpsService.page({
        page,
        limit: PAGE_SIZE,
        status,
        search,
        ...dateRangeParams(range),
      }),
    [status, search, range.from, range.to],
  );

  const rows = useMemo(() => list.items.map(toRow), [list.items]);
  const counts = tripTabCounts(list.counts);

  /*
   * Whether the office has answered each open problem on screen — a row
   * carries whether its problem is resolved, not whether anyone replied,
   * which lives in the trip's thread. Problems are rare, so each open one
   * showing is read (capped) and read again with the list.
   */
  const [threads, setThreads] = useState<Record<string, ReportThread>>({});
  const threadKey = useMemo(
    () =>
      rows
        .filter(row => row.needsThread)
        .slice(0, MAX_THREAD_READS)
        .map(row => row.id)
        .join(','),
    [rows],
  );
  useEffect(() => {
    const ids = threadKey ? threadKey.split(',') : [];
    if (!ids.length) {
      return;
    }
    let active = true;
    Promise.all(
      ids.map(id =>
        tripService
          .reportThread(id)
          .then(thread => [id, thread] as const)
          .catch(() => null),
      ),
    ).then(pairs => {
      if (!active) {
        return;
      }
      setThreads(prev => {
        const next = { ...prev };
        for (const pair of pairs) {
          if (pair) {
            next[pair[0]] = pair[1];
          }
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [threadKey, list.items]);

  const markOf = (row: TripRow): ProblemMark | null =>
    problemMarkOf({
      problem: row.problem !== null,
      resolvedAt: row.problemResolvedAt,
      thread: row.needsThread ? threads[row.id] : null,
    });

  const openTrip = useCallback(
    (id: string) => navigation.navigate('TripDetails', { tripId: id }),
    [navigation],
  );

  /** `<tripId>:<format>` while a row's report is being built, for its spinner. */
  const [downloading, setDownloading] = useState<string | null>(null);
  const download = useCallback(async (id: string, format: 'excel' | 'pdf') => {
    setDownloading(`${id}:${format}`);
    try {
      await exportTripDocumentByRef(id, format);
    } catch (failure) {
      Alert.alert(
        'Could not create the report',
        failure instanceof Error ? failure.message : 'Try again.',
      );
    } finally {
      setDownloading(null);
    }
  }, []);

  const [exporting, setExporting] = useState(false);
  const exportList = useCallback(async () => {
    setExporting(true);
    try {
      await shareCsv(exportFileBase('trips'), tripsTable(list.items));
    } catch (failure) {
      Alert.alert(
        'Could not export',
        failure instanceof Error ? failure.message : 'Try again.',
      );
    } finally {
      setExporting(false);
    }
  }, [list.items]);

  const tabTitle = TRIP_TABS.find(t => t.key === tab)?.label ?? 'All';

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Trips"
        subtitle={`${counts.transit} in transit · ${counts.all} total`}
        showBack
        onBackPress={navigation.goBack}
        rightIcon="plus"
        onRightPress={() => navigation.navigate('NewTrip')}
        rightAccessibilityLabel="New trip"
      />

      <View style={styles.searchWrap}>
        <View style={styles.search}>
          <Icon name="search" size={16} color={palette.slate400} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Trip ID or customer…"
            placeholderTextColor={palette.slate400}
            style={styles.searchInput}
            accessibilityLabel="Search trips by trip ID or customer"
            autoCorrect={false}
            returnKeyType="search"
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear the search"
            >
              <Icon name="x" size={14} color={palette.slate400} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.tabs}>
        {TRIP_TABS.map((t, index) => {
          const on = tab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${t.label}, ${counts[t.key]} trips`}
              style={[
                styles.tab,
                index < TRIP_TABS.length - 1 && styles.tabGap,
                on && styles.tabOn,
              ]}
            >
              <Text style={on ? styles.tabTextOn : styles.tabText} numberOfLines={1}>
                {t.label}
              </Text>
              <Text style={on ? styles.tabCountOn : styles.tabCount}>
                {counts[t.key]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <DateFilter range={range} onChange={setRange} label="Trip date" />

      <Content
        padding={12}
        contentStyle={styles.contentTop}
        safeBottom
        refreshControl={
          <RefreshControl
            refreshing={list.refreshing}
            onRefresh={list.refresh}
            tintColor={palette.navy}
          />
        }
      >
        <View style={styles.listHead}>
          <Text style={styles.listTitle}>
            {tabTitle} · {list.total} {list.total === 1 ? 'trip' : 'trips'}
          </Text>
          <Pressable
            onPress={exportList}
            disabled={exporting || rows.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Export the trips shown as a CSV file"
            hitSlop={6}
            style={({ pressed }) => [
              styles.exportChip,
              (exporting || rows.length === 0) && styles.dim,
              pressed && styles.pressed,
            ]}
          >
            <Icon name="download" size={11} color={palette.navy} />
            <Text style={styles.exportText}>
              {exporting ? 'Preparing…' : 'Export CSV'}
            </Text>
          </Pressable>
        </View>

        <ListState
          loading={list.loading}
          error={rows.length ? null : list.error}
          empty={!list.loading && !list.error && rows.length === 0}
          what="trips"
          emptyIcon="package-search"
          emptyHint={
            search ? 'No trip ID or customer matches that search.' : undefined
          }
          onRetry={list.refresh}
        />

        {rows.map(trip => {
          const mark = markOf(trip);
          const markTone = mark ? MARK_TONE[PROBLEM_MARK[mark].tone] : null;
          return (
            <Card
              key={trip.id}
              padding={11}
              onPress={() => openTrip(trip.id)}
              accessibilityLabel={`${trip.reference}, ${trip.customer}, ${trip.statusLabel}${
                trip.emergency ? ', emergency raised by the driver' : ''
              }${trip.customerConfirmed ? ', confirmed by customer' : ''}${
                trip.problem ? `, customer reported a problem: ${trip.problem}` : ''
              }`}
              accentColor={trip.rail}
              accentWidth={3}
            >
              <View style={styles.head}>
                <View style={styles.headLeft}>
                  <Text style={styles.reference}>{trip.reference}</Text>
                  {/* The driver's road-side alarm, while it is still the last
                      thing on the trip — it clears itself once reassigned. */}
                  {trip.emergency ? (
                    <View style={styles.sos}>
                      <BlinkDot color={palette.white} size={4} style={styles.pillDot} />
                      <Text style={styles.sosText}>EMERGENCY</Text>
                    </View>
                  ) : null}
                  {/* Red while it waits on the office, amber once replied,
                      green once resolved. Only the customer reports one, so
                      it also means they confirmed. */}
                  {mark && markTone ? (
                    <View
                      style={[
                        styles.problemMark,
                        { backgroundColor: markTone.bg, borderColor: markTone.border },
                      ]}
                    >
                      <Icon
                        name={mark === 'resolved' ? 'check-circle-2' : 'alert-triangle'}
                        size={8}
                        color={markTone.text}
                        strokeWidth={2.6}
                      />
                      <Text
                        style={[styles.problemMarkText, { color: markTone.text }]}
                        numberOfLines={1}
                      >
                        {PROBLEM_MARK[mark].short}
                      </Text>
                    </View>
                  ) : trip.customerConfirmed ? (
                    <Text style={styles.custMark}>✓ CUSTOMER</Text>
                  ) : null}
                  {trip.rating !== null ? (
                    <View style={styles.rating}>
                      <Icon name="star" size={9} color={palette.gold} />
                      <Text style={styles.ratingText}>{trip.rating}/5</Text>
                    </View>
                  ) : null}
                </View>
                <View style={[styles.pill, PILL_STYLE[trip.pillKind]]}>
                  {trip.pillKind === 'transit' ? (
                    <BlinkDot color={palette.gold} size={4} style={styles.pillDot} />
                  ) : null}
                  <Text style={[styles.pillText, PILL_TEXT_STYLE[trip.pillKind]]}>
                    {trip.statusLabel}
                  </Text>
                </View>
              </View>

              <View style={styles.customerRow}>
                <Text style={styles.customer} numberOfLines={1}>
                  {trip.customer}
                </Text>
                <Text style={styles.started}>{trip.started}</Text>
              </View>

              {trip.emergency ? (
                <Text style={styles.sosNote} numberOfLines={2}>
                  {trip.emergency}
                </Text>
              ) : null}

              <RouteView
                pickup={trip.pickup}
                drop={trip.drop}
                pickupLabel="Pickup"
                dropLabel="Drop"
                style={styles.route}
              />

              {trip.progress !== undefined ? (
                <View>
                  <View style={styles.progressHead}>
                    <Text style={styles.driverLine} numberOfLines={1}>
                      {trip.driverLine}
                    </Text>
                    <Text style={styles.distance}>
                      {trip.distance} · {trip.progress}%
                    </Text>
                  </View>
                  <View style={styles.track}>
                    <LinearGradient
                      colors={[palette.gold, palette.red]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.fill, { width: `${trip.progress}%` }]}
                    />
                  </View>
                </View>
              ) : (
                <Text style={styles.loadingNote}>
                  {[trip.driverLine, trip.loadingNote].filter(Boolean).join(' · ')}
                </Text>
              )}

              {/* The trip's full report straight from the list — no need to
                  open it first, as on the web panel's rows. */}
              <View style={styles.downloads}>
                <DownloadChip
                  label="Excel"
                  busy={downloading === `${trip.id}:excel`}
                  disabled={downloading !== null}
                  onPress={() => download(trip.id, 'excel')}
                  accessibilityLabel={`Download ${trip.reference} report as Excel`}
                />
                <DownloadChip
                  label="PDF"
                  busy={downloading === `${trip.id}:pdf`}
                  disabled={downloading !== null}
                  onPress={() => download(trip.id, 'pdf')}
                  accessibilityLabel={`Download ${trip.reference} report as PDF`}
                  last
                />
              </View>
            </Card>
          );
        })}

        {list.hasMore && rows.length ? (
          <Button
            label={
              list.loadingMore
                ? 'Loading…'
                : `Load more · ${rows.length} of ${list.total}`
            }
            variant="outline"
            icon="chevron-down"
            iconSize={13}
            padding={10}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            loading={list.loadingMore}
            disabled={list.loadingMore}
            onPress={list.loadMore}
          />
        ) : null}
        {list.error && rows.length ? (
          <Text style={styles.moreError}>{list.error}</Text>
        ) : null}
      </Content>
    </Screen>
  );
};

/** One compact download button on a trip card. */
const DownloadChip: React.FC<{
  label: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  last?: boolean;
}> = ({ label, busy, disabled, onPress, accessibilityLabel, last }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ busy, disabled }}
    style={({ pressed }) => [
      styles.dlChip,
      !last && styles.dlChipGap,
      disabled && !busy && styles.dim,
      pressed && styles.pressed,
    ]}
  >
    {busy ? (
      <ActivityIndicator size="small" color={palette.navy} />
    ) : (
      <Icon name={label === 'PDF' ? 'file-text' : 'download'} size={11} color={palette.navy} />
    )}
    <Text style={styles.dlText}>{label}</Text>
  </Pressable>
);

const styles = StyleSheet.create({
  searchWrap: {
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    backgroundColor: palette.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.screenBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.lg,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    marginLeft: s(8),
    marginRight: s(6),
    ...font(11, '600', { color: palette.navy }),
  },

  tabs: {
    flexDirection: 'row',
    backgroundColor: palette.navyTint,
    marginTop: s(12),
    marginHorizontal: s(12),
    borderRadius: radius.lg,
    padding: s(3),
  },
  tab: {
    flex: 1,
    paddingVertical: s(5),
    paddingHorizontal: s(2),
    borderRadius: radius.md,
    alignItems: 'center',
  },
  tabGap: { marginRight: s(2) },
  tabOn: { backgroundColor: palette.navy },
  tabText: font(8, '700', { color: palette.slate500 }),
  tabTextOn: font(8, '800', { color: palette.white }),
  tabCount: { ...font(9, '800', { color: palette.navy }), marginTop: s(1) },
  tabCountOn: { ...font(9, '800', { color: palette.gold }), marginTop: s(1) },

  contentTop: { paddingTop: s(10) },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(8),
  },
  listTitle: font(10, '800', { color: palette.navy }),
  exportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  exportText: { ...font(9, '800', { color: palette.navy }), marginLeft: s(4) },
  dim: { opacity: 0.45 },
  pressed: { opacity: 0.7 },

  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(4),
  },
  headLeft: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, flexWrap: 'wrap' },
  reference: font(10, '800', { color: palette.red }),
  custMark: {
    ...font(8, '800', { color: palette.green, letterSpacing: 0.4 }),
    marginLeft: s(6),
  },
  sos: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingVertical: s(1.5),
    paddingHorizontal: s(5),
    borderRadius: radius.sm,
    backgroundColor: palette.red,
  },
  sosText: font(7.5, '800', { color: palette.white, letterSpacing: 0.5 }),
  sosNote: {
    ...font(9, '700', { color: palette.redDark, lineHeight: 1.35 }),
    marginBottom: s(6),
    paddingVertical: s(5),
    paddingHorizontal: s(8),
    borderRadius: radius.sm,
    backgroundColor: palette.redTint,
  },
  problemMark: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingVertical: s(1.5),
    paddingHorizontal: s(5),
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  problemMarkText: {
    ...font(7.5, '800', { color: palette.redDark, letterSpacing: 0.4 }),
    marginLeft: s(3),
  },
  rating: { flexDirection: 'row', alignItems: 'center', marginLeft: s(6) },
  ratingText: { ...font(8, '800', { color: palette.goldText }), marginLeft: s(2) },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
    marginLeft: s(6),
  },
  pillDot: { marginRight: s(3) },
  pillTransit: { backgroundColor: palette.navyTint },
  pillScheduled: { backgroundColor: palette.redSoft },
  pillDelivered: { backgroundColor: 'rgba(22,163,74,0.14)' },
  pillAwaiting: { backgroundColor: palette.goldTint },
  pillCancelled: { backgroundColor: palette.gray200 },
  pillText: font(8, '800', {}),
  pillTextTransit: { color: palette.navy },
  pillTextScheduled: { color: palette.redDark },
  pillTextDelivered: { color: palette.green },
  pillTextAwaiting: { color: palette.goldText },
  pillTextCancelled: { color: palette.slate700 },

  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(6),
  },
  customer: { ...font(10.5, '800', { color: palette.navy }), flexShrink: 1, marginRight: s(8) },
  started: font(8.5, '700', { color: palette.slate500 }),

  route: { marginBottom: s(6) },

  progressHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(3),
  },
  driverLine: { ...font(8, '700', { color: palette.slate500 }), flexShrink: 1 },
  distance: { ...font(8, '700', { color: palette.gold }), marginLeft: s(6) },
  track: {
    height: s(4),
    backgroundColor: palette.border,
    borderRadius: radius.xxs,
    overflow: 'hidden',
    marginBottom: s(5),
  },
  fill: { height: '100%', borderRadius: radius.xxs },

  loadingNote: {
    ...font(9, '800', { color: palette.red }),
    paddingTop: s(6),
    borderTopWidth: s(1),
    borderTopColor: palette.redSoft,
    borderStyle: 'dashed',
  },

  downloads: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: s(6),
    paddingTop: s(6),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  dlChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  dlChipGap: { marginRight: s(6) },
  dlText: { ...font(8.5, '800', { color: palette.navy }), marginLeft: s(4) },
  moreError: {
    ...font(9, '700', { color: palette.red }),
    textAlign: 'center',
    marginTop: s(8),
  },
});

/** The problem mark's colours: red waiting on the office, amber replied, green resolved. */
const MARK_TONE: Record<ReplyTone, { bg: string; border: string; text: string }> = {
  bad: { bg: palette.redTint, border: palette.redSoft, text: palette.redDark },
  warn: { bg: palette.goldTint, border: palette.goldSoft, text: palette.goldText },
  good: {
    bg: palette.greenTint,
    border: 'rgba(22,163,74,0.28)',
    text: palette.green,
  },
  neutral: { bg: palette.surfaceAlt, border: palette.border, text: palette.slate500 },
};

const PILL_STYLE: Record<PillKind, object> = {
  transit: styles.pillTransit,
  scheduled: styles.pillScheduled,
  delivered: styles.pillDelivered,
  awaiting: styles.pillAwaiting,
  cancelled: styles.pillCancelled,
};

const PILL_TEXT_STYLE: Record<PillKind, object> = {
  transit: styles.pillTextTransit,
  scheduled: styles.pillTextScheduled,
  delivered: styles.pillTextDelivered,
  awaiting: styles.pillTextAwaiting,
  cancelled: styles.pillTextCancelled,
};
