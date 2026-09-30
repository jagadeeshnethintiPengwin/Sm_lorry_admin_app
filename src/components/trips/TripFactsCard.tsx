import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@components/common/Card';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import { loadFacts, vehicleFacts, type FactRow } from '@utils/tripFacts';

/**
 * LOAD & VEHICLE — what is on the lorry and what the lorry is.
 *
 * The material, the declared and the actually-loaded weight, the pickup date
 * and the booking it came from; then the appointed truck's type, capacity,
 * make and model. The web panel's "Load & route" and "Appointed vehicle"
 * cards: the app showed a plate and a type and nothing about the load, so the
 * commonest question on the phone — "is that the twelve tons of steel?" —
 * could not be answered from it.
 */
const Rows: React.FC<{ rows: FactRow[] }> = ({ rows }) => (
  <View style={styles.grid}>
    {rows.map((row, index) => (
      <View
        key={row.label}
        style={[styles.cell, index % 2 === 0 ? styles.cellLeft : null]}
      >
        <Text style={styles.label}>{row.label.toUpperCase()}</Text>
        <Text style={styles.value} numberOfLines={2}>
          {row.value}
        </Text>
      </View>
    ))}
  </View>
);

export const TripFactsCard: React.FC<{ trip: unknown }> = memo(({ trip }) => {
  const load = useMemo(() => loadFacts(trip), [trip]);
  const vehicle = useMemo(() => vehicleFacts(trip), [trip]);
  return (
    <>
      <Text style={styles.section}>LOAD &amp; VEHICLE</Text>
      <Card padding={12}>
        <Rows rows={load} />
        {vehicle.length ? (
          <View style={styles.split}>
            <Text style={styles.sub}>APPOINTED VEHICLE</Text>
            <Rows rows={vehicle} />
          </View>
        ) : null}
      </Card>
    </>
  );
});
TripFactsCard.displayName = 'TripFactsCard';

const styles = StyleSheet.create({
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '50%', paddingVertical: s(5) },
  cellLeft: { paddingRight: s(8) },
  label: font(8, '800', { color: palette.slate500, letterSpacing: 0.6 }),
  value: { ...font(11, '800', { color: palette.navy }), marginTop: s(2) },
  split: {
    marginTop: s(8),
    paddingTop: s(8),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  sub: {
    ...font(8.5, '800', { color: palette.goldText, letterSpacing: 0.8 }),
    marginBottom: s(2),
  },
});
