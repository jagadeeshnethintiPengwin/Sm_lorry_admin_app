import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Card,
  Content,
  DateFilter,
  ALL_TIME,
  dateRangeParams,
  type DateRange,
  Icon,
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
import { vehicleService } from '@services/fleet.service';
import type { AdminVehicle } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { useDebounced } from '@hooks/useDebounced';
import { useListExport } from '@hooks/useListExport';
import { usePagedList } from '@hooks/usePagedList';
import { vehiclePapers, type KeyPaper } from '@utils/fleetPapers';
import {
  VEHICLE_DOC_FILTERS,
  VEHICLE_TABS,
  listParams,
  vehicleSearchTerm,
  type VehicleStatus,
} from '@utils/fleetLists';
import { fetchAllPages, nearBottom, showingLine } from '@utils/paging';
import { vehicleExportTable } from '@utils/fleetExport';

/**
 * Screen 6 — Vehicles List.
 *
 *   search · All / In Trip / Available / Maintenance chips with the fleet's own
 *   counts · type and papers filters · the "added" window · vehicle cards: a
 *   gold or navy rail, truck tile, plate + status pill, the type · capacity ·
 *   make and model line, driver chip or "No driver assigned", and the RC / INS
 *   / FIT / PUC papers with their dates · the next page as the list nears its
 *   end · Export (header) and Add (FAB)
 *
 * Every filter goes to the server — `status`, `type`, `documents`, `search`,
 * `from`/`to` are all on `GET vehicles` — and the list is read a page at a
 * time. It used to be one read of 100 lorries sorted out on the phone: the
 * 101st never appeared, and a lorry in the workshop hid under "Available"
 * because two tabs could not show three states.
 */

type VehicleRow = {
  id: string;
  registration: string;
  model: string;
  status: VehicleStatus;
  statusLabel: string;
  tileBg: string;
  tileColor: string;
  rail: string;
  driver?: { initials: string; name: string };
  /** RC, INS, FIT and PUC with their dates, coloured by validity today. */
  papers: KeyPaper[];
};

const PAGE = 30;

/** `AP31XX1234` is stored unspaced; plates are read in groups. */
const spacePlate = (plate: string): string =>
  /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(plate)
    ? plate.replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/, '$1 $2 $3 $4').replace(/\s+/g, ' ').trim()
    : plate;

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('');

const STATUS_LOOK: Record<VehicleStatus, { label: string; bg: string; fg: string; rail: string }> = {
  IN_TRIP: { label: 'IN TRIP', bg: palette.navyTint, fg: palette.navy, rail: palette.gold },
  AVAILABLE: { label: 'AVAILABLE', bg: palette.goldSoft, fg: palette.goldText, rail: palette.navy },
  MAINTENANCE: { label: 'MAINTENANCE', bg: palette.redTint, fg: palette.red, rail: palette.red },
};

function toRow(vehicle: AdminVehicle, now: Date): VehicleRow {
  const raw = String(vehicle.status ?? '').toUpperCase();
  const status: VehicleStatus =
    raw === 'IN_TRIP' || raw === 'MAINTENANCE' ? raw : 'AVAILABLE';
  const look = STATUS_LOOK[status];
  const driverName =
    ((vehicle.driver as { user?: { name?: string } } | null)?.user?.name) ?? '';

  return {
    id: String(vehicle.id),
    registration: spacePlate(String(vehicle.registration ?? '')),
    // "14 Ft Truck · 7 Ton · Tata LPT 1109 · 2022" — the line under the plate.
    model: [
      vehicle.type,
      vehicle.capacity,
      [vehicle.make, vehicle.model].filter(Boolean).join(' '),
      vehicle.year,
    ]
      .filter(Boolean)
      .join(' · '),
    status,
    statusLabel: look.label,
    tileBg: status === 'IN_TRIP' ? palette.goldTint : status === 'MAINTENANCE' ? palette.redTint : palette.navyTint,
    tileColor: status === 'IN_TRIP' ? palette.gold : status === 'MAINTENANCE' ? palette.red : palette.navy,
    rail: look.rail,
    driver: driverName ? { initials: initialsOf(driverName), name: driverName } : undefined,
    /*
     * The four papers a truck runs on, with their dates — coloured from the
     * expiry today, not the `health` stamped when the paper was saved.
     */
    papers: vehiclePapers(vehicle, now),
  };
}

