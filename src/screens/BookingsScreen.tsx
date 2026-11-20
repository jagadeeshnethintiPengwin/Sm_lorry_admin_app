import React, { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { CommonActions, useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Button,
  DateFilter,
  ALL_TIME,
  bookedForOf,
  dateRangeParams,
  type DateRange,
  HighlightText,
  Icon,
  ListSearchBar,
  RouteView,
  Screen,
  Toast,
  TrackChip,
} from '@components/index';
import { RejectBookingSheet } from '@components/bookings/RejectBookingSheet';
import type { AdminBooking } from '@services/fleet.service';
import { bookingsOpsService } from '@services/bookings.service';
import { shareCsv } from '@services/shareTable';
import { useServerPages } from '@hooks/useServerPages';
import { useListSearch } from '@hooks/useListSearch';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { RootStackParamList, TabParamList } from '@navigation/types';
import { distanceOf, formatPlanned, type DistanceSource } from '@utils/distance';
import {
  BOOKING_TABS,
  bookingTabCounts,
  bookingTabOf,
  collectAllPages,
  type BookingTab,
} from '@utils/listPaging';
import { bookingsTable, exportFileBase } from '@utils/listExports';
import { SEARCH_HINT, bookingTrackId, noMatchTitle } from '@utils/searchMatch';

/** How many bookings one read brings — the API allows up to 100. */
const PAGE_SIZE = 20;

/**
 * Screen 16 — Bookings List.
 *
 *   search · All / Pending / Approved / Completed / Cancelled / Rejected tabs,
 *   each with the server's count ·
 *   pending cards on a `linear-gradient(180deg,#fffdf7,#fff 60%)` wash with a
 *   gold border, PENDING pill, customer row, route rail, dashed meta strip,
 *   and — on the newest pending card — Reject (asked, with a reason) /
 *   Review & Assign · Load more
 */
type Tab = Exclude<BookingTab, 'all'>;

type BookingRow = {
  id: string;
  reference: string;
  customer: string;
  /** The company it was booked on behalf of, or blank for the customer's own. */
  forCompany: string;
  initials: string;
  tileBg: string;
  tileColor: string;
  pickup: string;
  drop: string;
  meta: string;
  age: string;
  status: Tab;
  /** Only the newest pending booking carries the inline actions. */
  actions?: boolean;
  /**
   * "Trip #SMT181 · AP 31 TE 6165 · Ramesh" once a lorry is on it — so a
   * search that matched the vehicle or the driver shows where it matched.
   */
  tripLine?: string;
  /** The plate on its trip, to name the lorry for "Track …". */
  registration: string;
  /** The trip a Track opens, while it is live. */
  trackId: string | null;
};

/** The trip a booking-list item carries, once one has been assigned. */
type BookingTrip = {
  id?: unknown;
  status?: unknown;
  reference?: string | null;
  vehicle?: { registration?: string | null } | null;
  driver?: { user?: { name?: string | null } | null } | null;
};

/** The tile accent cycles, so a list of rows is scannable. */
const TILE = [
  { tileBg: palette.navyTint, tileColor: palette.navy },
  { tileBg: palette.goldTint, tileColor: palette.gold },
  { tileBg: palette.redTint, tileColor: palette.red },
];

const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map(part => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** `2 min ago` / `18 min ago` / `3 days ago`. */
function ageOf(iso?: string): string {
  const at = iso ? new Date(iso).getTime() : NaN;
  // An unreadable date says nothing rather than "NaN days ago".
  if (!Number.isFinite(at)) {
    return '';
  }
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function whenOf(iso?: string): string {
  const at = iso ? new Date(iso) : null;
  // Never "Invalid Date" in the meta line.
  if (!at || Number.isNaN(at.getTime())) {
    return '';
  }
  return at.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * One API booking, as this list draws it.
 *
 * The screen carried three literal rows — Sri Sai Traders, Krishna Industries,
 * Anand Logistics — and tab counts of 7/12/3. So the panel showed the same
 * three bookings to every owner, the counts never agreed with them, and the
 * approve and reject buttons acted on ids that did not exist.
 */
function toRow(
  booking: AdminBooking,
  index: number,
  newestPendingId: string | null,
  status: Tab,
): BookingRow {
  const company = String(booking.customer?.company ?? 'Customer');
  const contact = booking.customer?.contactName;
  const forCompany = String(bookedForOf(booking)?.companyName ?? '').trim();
  /*
   * The road distance is measured when the booking is approved and kept on its
   * trip; the booking's own `distanceKm` is never filled in. A pending booking
   * leaves it out of the line rather than showing a figure it does not have.
   */
  const planned = distanceOf(booking.trip as DistanceSource | null | undefined);
  const trip = (booking.trip ?? null) as BookingTrip | null;
  const registration = String(trip?.vehicle?.registration ?? '').trim();

  return {
    id: booking.id,
    reference: `#${booking.reference ?? ''}`,
    customer: [company, contact].filter(Boolean).join(' · '),
    forCompany,
    initials: initialsOf(company),
    ...TILE[index % TILE.length],
    pickup: String(booking.pickupPlace ?? '—'),
    drop: String(booking.dropPlace ?? '—'),
    meta: [
      booking.vehicleType,
      planned.plannedKm !== null ? formatPlanned(planned) : null,
      whenOf(booking.pickupAt as string | undefined),
    ]
      .filter(Boolean)
      .join(' · '),
    age: ageOf(booking.createdAt as string | undefined),
    status,
    // Inline approve/reject on the newest pending one, as the design has it.
    actions: booking.id === newestPendingId,
    tripLine: trip
      ? [
          trip.reference ? `Trip #${trip.reference}` : 'Trip',
          registration,
          trip.driver?.user?.name,
        ]
          .filter(Boolean)
          .join(' · ')
      : undefined,
    registration,
    trackId: bookingTrackId({ trip }),
  };
}

/**
 * One booking card, memoised.
 *
 * The list card is heavy — nested gradients, a route diagram, and query
 * highlighting that runs a regex per field. Rendered inline, it was rebuilt for
 * every one of the screen's state changes (a reject dialog opening, an export
 * starting, a notice showing), re-rendering every card on screen each time and
 * making the list feel slow. As its own `memo`, a card re-renders only when its
 * own booking or the search term changes; unrelated screen state no longer
 * touches it. The callbacks it takes are stable (`useCallback` in the screen),
 * so they do not defeat the memo.
 */
type BookingCardProps = {
  booking: BookingRow;
  term: string;
  onReview: (id: string) => void;
  onTrack: (tripId: string) => void;
  onReject: (row: BookingRow) => void;
};

const BookingCard = React.memo<BookingCardProps>(function BookingCard({
  booking,
  term,
  onReview,
  onTrack,
  onReject,
}) {
  const pill = STATUS_PILL[booking.status];
  const trackId = booking.trackId;
  return (
    <Pressable
      onPress={() => onReview(booking.id)}
      accessibilityRole="button"
      accessibilityLabel={`${booking.reference}, ${booking.customer}${
        booking.forCompany ? `, for ${booking.forCompany}` : ''
      }, ${booking.status}`}
      style={({ pressed }) => [pressed && styles.pressed]}
    >
      <LinearGradient
        colors={['#fffdf7', palette.white]}
        locations={[0, 0.6]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.card}
      >
        <View style={styles.head}>
          <HighlightText
            text={booking.reference}
            query={term}
            style={styles.reference}
          />
          <View style={styles.headRight}>
            {/* One tap to the lorry on the map, while its trip is live. */}
            {trackId ? (
              <TrackChip
                onPress={() => onTrack(trackId)}
                accessibilityLabel={`Track ${booking.registration || booking.reference} live`}
                style={styles.trackChip}
              />
            ) : null}
            <View style={[styles.pill, { backgroundColor: pill.bg }]}>
              {booking.status === 'pending' ? (
                <BlinkDot color={palette.gold} size={4} />
              ) : null}
              <Text style={[styles.pillText, { color: pill.text }]}>
                {booking.status.toUpperCase()}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.customerRow}>
          <View style={[styles.tile, { backgroundColor: booking.tileBg }]}>
            <Text style={[styles.tileText, { color: booking.tileColor }]}>
              {booking.initials}
            </Text>
          </View>
          <Text style={styles.customer}>
            <HighlightText text={booking.customer} query={term} />
            {booking.forCompany ? (
              <HighlightText
                text={` · for ${booking.forCompany}`}
                query={term}
                style={styles.forCompany}
              />
            ) : null}
          </Text>
        </View>

        {booking.tripLine ? (
          <View style={styles.tripRow}>
            <Icon name="truck" size={11} color={palette.navy} />
            <HighlightText
              text={booking.tripLine}
              query={term}
              style={styles.tripLine}
              numberOfLines={1}
            />
          </View>
        ) : null}

        <RouteView
          pickup={booking.pickup}
          drop={booking.drop}
          pickupLabel="Pickup"
          dropLabel="Drop"
          style={styles.route}
        />

        <View style={styles.metaStrip}>
          <Text style={[styles.meta, styles.metaLead]}>{booking.meta}</Text>
          <Text style={styles.meta}>{booking.age}</Text>
        </View>

        {booking.actions ? (
          <View style={styles.actions}>
            {/* Asks first, with the reason the customer is sent. */}
            <Pressable
              onPress={() => onReject(booking)}
              accessibilityRole="button"
              accessibilityLabel={`Reject ${booking.reference}`}
              style={({ pressed }) => [styles.reject, pressed && styles.pressed]}
            >
              <Icon name="x" size={12} color={palette.red} />
              <Text style={styles.rejectText}>Reject</Text>
            </Pressable>

            <Pressable
              onPress={() => onReview(booking.id)}
              accessibilityRole="button"
              accessibilityLabel={`Review and assign ${booking.reference}`}
              style={({ pressed }) => [
                styles.reviewWrap,
                pressed && styles.pressed,
              ]}
            >
              <LinearGradient
                colors={[palette.gold, palette.goldDark]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.review}
              >
                <Icon name="check" size={12} color={palette.navy} />
                <Text style={styles.reviewText}>Review &amp; Assign</Text>
              </LinearGradient>
            </Pressable>
          </View>
        ) : null}
      </LinearGradient>
    </Pressable>
  );
});

export const BookingsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<TabParamList, 'Bookings'>>();
  const insets = useSafeAreaInsets();

  const [tab, setTab] = useState<BookingTab>('pending');

  /*
   * Arriving with a bucket named shows that bucket.
   *
   * Approving moves a booking out of Pending, so returning to Pending showed
   * an operator the absence of what they had just done. The review screen now
   * says where the outcome landed and the list opens there.
   */
  const requestedTab = route.params?.tab;
  const routeKey = route.key;
  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab);
      /*
       * Taken off the route once applied. A tab screen stays mounted, so the
       * param outlived the visit: after the operator moved to another bucket,
       * the next "open on Pending" carried the same value, the effect did not
       * fire, and the list stayed where it had been left.
       */
      navigation.dispatch({
        ...CommonActions.setParams({ tab: undefined }),
        source: routeKey,
      });
    }
  }, [requestedTab, navigation, routeKey]);
  const [range, setRange] = useState<DateRange>(ALL_TIME);
  const { query, setQuery, term, settling } = useListSearch();

  /*
   * A search looks across every status, as on the web panel: the moment a
   * term goes out the list moves to All, and clearing it puts back the tab
   * it came from. A tab picked while searching still narrows. Adjusted while
   * rendering, not in an effect, so the term and the status reach the server
   * as one request rather than one for each.
   */
  const [searchedTerm, setSearchedTerm] = useState(term);
  const [tabBeforeSearch, setTabBeforeSearch] = useState<BookingTab | null>(null);
  if (term !== searchedTerm) {
    setSearchedTerm(term);
    if (term && !searchedTerm) {
      setTabBeforeSearch(tab);
      setTab('all');
    } else if (!term && searchedTerm) {
      if (tabBeforeSearch) {
        setTab(tabBeforeSearch);
      }
      setTabBeforeSearch(null);
    }
  }

  /*
   * A page at a time, filtered by the server.
   *
   * This read the newest hundred bookings and counted its tab badges from
   * them — so past a hundred in the window the counts were simply wrong, and
   * anything older could not be found. The badges now come from the API's
   * `meta.counts` (every booking, by status) and the rows from the tab asked
   * for, as on the web panel.
   */
  const status = BOOKING_TABS.find(t => t.key === tab)?.status ?? null;
  const fetchPage = (page: number, limit: number = PAGE_SIZE) =>
    bookingsOpsService.page({
      page,
      limit,
      status,
      search: term,
      ...dateRangeParams(range),
    });
  const list = useServerPages<AdminBooking>(
    page => fetchPage(page),
    [status, term, range.from, range.to],
    { cacheKey: 'bookings-list' },
  );
  const counts = bookingTabCounts(list.counts);

  /* A tab or a date window may be all that hides the match — look wider. */
  const narrowed = tab !== 'all' || range.preset !== 'all';
  const searchAll = useCallback(() => {
    setTab('all');
    setRange(ALL_TIME);
  }, []);

  const rows = useMemo(() => {
    // Inline actions on the newest pending booking, as the design has it.
    const newestPendingId =
      list.items.find(b => String(b.status).toUpperCase() === 'PENDING')?.id ??
      null;
    return list.items
      .map(booking => ({ booking, tab: bookingTabOf(booking.status) }))
      .filter(
        (entry): entry is { booking: AdminBooking; tab: Exclude<BookingTab, 'all'> } =>
          entry.tab !== null && entry.tab !== 'all',
      )
      .map((entry, index) =>
        toRow(entry.booking, index, newestPendingId, entry.tab),
      );
  }, [list.items]);

  /*
   * Rejecting asks first, with the reason the customer is sent — it used to
   * fire on one tap, with a stock sentence, and could not be undone.
   */
  const [rejecting, setRejecting] = useState<BookingRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hideNotice = useCallback(() => setNotice(null), []);
  const refresh = list.refresh;
  const onRejected = useCallback(() => {
    const ref = rejecting?.reference ?? 'The booking';
    setRejecting(null);
    setNotice(`${ref} rejected — the customer has been told why.`);
    refresh();
  }, [rejecting, refresh]);

  const review = useCallback(
    (id: string) => navigation.navigate('BookingReview', { bookingId: id }),
    [navigation],
  );
  const track = useCallback(
    (tripId: string) => navigation.navigate('LiveTripTrack', { tripId }),
    [navigation],
  );

  /*
   * A stable render function for the list, so FlatList re-renders the cards
   * only when the data or the search term actually changes — not on every
   * unrelated state change on this screen. It pairs with the memoised
   * `BookingCard`: unchanged cards are skipped entirely.
   */
  const renderBooking = useCallback(
    ({ item }: { item: BookingRow }) => (
      <BookingCard
        booking={item}
        term={term}
        onReview={review}
        onTrack={track}
        onReject={setRejecting}
      />
    ),
    [term, review, track],
  );

  const [exporting, setExporting] = useState(false);
  /*
   * Every booking under the filters on screen — read from the server first,
   * not just the pages scrolled through (see `collectAllPages`).
   */
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;
  const exportList = useCallback(async () => {
    setExporting(true);
    try {
      const all = await collectAllPages<AdminBooking>((page, limit) =>
        fetchPageRef.current(page, limit),
      );
      await shareCsv(exportFileBase('bookings'), bookingsTable(all.items));
      if (all.capped) {
        Alert.alert(
          'Export trimmed',
          `The first ${all.items.length.toLocaleString('en-IN')} of ${all.total.toLocaleString('en-IN')} bookings were exported. Narrow the dates to export the rest.`,
        );
      }
    } catch (failure) {
      Alert.alert(
        'Could not export',
        failure instanceof Error ? failure.message : 'Try again.',
      );
    } finally {
      setExporting(false);
    }
  }, []);

  const tabLabel = BOOKING_TABS.find(t => t.key === tab)?.label ?? 'All';

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Bookings"
        subtitle={`${counts.pending} pending · ${counts.all} total`}
        showBack
        onBackPress={navigation.goBack}
        rightIcon="plus"
        onRightPress={() => navigation.navigate('NewBooking')}
        rightAccessibilityLabel="New booking"
      />

      <ListSearchBar
        value={query}
        onChangeText={setQuery}
        placeholder="Search booking, trip, vehicle no. (last 4 digits), driver, customer…"
        busy={settling || (list.loading && !!term)}
        accessibilityLabel="Search bookings"
      />

      {/* Status tabs */}
      <View style={styles.tabs}>
        {BOOKING_TABS.map((t, index) => {
          const count = counts[t.key];
          const on = tab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${t.label}, ${count}`}
              style={[
                styles.tab,
                index < BOOKING_TABS.length - 1 && styles.tabGap,
                on && styles.tabOn,
              ]}
            >
              <Text style={on ? styles.tabTextOn : styles.tabText} numberOfLines={1}>
                {t.label}
              </Text>
              <View style={on ? styles.countOn : styles.count}>
                <Text style={on ? styles.countTextOn : styles.countText}>
                  {count}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <DateFilter range={range} onChange={setRange} label="Booked" />

      <FlatList
        data={rows}
        keyExtractor={booking => booking.id}
        style={styles.list}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + s(12) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={list.refreshing}
            onRefresh={list.refresh}
            tintColor={palette.navy}
          />
        }
        /*
         * Virtualized: a screenful mounts first and rows recycle as the office
         * scrolls, instead of every booking card rendering at once — what made a
         * long list stutter. Windowed, with off-screen rows detached.
         */
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={9}
        removeClippedSubviews
        renderItem={renderBooking}
        ListFooterComponent={
          <>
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
          </>
        }
        ListHeaderComponent={
          <>
            <View style={styles.listHead}>
          <Text style={styles.listTitle}>
            {tabLabel} · {list.total} {list.total === 1 ? 'booking' : 'bookings'}
          </Text>
          <Pressable
            onPress={exportList}
            disabled={exporting || rows.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Export every booking under these filters as a CSV file"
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

        {/*
          * A failed fetch and an empty tab used to look identical, because both
          * were impossible — the list was a constant. Now that it is real, they
          * need telling apart.
          */}
        {list.error && !rows.length ? (
          <Pressable onPress={list.refresh} accessibilityRole="button" style={styles.state}>
            <Icon name="alert-circle" size={16} color={palette.red} />
            <Text style={styles.stateTitle}>Could not load bookings</Text>
            <Text style={styles.stateBody}>{list.error}</Text>
            <Text style={styles.stateAction}>Tap to try again</Text>
          </Pressable>
        ) : (list.loading || list.refreshing || settling) && !rows.length ? (
          /*
           * Never "No booking matches" for a term not yet asked about — nor
           * "Nothing pending" while a retry is out: Try again re-reads
           * quietly (as a refresh), so without `refreshing` here the failed
           * list flashed its empty state before the answer came back.
           */
          <View style={styles.state}>
            <ActivityIndicator color={palette.navy} />
            <Text style={styles.stateBody}>
              {query.trim() ? 'Searching…' : 'Loading bookings…'}
            </Text>
          </View>
        ) : !rows.length ? (
          <View style={styles.state}>
            <Icon
              name={term ? 'package-search' : 'clipboard-list'}
              size={18}
              color={palette.slate400}
            />
            <Text style={styles.stateTitle}>
              {term
                ? noMatchTitle('booking', term)
                : tab === 'all'
                  ? 'No bookings'
                  : `Nothing ${tab}`}
            </Text>
            <Text style={styles.stateBody}>
              {term
                ? SEARCH_HINT
                : tab === 'pending'
                  ? 'New bookings from customers land here for approval.'
                  : tab === 'all'
                    ? 'Bookings in this date range will be listed here.'
                    : `Bookings you have ${tab} will be listed here.`}
            </Text>
            {term && narrowed ? (
              <Button
                label="Search all bookings"
                variant="outline"
                icon="search"
                iconSize={12}
                padding={8}
                paddingHorizontal={14}
                fontSize={10}
                borderColor={palette.border}
                onPress={searchAll}
                style={styles.searchAll}
              />
            ) : null}
          </View>
        ) : null}

          </>
        }
      />

      <Toast message={notice} onHide={hideNotice} />

      <RejectBookingSheet
        visible={rejecting !== null}
        bookingId={rejecting?.id ?? null}
        reference={rejecting?.reference}
        customerName={rejecting?.customer}
        onClose={() => setRejecting(null)}
        onRejected={onRejected}
      />
    </Screen>
  );
};

/** The status pill's colours, per tab a booking sits in. */
const STATUS_PILL: Record<Exclude<BookingTab, 'all'>, { bg: string; text: string }> = {
  pending: { bg: palette.goldSoft, text: palette.goldText },
  approved: { bg: palette.navyTint, text: palette.navy },
  completed: { bg: 'rgba(22,163,74,0.14)', text: palette.green },
  cancelled: { bg: palette.gray200, text: palette.slate700 },
  rejected: { bg: palette.redTint, text: palette.redDark },
};

const styles = StyleSheet.create({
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
  moreError: {
    ...font(9, '700', { color: palette.red }),
    textAlign: 'center',
    marginTop: s(8),
  },
  // The texts are never first (an icon or spinner leads), so each spaces itself.
  state: { alignItems: 'center', paddingVertical: s(24) },
  stateTitle: { ...font(11, '800', { color: palette.navy }), marginTop: s(6) },
  stateBody: {
    ...font(9, '600', { lineHeight: 1.35, color: palette.slate500 }),
    textAlign: 'center',
    marginTop: s(6) },
  stateAction: { ...font(9, '800', { color: palette.navy }), marginTop: s(6) },
  searchAll: { alignSelf: 'center', width: 'auto', marginTop: s(12) },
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
    paddingVertical: s(6),
    paddingHorizontal: s(2),
    borderRadius: radius.md,
    alignItems: 'center',
  },
  tabGap: { marginRight: s(2) },
  tabOn: { backgroundColor: palette.navy },
  tabText: font(7.5, '700', { color: palette.slate500 }),
  tabTextOn: font(7.5, '800', { color: palette.white }),
  count: {
    paddingHorizontal: s(5),
    minWidth: s(14),
    borderRadius: radius.sm,
    backgroundColor: 'rgba(13,38,71,0.08)',
    alignItems: 'center',
    marginTop: s(2),
  },
  countOn: {
    paddingHorizontal: s(5),
    minWidth: s(14),
    borderRadius: radius.sm,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    marginTop: s(2),
  },
  countText: font(8, '700', { color: palette.slate500 }),
  countTextOn: font(8, '800', { color: palette.white }),

  // The virtualized list keeps the old Content look: screen background, 12-pt
  // gutters, a slightly tighter top.
  list: { flex: 1, backgroundColor: palette.screenBg },
  listContent: { padding: s(12), paddingTop: s(10) },

  card: {
    borderRadius: radius.card,
    padding: s(12),
    marginBottom: s(10),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
    ...shadows.card,
  },
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(6),
  },
  reference: { ...font(10, '800', { color: palette.red }), flexShrink: 1 },
  headRight: { flexDirection: 'row', alignItems: 'center', marginLeft: s(8) },
  trackChip: { marginRight: s(6) },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldSoft,
    borderRadius: radius.sm,
  },
  pillText: { ...font(8, '800', { color: palette.goldText }), marginLeft: s(3) },

  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(6),
  },
  tile: {
    width: s(26),
    height: s(26),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(8),
  },
  tileText: font(9, '800'),
  customer: { ...font(11, '800', { color: palette.navy }), flex: 1 },
  forCompany: font(10, '700', { color: palette.goldText }),

  tripRow: { flexDirection: 'row', alignItems: 'center', marginBottom: s(6) },
  tripLine: {
    ...font(9, '700', { color: palette.navy }),
    flexShrink: 1,
    marginLeft: s(4),
  },

  route: { marginBottom: s(6) },

  metaStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: s(6),
    borderTopWidth: s(1),
    borderTopColor: palette.goldSoft,
    borderStyle: 'dashed',
  },
  meta: font(9, '700', { color: palette.goldText }),
  /*
   * A long vehicle/distance/date line wraps rather than pushing the age off —
   * and keeps a space before it, so a wrapped line never runs into the age.
   */
  metaLead: { flexShrink: 1, marginRight: s(8) },

  actions: { flexDirection: 'row', marginTop: s(8) },
  reject: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(8),
    marginRight: s(6),
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.redSoft,
    borderRadius: radius.md,
  },
  rejectText: { ...font(10, '800', { color: palette.red }), marginLeft: s(4) },
  reviewWrap: { flex: 1.4 },
  review: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(8),
    borderRadius: radius.md,
    ...shadows.goldSmall,
  },
  reviewText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(4) },

  pressed: { opacity: 0.85 },
});
