import React from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { AppHeader, Card, Content, ListState, Screen } from '@components/index';
import { ShipmentRow } from '@components/fleet/ShipmentRow';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
import { customerRecordService } from '@services/fleetRecords.service';
import type { CustomerShipments } from '@utils/customerRecords';
import { rupees } from '@utils/money';

/**
 * Every shipment a customer has booked — the web profile's Shipments tab.
 *
 *   TOTAL BILLED card · one row per booking (reference and its trip, route,
 *   load, fare, status), newest first, each opening the booking — or its trip
 *   once it has one
 *
 * The server sends the latest hundred; an account with more says so rather
 * than presenting the hundred as its whole history.
 */
type Rt = RouteProp<RootStackParamList, 'CustomerShipments'>;

const SERVER_CAP = 100;

export const CustomerShipmentsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const { data, loading, error, refreshing, refetch } = useApi<CustomerShipments>(
    () => customerRecordService.shipments(params.customerId),
    [params.customerId],
  );
  const items = data?.items ?? [];

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Shipments"
        subtitle={params.company}
        showBack
        onBackPress={navigation.goBack}
      />
      {/* Pulled to re-read — a booking raised meanwhile shows without leaving. */}
      <Content
        padding={12}
        safeBottom
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} />}
      >
        <ListState
          loading={loading}
          error={error}
          empty={!loading && items.length === 0}
          what="shipments"
          emptyIcon="package-search"
          emptyHint="Bookings this customer places will appear here."
          onRetry={refetch}
        />

        {data && items.length > 0 ? (
          <>
            <Card padding={12}>
              <View style={styles.summary}>
                <View>
                  <Text style={styles.kicker}>TOTAL BILLED</Text>
                  <Text style={styles.total}>{rupees(data.totalBilled)}</Text>
                </View>
                <Text style={styles.count}>
                  {items.length}
                  {items.length >= SERVER_CAP ? '+' : ''} booking
                  {items.length === 1 ? '' : 's'}
                </Text>
              </View>
            </Card>

            <Card padding={0} clip>
              {items.map((shipment, index) => (
                <ShipmentRow
                  key={shipment.id}
                  shipment={shipment}
                  divider={index > 0}
                  onPress={() =>
                    shipment.trip
                      ? navigation.navigate('TripDetails', { tripId: shipment.trip.id })
                      : navigation.navigate('BookingReview', { bookingId: shipment.id })
                  }
                />
              ))}
            </Card>

            {items.length >= SERVER_CAP ? (
              <Text style={styles.cap}>
                Showing the latest {SERVER_CAP} bookings. Older ones are on the
                Bookings board.
              </Text>
            ) : null}
          </>
        ) : null}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kicker: font(8.5, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  total: { ...font(20, '800', { color: palette.navy }), marginTop: s(2) },
  count: font(10, '700', { color: palette.slate500 }),
  cap: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    textAlign: 'center',
    marginTop: s(4),
  },
});
