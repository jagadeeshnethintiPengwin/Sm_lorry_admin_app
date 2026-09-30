import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Card,
  Content,
  DateFilter,
  ALL_TIME,
  dateRangeParams,
  type DateRange,
  Icon,
  ListState,
  Screen,
  Select,
} from '@components/index';
import { LoadMoreFooter } from '@components/fleet/LoadMoreFooter';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { customerService } from '@services/fleet.service';
import type { AdminCustomer } from '@services/fleet.service';
import { useDebounced } from '@hooks/useDebounced';
import { useListExport } from '@hooks/useListExport';
import { usePagedList } from '@hooks/usePagedList';
import { CUSTOMER_STATES, listParams } from '@utils/fleetLists';
import { fetchAllPages, nearBottom, showingLine } from '@utils/paging';
import { customerExportTable } from '@utils/fleetExport';

/**
 * Screen 13 — Customers List.
 *
 *   search · state filter + sort · the "added" window · account cards with an
 *   initials tile, contact line, city and state, trip count and ACTIVE / NEW
 *   pill · the next page as the list nears its end · Export · gold FAB
 *
 * Search (company, contact, email or mobile), state and dates go to the
 * server, and the book is read a page at a time rather than one read of 100.
 * The server keeps accounts in name order; "By trips" re-orders the accounts
 * loaded so far, which for an account book of this size is all of them.
 */
const PAGE = 50;

const SORTS = [
  { label: 'Sort: Name', value: 'name' },
  { label: 'By Trips', value: 'trips' },
];

const STATE_OPTIONS = [
  { label: 'All states', value: 'all' },
  ...CUSTOMER_STATES.map(state => ({ label: state, value: state })),
];

type CustomerRow = {
  id: string;
  company: string;
  contact: string;
  place: string;
  trips: string;
  tripsTone: 'gold' | 'muted';
  pill: 'ACTIVE' | 'NEW';
  initials: string;
  tileBg: string;
  tileColor: string;
  tripCount: number;
};

/**
 * A customer as the API sends it, turned into the row this screen draws.
 *
 * Replaces a literal list under a header that claimed "124 accounts · +8 this
 * month" — numbers no record ever backed, on an account book of five.
 */
const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