export const VehiclesScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [tab, setTab] = useState<'all' | VehicleStatus>('all');
  const [type, setType] = useState('all');
  const [papers, setPapers] = useState('all');
  const [range, setRange] = useState<DateRange>(ALL_TIME);

  /*
   * The catalogue the type filter offers — the same list the web panel's
   * filter reads. The roster filters `type` by exact match, and these are the
   * names the Add Vehicle form stores.
   */
  const types = useApi(() => vehicleService.types(), []);
  const typeOptions = useMemo(
    () => [
      { label: 'All types', value: 'all' },
      ...(types.data ?? []).map(t => ({ label: t.name, value: t.name })),
    ],
    [types.data],
  );

  const filters = useMemo(
    () => ({
      status: tab,
      type,
      documents: papers,
      search: vehicleSearchTerm(search),
      ...dateRangeParams(range),
    }),
    [tab, type, papers, search, range],
  );

  const list = usePagedList<AdminVehicle>(
    (page, limit) => vehicleService.page(listParams(page, limit, filters)),
    [filters],
    PAGE,
  );

  const rows = useMemo(() => {
    const now = new Date();
    return list.items.map(vehicle => toRow(vehicle, now));
  }, [list.items]);

  /*
   * The chips count the whole fleet — the server's own tally, sent with every
   * page — not the rows on screen, which would only ever count the page.
   */
  const counts = (list.meta?.counts ?? {}) as Record<string, number>;
  const total = Number(list.meta?.total ?? rows.length);
  const chips = VEHICLE_TABS.map(t => ({
    key: t.key,
    label: t.label,
    count: Number(counts[t.countKey] ?? 0),
  }));

  const exporter = useListExport({
    title: 'Vehicles',
    fileBase: 'SMT-vehicles',
    buildTable: async () =>
      vehicleExportTable(
        await fetchAllPages((page, limit) => vehicleService.page(listParams(page, limit, filters))),
      ),
  });

  const openVehicle = useCallback(
    (id: string) => navigation.navigate('VehicleDetails', { vehicleId: id }),
    [navigation],
  );
  const addVehicle = useCallback(() => navigation.navigate('AddVehicle'), [navigation]);

  const narrowed = Boolean(search) || type !== 'all' || papers !== 'all' || range.preset !== 'all';

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Vehicles"
        subtitle={
          exporter.busy
            ? 'Preparing export…'
            : `${counts.all ?? total} total · ${counts.inTrip ?? 0} in trip`
        }
        showBack
        onBackPress={navigation.goBack}
        rightIcon="download"
        rightAccessibilityLabel="Export vehicles"
        onRightPress={exporter.start}
      />

      {/* Search — plate, make or model, matched by the server. */}
      <View style={styles.searchWrap}>
        <View style={styles.search}>
          <Icon name="search" size={16} color={palette.slate400} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search reg number, make, model..."
            placeholderTextColor={palette.slate400}
            style={styles.searchInput}
            accessibilityLabel="Search vehicles"
            autoCorrect={false}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={s(6)}
            >
              <Icon name="x" size={14} color={palette.slate400} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <FilterChips chips={chips} value={tab} onChange={setTab} label="Vehicle status" />

      <View style={styles.filters}>
        <Select
          options={typeOptions}
          value={type}
          onChange={setType}
          marginBottom={0}
          containerStyle={[styles.filter, styles.filterGap]}
        />
        <Select
          options={VEHICLE_DOC_FILTERS}
          value={papers}
          onChange={setPapers}
          marginBottom={0}
          containerStyle={styles.filter}
        />
      </View>

      <DateFilter range={range} onChange={setRange} label="Added" />

      <Content
        padding={12}
        contentStyle={styles.contentTop}
        safeBottom
        scrollEventThrottle={200}
        onScroll={e => {
          if (nearBottom(e.nativeEvent)) {
            list.loadMore();
          }
        }}
        refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refetch} />}
      >
        <ListState
          loading={list.loading}
          error={list.error}
          empty={rows.length === 0}
          what="vehicles"
          emptyHint={
            narrowed
              ? 'No vehicles match these filters.'
              : 'Add a truck with the + button to get started.'
          }
          onRetry={list.refetch}
        />

        {rows.map(vehicle => (
          <Card
            key={vehicle.id}
            padding={11}
            onPress={() => openVehicle(vehicle.id)}
            accessibilityLabel={`${vehicle.registration}, ${vehicle.statusLabel}`}
            accentColor={vehicle.rail}
            accentWidth={3}
          >
            <View style={styles.row}>
              <View style={[styles.tile, { backgroundColor: vehicle.tileBg }]}>
                <Icon name="truck" size={20} color={vehicle.tileColor} />
              </View>

              <View style={styles.body}>
                <View style={styles.head}>
                  <Text style={styles.reg} numberOfLines={1}>
                    {vehicle.registration}
                  </Text>
                  <View
                    style={[styles.pill, { backgroundColor: STATUS_LOOK[vehicle.status].bg }]}
                  >
                    {vehicle.status === 'IN_TRIP' ? (
                      <BlinkDot color={palette.gold} size={4} style={styles.pillDot} />
                    ) : null}
                    <Text style={[styles.pillText, { color: STATUS_LOOK[vehicle.status].fg }]}>
                      {vehicle.statusLabel}
                    </Text>
                  </View>
                </View>

                <Text style={styles.model} numberOfLines={1}>
                  {vehicle.model}
                </Text>

                {vehicle.driver ? (
                  <View style={styles.driverRow}>
                    <View style={styles.driverAvatar}>
                      <Text style={styles.driverInitials}>{vehicle.driver.initials}</Text>
                    </View>
                    <Text style={styles.driverName} numberOfLines={1}>
                      {vehicle.driver.name}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.noteRed}>No driver assigned</Text>
                )}

                {/* One row per paper; the chip only where one needs
                    attention, so a truck in order reads as four green tags. */}
                <PaperList papers={vehicle.papers} chip="issues" style={styles.docs} />
              </View>
            </View>
          </Card>
        ))}

        {!list.loading ? (
          <LoadMoreFooter
            caption={showingLine(rows.length, total, 'vehicles')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
          />
        ) : null}
      </Content>

      {/*
        * Add Vehicle — the same gold FAB as the drivers list: the two screens
        * are the same kind of thing, and a second pattern for the same job is
        * a thing to learn twice.
        */}
      <Pressable
        onPress={addVehicle}
        accessibilityRole="button"
        accessibilityLabel="Add vehicle"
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
    </Screen>
  );
};

