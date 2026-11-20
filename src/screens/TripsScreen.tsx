import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Button,
  Card,
  DateFilter,
  ALL_TIME,
  dateRangeParams,
  type DateRange,
  HighlightText,
  Icon,
  ListSearchBar,
  ListState,
  RouteView,
  Screen,
  TrackChip,
} from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { tripService } from '@services/fleet.service';
import type { AdminTrip } from '@services/fleet.service';
import { tripOpsService } from '@services/tripOps.service';
import {
  TripEntityBar,
  TripSortPill,
  TripSortSheet,
  TripSuggestionList,
} from '@components/trips/TripSearchParts';
import { useTripSuggestions } from '@hooks/useTripSuggestions';
import {
  SUGGEST_MIN,
  defaultSort,
  entityFilterParams,
  entityHeadline,
  entityKey,
  readTripEntity,
  refusalOf,
  sortParam,
  sortTripsLocally,
  type SuggestionRow,
  type TripEntity,
  type TripSort,
} from '@utils/tripSuggest';
import { exportTripDocumentByRef } from '@services/tripReport.service';
import { shareCsv } from '@services/shareTable';
import { useServerPages } from '@hooks/useServerPages';
import { useListSearch } from '@hooks/useListSearch';
import { distanceOf, kmProgress } from '@utils/distance';
import { SEARCH_HINT, noMatchTitle, tripTrackId } from '@utils/searchMatch';
import { PHASE_SHORT, tripPhase, type TripPhase } from '@utils/tripPhase';
import { conditionLabel, ratingOf, reportsProblem } from '@utils/deliveryReport';
import { activeEmergency } from '@utils/tripAlerts';
import {
  TRIP_TABS,
  collectAllPages,
  tripTabCounts,
  type TripTab,
} from '@utils/listPaging';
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
 *   search · All / Transit / Scheduled / Completed / Cancelled tabs with the
 *   server's counts · trip cards with a status rail, the customer, the route,
 *   the driver and progress, and the report downloads · Load more
 *
 * The list is the server's, a page at a time. It used to read the newest
 * hundred trips once and sort them into tabs on the phone, so anything older
 * — most of a month's Delivered tab — could not be opened at all, and the
 * search only looked through what had happened to load. The status, the
 * date window and the search now go to the API, as on the web panel.
 *
 * What is typed filters this list in place (the keyboard's Search applies it
 * at once); nothing in the search navigates — a trip opens from its row. Under
 * the box it also suggests the customers, drivers and lorries behind the term
 * (with their trip counts): tapping one narrows the list to all of their
 * trips under a removable chip, live ones first. The picked one is the
 * screen's route param, so Back from a trip lands on the same narrowed list;
 * the order (Sort) is the screen's own.
 */
type PillKind = Exclude<TripTab, 'all'> | 'awaiting';

