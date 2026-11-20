import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Button,
  Card,
  AssignVehicleDialog,
  Content,
  DateFilter,
  ALL_TIME,
  dateRangeParams,
  type DateRange,
  HighlightText,
  Icon,
  ListSearchBar,
  ListState,
  PaperList,
  Screen,
  Select,
} from '@components/index';
import { FilterChips } from '@components/fleet/FilterChips';
import { LoadMoreFooter } from '@components/fleet/LoadMoreFooter';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { driverService, vehicleService } from '@services/fleet.service';
import type { AdminDriver } from '@services/fleet.service';
import { useListExport } from '@hooks/useListExport';
import { useListSearch } from '@hooks/useListSearch';
import { usePagedList } from '@hooks/usePagedList';
import { driverPapers, type KeyPaper } from '@utils/fleetPapers';
import {
  DRIVER_SORTS,
  DRIVER_TABS,
  listParams,
  type DriverStatus,
} from '@utils/fleetLists';
import { fetchAllPages, nearBottom, showingLine } from '@utils/paging';
import { driverExportTable } from '@utils/fleetExport';
import { SEARCH_HINT, noMatchTitle } from '@utils/searchMatch';

/**
 * Screen 10 — Drivers List.
 *
 *   search · All / Online / On Trip / Offline chips with the roster's counts ·
 *   sort by name, rating or tenure · driver cards with a gradient avatar,
 *   presence dot, rating, the licence's Issued · Valid till with its validity
 *   chip, vehicle line and an ONLINE / OFFLINE pill (or an Assign button when
 *   no vehicle) · the next page as the list nears its end · Export · gold FAB
 *
 * Status, sort, search (name, mobile or licence number) and the joined window
 * all go to the server, and the roster is read a page at a time — it used to
 * be one read of 100 sorted out on the phone, and the "Online" tab quietly
 * included drivers on a trip, so its count never matched the web panel's.
 */
const PAGE = 30;

type DriverRow = {
  id: string;
  name: string;
  initials: string;
  avatar: readonly string[];
  avatarTextColor: string;
  online: boolean;
  score: string;
  scoreColor: string;
  meta: string;
  vehicle?: string;
  onTrip: boolean;
  rail?: boolean;
  /** The driving licence — its dates and how long it has left, read today. */
  licence: KeyPaper[];
};

/**
 * A roster row as the API sends it, turned into the row this screen draws.
 *
 * Replaces sixty lines of literal drivers that made the panel show the same
 * five people on every device, under a header that claimed thirty-eight of
 * them while the dashboard beside it read the real twelve.
 */
const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('');

/** Presence decides the avatar, so the list reads at a glance. */
const AVATAR: Record<string, readonly string[]> = {
  ONLINE: gradients.navyHero,
  ON_TRIP: gradients.gold,
  OFFLINE: gradients.red,
};

function toRow(driver: AdminDriver, now: Date): DriverRow {
  const status = String(driver.status ?? '').toUpperCase();
  const onTrip = status === 'ON_TRIP';
  const online = status === 'ONLINE' || onTrip;

  const user = (driver.user ?? {}) as { name?: string; mobile?: string };
  const name = user.name ?? 'Driver';

  const vehicle = driver.vehicle as { registration?: string } | null;
  const rating = Number(driver.rating ?? 0);
  // Completed trips: `totalTrips` rises only when the office approves one.
  const trips = Number(driver.totalTrips ?? 0);

  // The DL document's dates, or the driver's own `licenceValid` for a licence
  // filed before dates were asked for.
  const licence = driverPapers(driver, now);

  return {
    id: String(driver.id),
    name,
    initials: initialsOf(name),
    avatar: AVATAR[status] ?? gradients.navyHero,
    avatarTextColor: palette.white,
    online,
    // The roster carries a rating, not an on-time percentage — the latter is a
    // per-driver query and would be one request per row.
    score: `${rating.toFixed(1)} ★ RATING`,
    scoreColor:
      rating >= 4.5 ? palette.green : rating >= 4 ? palette.gold : palette.red,
    meta: [user.mobile, `${trips} completed`]
      .filter(Boolean)
      .join(' · '),
    // The plate alone: being on a trip is said once, by the pill beside it.
    vehicle: vehicle?.registration ?? undefined,
    onTrip,
    // A lapsed licence puts the red rail on the card, so it stands out in a
    // scroll of drivers before anyone reads a date.
    rail: licence.some(paper => paper.validity?.tone === 'bad'),
    licence,
  };
}