const styles = StyleSheet.create({
  fabWrap: { position: 'absolute', bottom: s(20), right: s(20) },
  fab: {
    width: s(44),
    height: s(44),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.vehicleSelected,
  },
  pressed: { opacity: 0.8 },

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
    marginHorizontal: s(8),
    ...font(11, '600', { color: palette.navy }),
  },

  filters: { flexDirection: 'row', paddingHorizontal: s(12), paddingTop: s(8) },
  filter: { flex: 1 },
  filterGap: { marginRight: s(8) },

  contentTop: { paddingTop: s(10) },

  row: { flexDirection: 'row', alignItems: 'flex-start' },
  tile: {
    width: s(38),
    height: s(38),
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  body: { flex: 1, minWidth: 0 },
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  /*
   * The plate yields, the pill does not — "MAINTENANCE" is half as wide again
   * as "IN TRIP", and must neither push the status off the card nor wrap.
   */
  reg: {
    ...font(12, '800', { color: palette.navy, letterSpacing: 0.5 }),
    flexShrink: 1,
    minWidth: 0,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
    flexShrink: 0,
    marginLeft: s(8),
  },
  pillDot: { marginRight: s(3) },
  pillText: font(8, '800'),

  model: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(4),
  },
  driverAvatar: {
    width: s(18),
    height: s(18),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginRight: s(4),
  },
  driverInitials: font(8, '800', { color: palette.white }),
  driverName: {
    ...font(9, '700', { color: palette.navy }),
    flexShrink: 1,
    minWidth: 0,
  },
  noteRed: { ...font(9, '700', { color: palette.red }), marginTop: s(4) },

  docs: { marginTop: s(6) },
});
