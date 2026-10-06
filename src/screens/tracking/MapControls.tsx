import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { IconName } from '@components/common/Icon';
import { LegendTruck } from '@components/map';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

import { controlColumns } from './helpers';
import type { LegendEntry } from './legend';
import { RoundButton, floating } from './ui';

/**
 * The round map buttons down the right edge, and the legend they open.
 *
 * The column is laid out for the room it actually has (`controlColumns`): on
 * a short phone with a vehicle card open, the buttons that would run under
 * the card wrap into a second column instead.
 */
export type MapControl = {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
};

const BUTTON = 40;
const SPACING = 8;

type Props = {
  top: number;
  /** Height free between the top chrome and whatever is below the column. */
  available: number;
  controls: MapControl[];
  legendOpen: boolean;
  legend: LegendEntry[];
};

export const MapControls: React.FC<Props> = memo(
  ({ top, available, controls, legendOpen, legend }) => {
    const columns = useMemo(
      () => controlColumns(controls.length, available, s(BUTTON), s(SPACING)),
      [controls.length, available],
    );
    if (!columns.length) {
      return null;
    }
    const width = columns.length * s(BUTTON) + (columns.length - 1) * s(SPACING);
    return (
      <>
        <View style={[styles.columns, { top }]} pointerEvents="box-none">
          {columns.map((column, c) => (
            <View
              key={column.join('-')}
              style={c > 0 ? styles.columnSpacer : null}
              pointerEvents="box-none"
            >
              {column.map((index, r) => {
                const control = controls[index];
                return (
                  <RoundButton
                    key={control.key}
                    icon={control.icon}
                    label={control.label}
                    onPress={control.onPress}
                    active={control.active}
                    size={BUTTON}
                    style={r > 0 ? styles.rowSpacer : null}
                  />
                );
              })}
            </View>
          ))}
        </View>

        {legendOpen ? (
          <Legend
            entries={legend}
            style={{ top, right: s(12) + width + s(SPACING), maxHeight: Math.max(available, s(160)) }}
          />
        ) : null}
      </>
    );
  },
);

/* ================================================================ legend */

/*
 * The legend's entries — fixed per view, or worked out from what is drawn
 * (`historyLegend`, `tripsLegend`) — live in `./legend`, pure and tested.
 */
export { LEGENDS, TRIP_LEGEND, type LegendEntry } from './legend';

/** A row of three dots — a stretch the GPS was silent on. */
const DotsSwatch: React.FC<{ color: string }> = ({ color }) => (
  <View style={styles.swatchDots}>
    {[0, 1, 2].map(i => (
      <View key={i} style={[styles.swatchDot, { backgroundColor: color }]} />
    ))}
  </View>
);

/** A dashed line — road guessed across a GPS silence. */
const DashesSwatch: React.FC<{ color: string }> = ({ color }) => (
  <View style={styles.swatchDots}>
    {[0, 1, 2].map(i => (
      <View key={i} style={[styles.swatchDash, { backgroundColor: color }]} />
    ))}
  </View>
);

const Legend: React.FC<{ entries: LegendEntry[]; style: object }> = ({ entries, style }) => (
  <View style={[floating.card, styles.legend, style]} accessibilityLabel="Map legend">
    <Text style={styles.legendTitle}>LEGEND</Text>
    {entries.map((entry, index) => (
      <View key={entry.label} style={[styles.legendRow, index > 0 ? styles.legendRowSpacer : null]}>
        <View style={styles.legendSwatchBox}>
          {entry.shape === 'truck' ? (
            // The map's own truck, small and on its side so it fits the row.
            <LegendTruck colour={entry.color} scale={0.42} />
          ) : entry.shape === 'dots' ? (
            <DotsSwatch color={entry.color} />
          ) : entry.shape === 'dashes' ? (
            <DashesSwatch color={entry.color} />
          ) : (
            <View
              style={[
                entry.shape === 'line'
                  ? styles.swatchLine
                  : entry.shape === 'pin'
                    ? styles.swatchPin
                    : styles.swatchBadge,
                { backgroundColor: entry.color },
              ]}
            />
          )}
        </View>
        <Text style={styles.legendText}>{entry.label}</Text>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  columns: {
    position: 'absolute',
    right: s(12),
    // The first column is the rightmost; the rest wrap to its left.
    flexDirection: 'row-reverse',
    alignItems: 'flex-start',
  },
  columnSpacer: { marginRight: s(SPACING) },
  rowSpacer: { marginTop: s(SPACING) },

  legend: {
    position: 'absolute',
    width: s(176),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    overflow: 'hidden',
  },
  legendTitle: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  legendRow: { flexDirection: 'row', alignItems: 'center' },
  legendRowSpacer: { marginTop: s(7) },
  legendSwatchBox: {
    width: s(18),
    alignItems: 'center',
    marginRight: s(8),
  },
  swatchDots: { flexDirection: 'row', alignItems: 'center' },
  swatchDot: {
    width: s(3.5),
    height: s(3.5),
    borderRadius: radius.full,
    marginHorizontal: s(1),
  },
  swatchDash: {
    width: s(4.5),
    height: s(2.5),
    borderRadius: s(1),
    marginHorizontal: s(0.75),
  },
  swatchBadge: {
    width: s(10),
    height: s(10),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.white,
  },
  swatchPin: {
    width: s(12),
    height: s(12),
    borderRadius: radius.full,
    borderWidth: s(2),
    borderColor: palette.white,
  },
  swatchLine: { width: s(18), height: s(3.5), borderRadius: radius.full },
  legendText: { ...font(9.5, '700', { color: palette.navy }), flex: 1 },
});
