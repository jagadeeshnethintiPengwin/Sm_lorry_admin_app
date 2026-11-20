import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  ALL_TIME,
  AppHeader,
  Card,
  Content,
  DateFilter,
  Icon,
  IconWell,
  ListState,
  Screen,
  dateRangeParams,
  type DateRange,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { LoadMoreFooter } from '@components/fleet/LoadMoreFooter';
import { MetricGrid, type Metric } from '@components/fleet/RecordPanel';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { usePagedList } from '@hooks/usePagedList';
import { recordService } from '@services/fleetRecords.service';
import {
  revenueOf,
  tripCountsOf,
  tripDay,
  tripRoute,
  tripStatusMeta,
  type HistoryTrip,
  type TripTone,
} from '@utils/fleetRecords';
import { nearBottom, showingLine } from '@utils/paging';
import { rupeesShort } from '@utils/money';

/**
 * A lorry's or a driver's trip history — the web profile's Trips tab.
 *
 *   lifetime tally (total / delivered / in transit / cancelled, and revenue
 *   for a lorry) · date window · the trips, newest first, each opening its
 *   trip screen · the next page as the list nears its end
 *
 * The tally is the record's whole history whatever the window — the server
 * scopes `meta.counts` to the lorry or driver, not the filter — so narrowing
 * the dates shortens the list without making the lorry look idle.
 */
type Rt = RouteProp<RootStackParamList, 'FleetTrips'>;

const PAGE = 20;

const TONE: Record<TripTone, { bg: string; fg: string; icon: IconName }> = {
  navy: { bg: palette.navyTint, fg: palette.navy, icon: 'clock' },
  gold: { bg: palette.goldTint, fg: palette.gold, icon: 'truck' },
  green: { bg: palette.greenTint, fg: palette.green, icon: 'check-circle-2' },
  red: { bg: palette.redTint, fg: palette.red, icon: 'x' },
};

export const FleetTripsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const { owner, id, label } = params;
  const [range, setRange] = useState<DateRange>(ALL_TIME);

  const list = usePagedList<HistoryTrip>(
    (page, limit) =>
      recordService.tripHistory(owner, id, { page, limit, ...dateRangeParams(range) }),
    [owner, id, range.from, range.to],
    PAGE,
  );

  const counts = useMemo(() => tripCountsOf(list.meta), [list.meta]);
  const metrics = useMemo<Metric[]>(() => {
    const base: Metric[] = [
      { label: 'Total', value: String(counts.all), icon: 'package-search' },
      { label: 'Delivered', value: String(counts.delivered), icon: 'check-circle-2', color: palette.green },
      { label: 'In Transit', value: String(counts.inTransit), icon: 'activity', color: palette.gold },
      { label: 'Scheduled', value: String(counts.scheduled), icon: 'clock' },
      { label: 'Cancelled', value: String(counts.cancelled), icon: 'x', color: palette.red },
    ];
    if (owner === 'vehicle') {
      base.push({
        label: 'Revenue',
        value: rupeesShort(revenueOf(list.meta)),
        icon: 'credit-card',
        color: palette.green,
        onPress: () =>
          navigation.navigate('VehicleRevenue', { vehicleId: id, label }),
      });
    }
    return base;
  }, [counts, id, label, list.meta, navigation, owner]);

  const openTrip = useCallback(
    (tripId: string) => navigation.navigate('TripDetails', { tripId }),
    [navigation],
  );

  const total = Number(list.meta?.total ?? list.items.length);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Trip History"
        subtitle={label}
        showBack
        onBackPress={navigation.goBack}
      />

      <DateFilter range={range} onChange={setRange} label="Raised" />

      <Content
        padding={12}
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
        {!list.loading && !list.error ? (
          <View style={styles.metrics}>
            <MetricGrid metrics={metrics} />
          </View>
        ) : null}

        <ListState
          loading={list.loading}
          error={list.error}
          empty={list.items.length === 0}
          what="trips"
          emptyIcon="clipboard-list"
          emptyHint={
            range.preset === 'all' ? 'No trips yet.' : 'No trips in these dates.'
          }
          onRetry={list.refetch}
        />

        {list.items.map(trip => {
          const meta = tripStatusMeta(trip.status, trip);
          const tone = TONE[meta.tone];
          return (
            <Card
              key={trip.id}
              padding={10}
              onPress={() => openTrip(trip.id)}
              accessibilityLabel={`Trip ${trip.reference}, ${meta.label}, ${tripRoute(trip)}`}
            >
              <View style={styles.row}>
                <IconWell
                  icon={tone.icon}
                  size={34}
                  iconSize={16}
                  backgroundColor={tone.bg}
                  color={tone.fg}
                  borderRadius={radius.lg}
                />
                <View style={styles.body}>
                  <View style={styles.head}>
                    <Text style={styles.ref} numberOfLines={1}>
                      #{trip.reference}
                    </Text>
                    <View style={[styles.pill, { backgroundColor: tone.bg }]}>
                      <Text style={[styles.pillText, { color: tone.fg }]}>{meta.label}</Text>
                    </View>
                  </View>
                  <Text style={styles.route} numberOfLines={1}>
                    {tripRoute(trip)}
                  </Text>
                  <View style={styles.metaRow}>
                    <Text style={styles.meta}>{tripDay(trip)}</Text>
                    {owner === 'driver' && trip.vehicle?.registration ? (
                      <View style={styles.reg}>
                        <Icon name="truck" size={10} color={palette.gold} />
                        <Text style={styles.regText} numberOfLines={1}>
                          {trip.vehicle.registration}
                        </Text>
                      </View>
                    ) : null}
                    {/* A long name yields; it never pushes the row off the card. */}
                    {owner === 'vehicle' && trip.driver?.user?.name ? (
                      <Text style={[styles.meta, styles.shrink]} numberOfLines={1}>
                        {' '}
                        · {trip.driver.user.name}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <Icon name="chevron-right" size={14} color={palette.slate300} />
              </View>
            </Card>
          );
        })}

        {!list.loading ? (
          <LoadMoreFooter
            caption={showingLine(list.items.length, total, 'trips')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
          />
        ) : null}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  metrics: { marginBottom: s(10) },
  row: { flexDirection: 'row', alignItems: 'center' },
  body: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  head: { flexDirection: 'row', alignItems: 'center' },
  ref: { ...font(12, '800', { color: palette.navy }), flexShrink: 1 },
  pill: {
    flexShrink: 0,
    marginLeft: s(6),
    paddingVertical: s(1.5),
    paddingHorizontal: s(6),
    borderRadius: radius.sm,
  },
  pillText: font(7.5, '800', { letterSpacing: 0.3 }),
  route: { ...font(9.5, '600', { color: palette.slate500 }), marginTop: s(2) },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(3) },
  meta: font(8.5, '700', { color: palette.slate400 }),
  shrink: { flexShrink: 1, minWidth: 0 },
  reg: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingVertical: s(1),
    paddingHorizontal: s(5),
    borderRadius: radius.xs,
    backgroundColor: palette.surfaceAlt,
  },
  regText: { ...font(8.5, '800', { color: palette.navy }), marginLeft: s(3), flexShrink: 1 },
});
