import React from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Card,
  Content,
  Icon,
  IconWell,
  ListState,
  Screen,
} from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
import { recordService } from '@services/fleetRecords.service';
import type { VehicleRevenue } from '@utils/fleetRecords';
import { rupees } from '@utils/money';
import { formatDate } from '@utils/documentDates';

/**
 * What a lorry has earned — the web profile's Revenue tab.
 *
 *   TOTAL REVENUE card (sum, delivered-trip count, a chip per month, newest
 *   first) · one line per delivered trip (reference, route · date, fare),
 *   each opening its trip
 *
 * Revenue is booked when a trip is delivered, at the booking's fare — the
 * same basis the invoice report and the profile's metric use, so the three
 * agree.
 */
type Rt = RouteProp<RootStackParamList, 'VehicleRevenue'>;

export const VehicleRevenueScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const { data, loading, refreshing, error, refetch } = useApi<VehicleRevenue>(
    () => recordService.vehicleRevenue(params.vehicleId),
    [params.vehicleId],
  );
  /*
   * The lists read defensively: the service hands the reply over as sent, and
   * an older server (or a lorry with no history) that leaves either list out
   * would otherwise crash the screen on `.length`.
   */
  const byMonth = data?.byMonth ?? [];
  const entries = data?.entries ?? [];
  const count = Number(data?.count ?? 0);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Revenue"
        subtitle={params.label}
        showBack
        onBackPress={navigation.goBack}
      />
      <Content
        padding={12}
        safeBottom
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} />}
      >
        <ListState
          loading={loading}
          error={error}
          empty={!data}
          what="the revenue"
          onRetry={refetch}
        />

        {data ? (
          <>
            <Card padding={12}>
              <Text style={styles.kicker}>TOTAL REVENUE</Text>
              <Text style={styles.total}>{rupees(data.total)}</Text>
              <Text style={styles.count}>
                {count} delivered trip{count === 1 ? '' : 's'}
              </Text>
              {byMonth.length > 0 ? (
                <View style={styles.chips}>
                  {byMonth.map(m => (
                    <View key={m.month} style={styles.chip}>
                      <Text style={styles.chipText}>
                        {m.label} · {rupees(m.amount)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>

            {entries.length === 0 ? (
              <Card padding={16}>
                <View style={styles.empty}>
                  <IconWell
                    icon="credit-card"
                    size={36}
                    iconSize={17}
                    backgroundColor={palette.greenTint}
                    color={palette.green}
                    borderRadius={radius.lg}
                  />
                  <Text style={styles.emptyTitle}>No revenue yet</Text>
                  <Text style={styles.emptyText}>
                    Revenue is booked when this lorry delivers a trip.
                  </Text>
                </View>
              </Card>
            ) : (
              <Card padding={0} clip>
                {entries.map((entry, index) => (
                  <Pressable
                    key={entry.tripId}
                    onPress={() => navigation.navigate('TripDetails', { tripId: entry.tripId })}
                    accessibilityRole="button"
                    accessibilityLabel={`Trip ${entry.reference}, ${rupees(entry.amount)}`}
                    style={({ pressed }) => [
                      index > 0 && styles.entryDivider,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.entryRow}>
                      <IconWell
                        icon="credit-card"
                        size={30}
                        iconSize={14}
                        backgroundColor={palette.greenTint}
                        color={palette.green}
                        borderRadius={radius.md}
                      />
                      <View style={styles.entryBody}>
                        <Text style={styles.entryRef}>#{entry.reference}</Text>
                        <Text style={styles.entrySub} numberOfLines={1}>
                          {[[entry.from, entry.to].filter(Boolean).join(' → '), formatDate(entry.at)]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                      <Text style={styles.entryAmount}>{rupees(entry.amount)}</Text>
                      <Icon name="chevron-right" size={13} color={palette.slate300} />
                    </View>
                  </Pressable>
                ))}
              </Card>
            )}
          </>
        ) : null}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  kicker: font(8.5, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  total: { ...font(22, '800', { color: palette.navy }), marginTop: s(3) },
  count: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(2) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(10) },
  chip: {
    marginRight: s(6),
    marginBottom: s(6),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
    backgroundColor: palette.greenTint,
  },
  chipText: font(9, '700', { color: palette.navy }),
  empty: { alignItems: 'center' },
  emptyTitle: { ...font(11, '800', { color: palette.navy }), marginTop: s(8) },
  emptyText: {
    ...font(9.5, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(3),
    textAlign: 'center',
  },
  pressed: { opacity: 0.7 },
  entryDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
  },
  entryBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  entryRef: font(11, '800', { color: palette.red }),
  entrySub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  entryAmount: { ...font(11.5, '800', { color: palette.navy }), marginRight: s(4) },
});