function toRow(customer: AdminCustomer): CustomerRow {
  const company = String(customer.company ?? 'Customer');
  const user = (customer.user ?? {}) as { name?: string; mobile?: string };
  const contactName = String(customer.contactName ?? user.name ?? '');

  // `_count.bookings` is what the API joins on; a customer with none is new.
  const counts = (customer._count ?? {}) as { bookings?: number };
  const trips = Number(counts.bookings ?? 0);

  const since = customer.since ? new Date(String(customer.since)) : null;
  const sinceYear =
    since && !Number.isNaN(since.getTime()) ? since.getFullYear() : null;

  return {
    id: String(customer.id),
    company,
    contact: [contactName, user.mobile].filter(Boolean).join(' · '),
    place: [customer.city, customer.state].filter(Boolean).join(', '),
    trips: [
      `${trips} trip${trips === 1 ? '' : 's'}`,
      sinceYear ? `Since ${sinceYear}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
    tripsTone: trips > 0 ? 'gold' : 'muted',
    // "Verified" is the account book's own flag; anyone without a booking yet
    // is genuinely new rather than merely quiet.
    pill: trips > 0 ? 'ACTIVE' : 'NEW',
    initials: initialsOf(company),
    tileBg: trips > 0 ? palette.navyTint : palette.goldTint,
    tileColor: trips > 0 ? palette.navy : palette.gold,
    tripCount: trips,
  };
}

export const CustomersScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [sort, setSort] = useState('name');
  const [stateFilter, setStateFilter] = useState('all');
  const [range, setRange] = useState<DateRange>(ALL_TIME);

  const filters = useMemo(
    () => ({ state: stateFilter, search, ...dateRangeParams(range) }),
    [stateFilter, search, range],
  );

  const list = usePagedList<AdminCustomer>(
    (page, limit) => customerService.page(listParams(page, limit, filters)),
    [filters],
    PAGE,
  );

  const rows = useMemo(() => list.items.map(toRow), [list.items]);

  const visible = useMemo(
    () => (sort === 'trips' ? [...rows].sort((a, b) => b.tripCount - a.tripCount) : rows),
    [rows, sort],
  );

  const total = Number(list.meta?.total ?? rows.length);
  const active = rows.filter(row => row.tripCount > 0).length;

  const exporter = useListExport({
    title: 'Customers',
    fileBase: 'SMT-customers',
    buildTable: async () =>
      customerExportTable(
        await fetchAllPages((page, limit) => customerService.page(listParams(page, limit, filters))),
      ),
  });

  const openCustomer = useCallback(
    (id: string) => navigation.navigate('CustomerDetails', { customerId: id }),
    [navigation],
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Customers"
        subtitle={
          exporter.busy
            ? 'Preparing export…'
            : `${total} account${total === 1 ? '' : 's'} · ${active} active`
        }
        showBack
        onBackPress={navigation.goBack}
        rightIcon="download"
        rightAccessibilityLabel="Export customers"
        onRightPress={exporter.start}
      />

      <View style={styles.searchWrap}>
        <View style={styles.search}>
          <Icon name="search" size={16} color={palette.slate400} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search company, contact, email, mobile..."
            placeholderTextColor={palette.slate400}
            style={styles.searchInput}
            accessibilityLabel="Search customers"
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

      {/* Sort strip */}
      <View style={styles.sortStrip}>
        <Select
          options={STATE_OPTIONS}
          value={stateFilter}
          onChange={setStateFilter}
          marginBottom={0}
          containerStyle={styles.stateSelect}
          style={styles.sortControl}
        />
        <Select
          options={SORTS}
          value={sort}
          onChange={setSort}
          marginBottom={0}
          containerStyle={styles.sortSelect}
          style={styles.sortControl}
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
        refreshControl={
          <RefreshControl refreshing={list.refreshing} onRefresh={list.refetch} />
        }
      >
        <ListState
          loading={list.loading}
          error={list.error}
          empty={visible.length === 0}
          what="customers"
          emptyIcon="building-2"
          emptyHint={
            search || stateFilter !== 'all' || range.preset !== 'all'
              ? 'No customers match these filters.'
              : undefined
          }
          onRetry={list.refetch}
        />

        {visible.map(customer => (
          <Card
            key={customer.id}
            padding={11}
            onPress={() => openCustomer(customer.id)}
            accessibilityLabel={`${customer.company}, ${customer.trips}`}
          >
            <View style={styles.row}>
              <View style={[styles.tile, { backgroundColor: customer.tileBg }]}>
                <Text style={[styles.tileText, { color: customer.tileColor }]}>
                  {customer.initials}
                </Text>
              </View>

              <View style={styles.body}>
                {/* Real company names run long; they ellipsize rather than
                    reflow the card. */}
                <Text style={styles.company} numberOfLines={1}>
                  {customer.company}
                </Text>
                <Text style={styles.contact} numberOfLines={1}>
                  {customer.contact}
                </Text>
                {customer.place ? (
                  <View style={styles.placeRow}>
                    <Icon name="map-pin" size={10} color={palette.slate400} />
                    <Text style={styles.place} numberOfLines={1}>
                      {customer.place}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.footer}>
                  <Text
                    style={
                      customer.tripsTone === 'gold'
                        ? styles.tripsGold
                        : styles.tripsMuted
                    }
                  >
                    {customer.trips}
                  </Text>
                  <View
                    style={
                      customer.pill === 'ACTIVE' ? styles.pillGold : styles.pillNew
                    }
                  >
                    <Text style={styles.pillText}>{customer.pill}</Text>
                  </View>
                </View>
              </View>
            </View>
          </Card>
        ))}

        {!list.loading ? (
          <LoadMoreFooter
            caption={showingLine(rows.length, total, 'customers')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
          />
        ) : null}
      </Content>

      <Pressable
        onPress={() => navigation.navigate('AddCustomer')}
        accessibilityRole="button"
        accessibilityLabel="Add customer"
        style={({ pressed }) => [styles.fabWrap, pressed && styles.pressed]}
      >
        <LinearGradient
          colors={gradients.gold as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.fab}
        >
          <Icon name="plus" size={22} color={palette.navy} />
        </LinearGradient>
      </Pressable>
    </Screen>
  );
};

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
    marginHorizontal: s(8),
    ...font(11, '600', { color: palette.navy }),
  },

  sortStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: s(10),
    paddingHorizontal: s(12),
  },
  stateSelect: { flex: 1, marginRight: s(8) },
  sortSelect: { width: s(104) },
  sortControl: {
    paddingVertical: s(4),
    paddingHorizontal: s(8),
    borderRadius: radius.sm,
  },

  contentTop: { paddingTop: s(10) },

  row: { flexDirection: 'row', alignItems: 'center' },
  tile: {
    width: s(38),
    height: s(38),
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  tileText: font(12, '800'),
  body: { flex: 1, minWidth: 0 },
  company: font(12, '800', { color: palette.navy }),
  contact: font(9, '400', { color: palette.slate500 }),
  placeRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(2) },
  place: { ...font(8.5, '600', { color: palette.slate500 }), marginLeft: s(3), flexShrink: 1 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: s(4),
  },
  tripsGold: font(9, '800', { color: palette.gold }),
  tripsMuted: font(9, '800', { color: palette.slate500 }),
  pillGold: {
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldSoft,
    borderRadius: radius.sm,
  },
  pillNew: {
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldTint,
    borderRadius: radius.sm,
  },
  pillText: font(8, '800', { color: palette.goldText }),

  fabWrap: { position: 'absolute', bottom: s(20), right: s(20) },
  fab: {
    width: s(54),
    height: s(54),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.vehicleSelected,
  },

  pressed: { opacity: 0.8 },
});
