import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  loadLine,
  shipmentTone,
  type CustomerShipment,
} from '@utils/customerRecords';
import { amountOf, rupees } from '@utils/money';

/**
 * One of a customer's shipments: its reference (and the trip it became), the
 * route and load, the fare it was billed at, and where it stands — the row
 * the web profile's Shipments tab draws.
 */
const TONE = {
  green: { bg: palette.greenTint, fg: palette.green },
  gold: { bg: palette.goldTint, fg: palette.goldText },
  red: { bg: palette.redTint, fg: palette.red },
  navy: { bg: palette.navyTint, fg: palette.navy },
} as const;

export type ShipmentRowProps = {
  shipment: CustomerShipment;
  onPress: () => void;
  divider?: boolean;
};

const ShipmentRowComponent: React.FC<ShipmentRowProps> = ({ shipment, onPress, divider }) => {
  const tone = TONE[shipmentTone(shipment.status)];
  const load = loadLine(shipment);
  const fare = shipment.fareEstimate != null ? amountOf(shipment.fareEstimate) : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${shipment.reference}, ${shipment.pickupPlace} to ${shipment.dropPlace}, ${shipment.status}`}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
    >
      <View style={styles.body}>
        <View style={styles.head}>
          <Text style={styles.ref}>#{shipment.reference}</Text>
          {shipment.trip ? (
            <View style={styles.trip}>
              <Icon name="truck" size={9} color={palette.navy} />
              <Text style={styles.tripText}>Trip #{shipment.trip.reference}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.route} numberOfLines={1}>
          {shipment.pickupPlace} → {shipment.dropPlace}
        </Text>
        {load ? <Text style={styles.load}>{load}</Text> : null}
      </View>
      <View style={styles.side}>
        <Text style={styles.fare}>{fare === null ? '—' : rupees(fare)}</Text>
        <View style={[styles.pill, { backgroundColor: tone.bg }]}>
          <Text style={[styles.pillText, { color: tone.fg }]}>
            {String(shipment.status ?? '').replace(/_/g, ' ')}
          </Text>
        </View>
      </View>
    </Pressable>
  );
};

export const ShipmentRow = memo(ShipmentRowComponent);
ShipmentRow.displayName = 'ShipmentRow';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.white,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  pressed: { opacity: 0.7 },
  body: { flex: 1, minWidth: 0, marginRight: s(8) },
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  ref: font(11, '800', { color: palette.red }),
  trip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingVertical: s(1),
    paddingHorizontal: s(5),
    borderRadius: radius.xs,
    backgroundColor: palette.navyTint,
  },
  tripText: { ...font(8, '800', { color: palette.navy }), marginLeft: s(3) },
  route: { ...font(9.5, '600', { color: palette.slate700 }), marginTop: s(2) },
  load: { ...font(8.5, '500', { color: palette.slate500 }), marginTop: s(1) },
  side: { alignItems: 'flex-end' },
  fare: font(11, '800', { color: palette.navy }),
  pill: {
    marginTop: s(4),
    paddingVertical: s(1.5),
    paddingHorizontal: s(6),
    borderRadius: radius.sm,
  },
  pillText: font(7.5, '800', { letterSpacing: 0.3 }),
});