type TripRow = {
  id: string;
  /** The trip's own status, as the API spells it — what decides its Track. */
  status: string;
  reference: string;
  /** The lorry's plate, to name it for the screen reader's "Track …". */
  registration: string;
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

type RowMeta = { label: string; kind: PillKind; rail: string };

/*
 * By phase, not status. The server sets IN_TRANSIT at Start, so a trip still
 * driving out to its pickup wore "IN TRANSIT" here; and a SCHEDULED trip,
 * which has not left, wore "AT PICKUP". The pickup milestones decide it now.
 *
 * Handed over, not yet closed: the trip stays IN_TRANSIT until the customer
 * confirms and the office approves, but it should not wear a pulsing "IN
 * TRANSIT" for a load that is already off the lorry.
 */
const pillLabel = (phase: TripPhase) => PHASE_SHORT[phase].toUpperCase();
const PHASE_META: Record<TripPhase, RowMeta> = {
  scheduled: { label: pillLabel('scheduled'), kind: 'scheduled', rail: palette.navy },
  started: { label: pillLabel('started'), kind: 'transit', rail: palette.gold },
  'at-pickup': { label: pillLabel('at-pickup'), kind: 'transit', rail: palette.gold },
  'in-transit': { label: pillLabel('in-transit'), kind: 'transit', rail: palette.gold },
  'awaiting-completion': {
    label: pillLabel('awaiting-completion'),
    kind: 'awaiting',
    rail: palette.green,
  },
  delivered: { label: pillLabel('delivered'), kind: 'delivered', rail: palette.green },
  cancelled: { label: pillLabel('cancelled'), kind: 'cancelled', rail: palette.slate400 },
};

const startedText = (iso: unknown): string => {
  const at = typeof iso === 'string' ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? `Started ${at.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
    : 'Not started';
};

function toRow(trip: AdminTrip): TripRow {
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
  const meta = PHASE_META[tripPhase(trip) ?? 'scheduled'];
  const alarm = activeEmergency(trip.events);

  return {
    id: String(trip.id),
    status: String(trip.status ?? ''),
    reference: `#${trip.reference ?? ''}`,
    registration: String(vehicle?.registration ?? ''),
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
  const route = useRoute<RouteProp<RootStackParamList, 'Trips'>>();
  const insets = useSafeAreaInsets();

  /*
   * The customer, driver or lorry the list is narrowed to. It starts from the
   * route param (a "View trips" link, or Back to this screen) and follows it
   * if the param changes; a pick or a × here writes it back to the param.
   */
  const paramEntity = readTripEntity(route?.params?.entity);
  const [entity, setEntity] = useState<TripEntity | null>(paramEntity);
  const [seenParam, setSeenParam] = useState(entityKey(paramEntity));
  if (entityKey(paramEntity) !== seenParam) {
    setSeenParam(entityKey(paramEntity));
    setEntity(paramEntity);
  }

  // The server is asked once typing rests, not on every letter.
  const {
    query,
    setQuery,
    term,
    settling,
    clear: clearSearch,
    flush: applySearch,
  } = useListSearch();
  const [tab, setTab] = useState<TripTab>(paramEntity ? 'all' : 'transit');
  const [range, setRange] = useState<DateRange>(ALL_TIME);
  /** Live first for a picked entity, newest first otherwise — until the office picks another. */
  const [sort, setSort] = useState<TripSort>(defaultSort(!!paramEntity));
  const [sortOpen, setSortOpen] = useState(false);
  /** An API from before entity filters — the list searches the name instead. */
  const [filterUnsupported, setFilterUnsupported] = useState(false);
  /** An API from before `sort` — the loaded rows are put in order on the phone. */
  const [sortUnsupported, setSortUnsupported] = useState(false);

  /*
   * A picked entity shows all of their trips — the tab moves to All (still
   * usable, with their own counts) and the order to Live first — and removing
   * it goes back to the tab the office came from.
   */
  const pickedKey = entityKey(entity);
  const [seenEntity, setSeenEntity] = useState(pickedKey);
  const [tabBeforeEntity, setTabBeforeEntity] = useState<TripTab | null>(null);
  if (pickedKey !== seenEntity) {
    setSeenEntity(pickedKey);
    setSort(defaultSort(!!pickedKey));
    if (pickedKey) {
      setTab('all');
    } else {
      setTab(tabBeforeEntity ?? 'transit');
      setTabBeforeEntity(null);
    }
  }

  /*
   * A search looks across every status, as on the web panel: the moment a
   * term goes out the list moves to All, and clearing it puts back the tab
   * it came from. A tab picked while searching still narrows. Adjusted while
   * rendering, not in an effect, so the term and the status reach the server
   * as one request rather than one for each.
   */
  const [searchedTerm, setSearchedTerm] = useState(term);
  const [tabBeforeSearch, setTabBeforeSearch] = useState<TripTab | null>(null);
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

  const status = TRIP_TABS.find(t => t.key === tab)?.status ?? null;
  /*
   * One page, narrowed to the picked entity and in the picked order. An older
   * API refuses the new fields (a 400 naming them): the page is asked again
   * without them — the entity's name searched instead, the order put right on
   * the phone — and every later page goes without them too.
   */
  const fetchPage = async (page: number, limit: number = PAGE_SIZE) => {
    const ask = (withEntity: boolean, withSort: boolean) =>
      tripOpsService.page({
        page,
        limit,
        status,
        search: term || (entity && !withEntity ? entity.label : ''),
        ...dateRangeParams(range),
        ...(withEntity ? entityFilterParams(entity) : {}),
        sort: withSort ? sortParam(sort, withEntity) : null,
      });
    const withEntity = !!entity && !filterUnsupported;
    const withSort = !sortUnsupported;
    try {
      return await ask(withEntity, withSort);
    } catch (failure) {
      const refused = refusalOf(failure);
      const dropEntity = withEntity && refused.includes('entity');
      const dropSort = withSort && refused.includes('sort');
      if (!dropEntity && !dropSort) {
        throw failure;
      }
      if (dropEntity) {
        setFilterUnsupported(true);
      }
      if (dropSort) {
        setSortUnsupported(true);
      }
      return ask(withEntity && !dropEntity, withSort && !dropSort);
    }
  };
  const list = useServerPages<AdminTrip>(
    page => fetchPage(page),
    [status, term, range.from, range.to, pickedKey, sort],
    { cacheKey: 'trips-list' },
  );

  /** In the chosen order — the server's, or the phone's for an API without `sort`. */
  const rows = useMemo(
    () => (sortUnsupported ? sortTripsLocally(list.items, sort) : list.items).map(toRow),
    [list.items, sort, sortUnsupported],
  );

  /*
   * The suggestions under the box — none while an entity is picked (typing
   * then searches within their trips). Hidden by the Search key, a scroll of
   * the list or "Hide"; the typed text keeps filtering the list either way.
   */
  const suggestions = useTripSuggestions(query, !entity);
  const [suggestionsHidden, setSuggestionsHidden] = useState(false);
  const showSuggestions =
    !entity &&
    !suggestionsHidden &&
    query.trim().length >= SUGGEST_MIN &&
    suggestions.flat.length > 0;
  const onChangeQuery = useCallback(
    (text: string) => {
      setQuery(text);
      setSuggestionsHidden(false);
    },
    [setQuery],
  );

  const hideSuggestions = useCallback(() => setSuggestionsHidden(true), []);

  const applyEntity = (next: TripEntity | null) => {
    if (next && !entity) {
      // Where × goes back to: the tab before any search widened it.
      setTabBeforeEntity(tabBeforeSearch ?? tab);
    }
    setTabBeforeSearch(null);
    setEntity(next);
    navigation.setParams({ entity: next ?? undefined });
  };
  /** A suggestion tapped: its chip goes on and the text comes off — nothing opens. */
  const pickSuggestion = (row: SuggestionRow) => {
    setSuggestionsHidden(true);
    Keyboard.dismiss();
    clearSearch();
    applyEntity(row.entity);
  };

  /** The keyboard's Search: the list is searched for what is typed, now. */
  const submitSearch = () => {
    applySearch();
    setSuggestionsHidden(true);
    Keyboard.dismiss();
  };

  const headline = entity
    ? list.loading
      ? `Loading trips for ${entity.label || 'this selection'}…`
      : filterUnsupported
        ? `${list.total} ${list.total === 1 ? 'trip' : 'trips'} found for ${entity.label}`
        : entityHeadline(entity, list.counts)
    : '';

  /*
   * A search that found nothing under a tab or a date window may only be
   * missing because of them — "Search all trips" looks wider in one tap.
   */
  const narrowed = tab !== 'all' || range.preset !== 'all';
  const searchAll = useCallback(() => {
    setTab('all');
    setRange(ALL_TIME);
  }, []);
  /* Never "No trip matches" for a term the server has not been asked yet. */
  const searching = settling && rows.length === 0;
  const noMatch =
    Boolean(term) && !list.loading && !searching && !list.error && rows.length === 0;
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
  const trackTrip = useCallback(
    (tripId: string) => navigation.navigate('LiveTripTrack', { tripId }),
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

  /*
   * Every trip under the filters on screen, not only the pages scrolled
   * through — the web's Export columns (`TripsTable.tsx:494-516`), with the
   * rest of the list read from the server first. It wrote the loaded pages
   * only, so a month's export stopped wherever "Load more" had.
   */
  const [exporting, setExporting] = useState(false);
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;
  const exportList = useCallback(async () => {
    setExporting(true);
    try {
      const all = await collectAllPages<AdminTrip>((page, limit) =>
        fetchPageRef.current(page, limit),
      );
      const ordered = sortUnsupported ? sortTripsLocally(all.items, sort) : all.items;
      await shareCsv(exportFileBase('trips'), tripsTable(ordered));
      if (all.capped) {
        Alert.alert(
          'Export trimmed',
          `The first ${all.items.length.toLocaleString('en-IN')} of ${all.total.toLocaleString('en-IN')} trips were exported. Narrow the dates to export the rest.`,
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
  }, [sort, sortUnsupported]);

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

      <ListSearchBar
        value={query}
        onChangeText={onChangeQuery}
        placeholder={
          entity
            ? 'Search within these trips — reference, place, booking…'
            : 'Search a customer, driver, vehicle no. (last 4 digits), trip…'
        }
        busy={settling || (list.loading && !!term)}
        accessibilityLabel="Search trips"
        onSubmitEditing={submitSearch}
      />

      {showSuggestions ? (
        <TripSuggestionList
          groups={suggestions.groups}
          term={suggestions.term}
          onPick={pickSuggestion}
          onHide={hideSuggestions}
        />
      ) : null}

      {entity ? (
        <TripEntityBar
          entity={entity}
          headline={headline}
          onClear={() => applyEntity(null)}
        />
      ) : null}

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

      <FlatList
        data={rows}
        keyExtractor={trip => trip.id}
        style={styles.list}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + s(12) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={hideSuggestions}
        refreshControl={
          <RefreshControl
            refreshing={list.refreshing}
            onRefresh={list.refresh}
            tintColor={palette.navy}
          />
        }
        /*
         * Virtualized: a screenful renders first and the rest fill in as the
         * office scrolls, instead of every trip card mounting at once — which is
         * what made a long list hang. Windowed, with off-screen rows detached.
         */
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={9}
        removeClippedSubviews
        renderItem={({ item: trip }) => {
          const mark = markOf(trip);
          const markTone = mark ? MARK_TONE[PROBLEM_MARK[mark].tone] : null;
          const trackId = tripTrackId(trip);
          return (
            <TripListCard
              trip={trip}
              mark={mark}
              markTone={markTone}
              trackId={trackId}
              term={term}
              downloading={downloading}
              onOpen={openTrip}
              onTrack={trackTrip}
              onDownload={download}
            />
          );
        }}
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
          <Text style={styles.listTitle} numberOfLines={1}>
            {tabTitle} · {list.total} {list.total === 1 ? 'trip' : 'trips'}
          </Text>
          <View style={styles.listTools}>
            <TripSortPill sort={sort} onPress={() => setSortOpen(true)} />
            <Pressable
              onPress={exportList}
              disabled={exporting || rows.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Export every trip under these filters as a CSV file"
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
        </View>

        {/*
          * `refreshing` with nothing on screen is still loading: Try again
          * re-reads quietly (as a refresh), so a failed list used to flash
          * "No trips yet" while the retry was out. An empty tab says what the
          * web panel says — the trips exist, just none in this status.
          */}
        <ListState
          loading={list.loading || searching || (list.refreshing && rows.length === 0)}
          loadingLabel={query.trim() ? 'Searching…' : undefined}
          error={rows.length ? null : list.error}
          empty={!list.loading && !list.error && rows.length === 0}
          what="trips"
          emptyIcon="package-search"
          emptyTitle={
            term
              ? noMatchTitle('trip', term)
              : entity && tab === 'all'
                ? `No trips for ${entity.label || 'this selection'} yet`
                : tab !== 'all'
                  ? 'No trips in this status'
                  : undefined
          }
          emptyHint={term ? SEARCH_HINT : undefined}
          onRetry={list.refresh}
        />
        {noMatch && narrowed ? (
          <Button
            label="Search all trips"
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

          </>
        }
      />

      {sortOpen ? (
        <TripSortSheet
          visible
          sort={sort}
          onPick={next => {
            setSortOpen(false);
            setSort(next);
          }}
          onClose={() => setSortOpen(false)}
        />
      ) : null}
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

/**
 * One trip's card, as its own memoized component so the FlatList can mount and
 * recycle rows without re-rendering the whole list — the row body that used to
 * sit inline in a ScrollView's `.map`, where every trip rendered at once and a
 * long list hung. The derived bits (`mark`, `markTone`, `trackId`) are computed
 * by the list and passed in, so the card itself does no lookups.
 */
const TripListCard: React.FC<{
  trip: TripRow;
  mark: ProblemMark | null;
  markTone: { bg: string; border: string; text: string } | null;
  trackId: string | null;
  term: string;
  downloading: string | null;
  onOpen: (id: string) => void;
  onTrack: (tripId: string) => void;
  onDownload: (id: string, format: 'excel' | 'pdf') => void;
}> = memo(
  ({ trip, mark, markTone, trackId, term, downloading, onOpen, onTrack, onDownload }) => (
    <Card
      padding={11}
      onPress={() => onOpen(trip.id)}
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
          <HighlightText
            text={trip.reference}
            query={term}
            style={styles.reference}
          />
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
        <HighlightText
          text={trip.customer}
          query={term}
          style={styles.customer}
          numberOfLines={1}
        />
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
            <HighlightText
              text={trip.driverLine}
              query={term}
              style={styles.driverLine}
              numberOfLines={1}
            />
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
      ) : trip.driverLine || trip.loadingNote ? (
        <HighlightText
          text={[trip.driverLine, trip.loadingNote].filter(Boolean).join(' · ')}
          query={term}
          style={styles.loadingNote}
        />
      ) : null /* No driver and no load named: no dashed rule over nothing. */}

      {/* The trip's full report straight from the list — no need to
          open it first, as on the web panel's rows. */}
      <View style={styles.downloads}>
        {/* One tap to the lorry on the map, while the trip is live. */}
        {trackId ? (
          <>
            <TrackChip
              onPress={() => onTrack(trackId)}
              accessibilityLabel={`Track ${trip.registration || trip.reference} live`}
            />
            <View style={styles.downloadsSpacer} />
          </>
        ) : null}
        <DownloadChip
          label="Excel"
          busy={downloading === `${trip.id}:excel`}
          disabled={downloading !== null}
          onPress={() => onDownload(trip.id, 'excel')}
          accessibilityLabel={`Download ${trip.reference} report as Excel`}
        />
        <DownloadChip
          label="PDF"
          busy={downloading === `${trip.id}:pdf`}
          disabled={downloading !== null}
          onPress={() => onDownload(trip.id, 'pdf')}
          accessibilityLabel={`Download ${trip.reference} report as PDF`}
          last
        />
      </View>
    </Card>
  ),
);
TripListCard.displayName = 'TripListCard';

const styles = StyleSheet.create({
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

  // The virtualized list fills the screen and keeps the old Content look:
  // the screen background, 12-pt gutters, a slightly tighter top.
  list: { flex: 1, backgroundColor: palette.screenBg },
  listContent: { padding: s(12), paddingTop: s(10) },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(8),
  },
  listTitle: { ...font(10, '800', { color: palette.navy }), flexShrink: 1, marginRight: s(6) },
  listTools: { flexDirection: 'row', alignItems: 'center' },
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
  searchAll: { alignSelf: 'center', width: 'auto', marginBottom: s(12) },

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
    alignItems: 'center',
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
  /* Track keeps the left of the row; the downloads keep the right. */
  downloadsSpacer: { flex: 1 },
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