export const DriversScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const { query, setQuery, term, settling } = useListSearch();
  const [tab, setTab] = useState<'all' | DriverStatus>('all');
  const [sort, setSort] = useState('name');
  const [range, setRange] = useState<DateRange>(ALL_TIME);

  const filters = useMemo(
    () => ({ status: tab, sort, search: term, ...dateRangeParams(range) }),
    [tab, sort, term, range],
  );

  const list = usePagedList<AdminDriver>(
    (page, limit) => driverService.page(listParams(page, limit, filters)),
    [filters],
    PAGE,
  );
  const refetch = list.refetch;

  const rows = useMemo(() => {
    const now = new Date();
    return list.items.map(driver => toRow(driver, now));
  }, [list.items]);

  const narrowed = tab !== 'all' || range.preset !== 'all';
  /* A chip or the joined window may be all that hides the match — look wider. */
  const searchAll = useCallback(() => {
    setTab('all');
    setRange(ALL_TIME);
  }, []);
  /* Never "No driver matches" for a term the server has not been asked yet. */
  const searching = settling && rows.length === 0;
  const noMatch =
    Boolean(term) && !list.loading && !searching && !list.error && rows.length === 0;

  // The API's own tally, which covers the whole roster rather than this page.
  const counts = (list.meta?.counts ?? {}) as Record<string, number>;
  const total = Number(list.meta?.total ?? rows.length);
  const chips = DRIVER_TABS.map(t => ({
    key: t.key,
    label: t.label,
    count: Number(counts[t.countKey] ?? 0),
  }));

  const exporter = useListExport({
    title: 'Drivers',
    fileBase: 'SMT-drivers',
    buildTable: async () =>
      driverExportTable(
        await fetchAllPages((page, limit) => driverService.page(listParams(page, limit, filters))),
      ),
  });

  /*
   * Which driver is being given a lorry, if any.
   *
   * Held as the whole row rather than an id so the dialog can name them, and
   * so closing it needs no lookup.
   */
  const [assignTo, setAssignTo] = useState<DriverRow | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  const closeAssign = useCallback(() => {
    setAssignTo(null);
    setAssignError(null);
  }, []);

  /**
   * Puts the chosen lorry under this driver.
   *
   * The assignment lives on the vehicle — `Vehicle.driverId` — so this is a
   * write to the vehicle, not to the driver. Refetching afterwards is what
   * moves the row from "No vehicle assigned" to naming the truck.
   */
  const assignVehicle = useCallback(
    async (vehicleId: string) => {
      if (!assignTo) {
        return;
      }
      setAssigning(true);
      setAssignError(null);
      try {
        await vehicleService.update(vehicleId, { driverId: assignTo.id });
        closeAssign();
        refetch();
      } catch (caught) {
        setAssignError(
          caught instanceof Error ? caught.message : 'Could not assign',
        );
      } finally {
        setAssigning(false);
      }
    },
    [assignTo, closeAssign, refetch],
  );

  const openDriver = useCallback(
    (id: string) => navigation.navigate('DriverDetails', { driverId: id }),
    [navigation],
  );

  const addDriver = useCallback(
    () => navigation.navigate('AddDriver'),
    [navigation],
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Drivers"
        subtitle={
          exporter.busy
            ? 'Preparing export…'
            : `${counts.all ?? total} total · ${(counts.online ?? 0) + (counts.onTrip ?? 0)} on duty`
        }
        showBack
        onBackPress={navigation.goBack}
        rightIcon="download"
        rightAccessibilityLabel="Export drivers"
        onRightPress={exporter.start}
      />

      <ListSearchBar
        value={query}
        onChangeText={setQuery}
        placeholder="Search driver name, mobile, DL, vehicle no. (last 4 digits)…"
        busy={settling || (list.loading && !!term)}
        accessibilityLabel="Search drivers"
        style={styles.searchBar}
      />

      <View style={styles.chipRow}>
        <FilterChips
          chips={chips}
          value={tab}
          onChange={setTab}
          label="Driver status"
          style={styles.chipsFlex}
        />
        <Select
          options={DRIVER_SORTS}
          value={sort}
          onChange={setSort}
          marginBottom={0}
          containerStyle={styles.sort}
        />
      </View>

      <DateFilter range={range} onChange={setRange} label="Joined" />

      <Content
        padding={12}
        contentStyle={styles.contentTop}
        scrollEventThrottle={200}
        onScroll={e => {
          if (nearBottom(e.nativeEvent)) {
            list.loadMore();
          }
        }}
        refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={refetch} />}
      >
        <ListState
          loading={list.loading || searching}
          loadingLabel={query.trim() ? 'Searching…' : undefined}
          error={list.error}
          empty={rows.length === 0}
          what="drivers"
          emptyIcon={term ? 'package-search' : 'user-plus'}
          emptyTitle={term ? noMatchTitle('driver', term) : undefined}
          emptyHint={
            term
              ? SEARCH_HINT
              : narrowed
                ? 'No drivers match these filters.'
                : 'Add a driver with the + button to get started.'
          }
          onRetry={refetch}
        />
        {noMatch && narrowed ? (
          <Button
            label="Search all drivers"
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

        {rows.map(driver => (
          <Card
            key={driver.id}
            padding={11}
            onPress={() => openDriver(driver.id)}
            accessibilityLabel={`${driver.name}, ${driver.score}`}
            accentColor={driver.rail ? palette.red : undefined}
            accentWidth={3}
          >
            <View style={styles.row}>
              <View>
                <LinearGradient
                  colors={driver.avatar as unknown as string[]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.avatar}
                >
                  <Text
                    style={[
                      styles.initials,
                      { color: driver.avatarTextColor },
                    ]}
                  >
                    {driver.initials}
                  </Text>
                </LinearGradient>
                <View
                  style={[
                    styles.presence,
                    { backgroundColor: driver.online ? palette.gold : palette.slate400 },
                  ]}
                />
              </View>

              <View style={styles.body}>
                <View style={styles.head}>
                  <HighlightText
                    text={driver.name}
                    query={term}
                    style={styles.name}
                    numberOfLines={1}
                  />
                  <Text
                    style={[styles.score, { color: driver.scoreColor }]}
                    numberOfLines={1}
                  >
                    {driver.score}
                  </Text>
                </View>

                <HighlightText
                  text={driver.meta}
                  query={term}
                  style={styles.meta}
                  numberOfLines={1}
                />

                <PaperList papers={driver.licence} style={styles.licence} />

                <View style={styles.footer}>
                  {driver.vehicle ? (
                    <View style={styles.vehicleRow}>
                      <Icon
                        name="truck"
                        size={12}
                        color={driver.onTrip ? palette.navy : palette.slate500}
                      />
                      <HighlightText
                        text={driver.vehicle}
                        query={term}
                        style={
                          driver.onTrip ? styles.vehicleOn : styles.vehicleOff
                        }
                        numberOfLines={1}
                      />
                    </View>
                  ) : (
                    <Text style={styles.noVehicle}>No vehicle assigned</Text>
                  )}

                  {driver.vehicle ? (
                    <View
                      style={driver.online ? styles.pillOnline : styles.pillOffline}
                    >
                      {driver.online ? (
                        <BlinkDot color={palette.gold} size={4} />
                      ) : (
                        <View style={styles.offlineDot} />
                      )}
                      {/*
                        The web roster's three states — Online, On Trip,
                        Offline. A driver on a trip read ONLINE here, with
                        "IN TRIP" tacked onto the plate, a name the panel
                        never uses.
                      */}
                      <Text
                        style={
                          driver.online
                            ? styles.pillOnlineText
                            : styles.pillOfflineText
                        }
                      >
                        {driver.onTrip
                          ? 'ON TRIP'
                          : driver.online
                            ? 'ONLINE'
                            : 'OFFLINE'}
                      </Text>
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => setAssignTo(driver)}
                      accessibilityRole="button"
                      accessibilityLabel={`Assign vehicle to ${driver.name}`}
                      style={({ pressed }) => [
                        styles.assign,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.assignText}>Assign</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>
          </Card>
        ))}

        {!list.loading ? (
          <LoadMoreFooter
            caption={showingLine(rows.length, total, 'drivers')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
          />
        ) : null}
      </Content>

      {/* FAB */}
      <Pressable
        onPress={addDriver}
        accessibilityRole="button"
        accessibilityLabel="Add driver"
        style={({ pressed }) => [styles.fabWrap, pressed && styles.pressed]}
      >
        <LinearGradient
          colors={gradients.gold as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.fab}
        >
          <Icon name="plus" size={18} color={palette.navy} />
        </LinearGradient>
      </Pressable>
      <AssignVehicleDialog
        visible={assignTo !== null}
        driverName={assignTo?.name ?? ''}
        busy={assigning}
        error={assignError}
        onAssign={assignVehicle}
        onClose={closeAssign}
      />

    </Screen>
  );
};

const styles = StyleSheet.create({
  searchBar: {
    /*
     * Asymmetric on purpose.
     *
     * The gap under the search box was the sum of two values written in
     * different places — this block's 10 underneath and the tab row's 12 above
     * — so the strip read as 22 of empty white between two controls that
     * belong together. The top keeps its 10 against the header; the bottom is
     * tightened, and the tab row's margin comes down to match.
     */
    paddingTop: s(10),
    paddingBottom: s(7),
  },
  searchAll: { alignSelf: 'center', width: 'auto', marginBottom: s(12) },

  chipRow: { flexDirection: 'row', alignItems: 'center', paddingRight: s(12) },
  chipsFlex: { flex: 1, paddingRight: s(8) },
  sort: { width: s(96), marginTop: s(10) },

  /*
   * Room under the last driver for the FAB (20 up, 44 tall), or it covers
   * that card's pill and Assign button at the end of the list. A tab screen —
   * the tab bar below already clears the gesture bar, so no inset is added.
   */
  contentTop: { paddingTop: s(10), paddingBottom: s(20 + 44 + 12) },

  row: { flexDirection: 'row', alignItems: 'flex-start' },
  avatar: {
    width: s(40),
    height: s(40),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: font(13, '800'),
  presence: {
    position: 'absolute',
    bottom: s(-1),
    right: s(-1),
    width: s(12),
    height: s(12),
    borderRadius: radius.full,
    borderWidth: s(2),
    borderColor: palette.white,
  },
  body: { flex: 1, minWidth: 0, marginLeft: s(10) },
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  /*
   * The name yields, the score does not.
   *
   * `space-between` with no rule on either side lets whichever is wider take
   * the room. The mock abbreviated its people — "Ramesh K" — while the roster
   * sends the name the account was registered with, so a longer one pushed the
   * score off the card.
   */
  name: {
    ...font(12, '800', { color: palette.navy }),
    flexShrink: 1,
    minWidth: 0,
  },
  score: { ...font(9, '800'), flexShrink: 0, marginLeft: s(8) },
  meta: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  licence: { marginTop: s(5) },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: s(6),
  },
  // The footer's left side is one of these two; each keeps 8 from the right.
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
    marginRight: s(8),
  },
  // Shrinks with the row so a long plate ellipsises instead of overflowing.
  vehicleOn: {
    ...font(9, '800', { color: palette.navy }),
    flexShrink: 1,
    marginLeft: s(4),
  },
  vehicleOff: {
    ...font(9, '800', { color: palette.slate500 }),
    flexShrink: 1,
    marginLeft: s(4),
  },
  noVehicle: { ...font(9, '800', { color: palette.red }), marginRight: s(8) },

  pillOnline: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldTint,
    borderRadius: radius.sm,
  },
  pillOnlineText: {
    ...font(8, '800', { color: palette.goldText }),
    marginLeft: s(3),
  },
  pillOffline: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.sm,
  },
  pillOfflineText: {
    ...font(8, '800', { color: palette.slate500 }),
    marginLeft: s(3),
  },
  offlineDot: {
    width: s(4),
    height: s(4),
    borderRadius: radius.full,
    backgroundColor: palette.slate400,
  },

  assign: {
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    backgroundColor: palette.gold,
    borderRadius: radius.sm,
  },
  assignText: font(9, '800', { color: palette.navy }),

  fabWrap: { position: 'absolute', bottom: s(20), right: s(20) },
  // 44, down from 54. The glyph drops 22 -> 18 with it, so the plus keeps
  // its proportion inside the circle rather than just gaining padding.
  fab: {
    width: s(44),
    height: s(44),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.vehicleSelected,
  },

  pressed: { opacity: 0.8 },
});
