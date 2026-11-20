import React, { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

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
/** The legend card's width, in mock px. */
const LEGEND_WIDTH = 176;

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
    const { width: windowWidth } = useWindowDimensions();
    const columns = useMemo(
      () => controlColumns(controls.length, available, s(BUTTON), s(SPACING)),
      [controls.length, available],
    );
    if (!columns.length) {
      return null;
    }
    const width = columns.length * s(BUTTON) + (columns.length - 1) * s(SPACING);
    /*
     * The legend opens to the left of the buttons. On a short phone with a
     * card open the buttons wrap into a row of columns that can reach most
     * of the way across, and "left of them" was off the screen — so then it
     * drops under the buttons instead, against the right edge.
     */
    const beside = s(12) + width + s(SPACING);
    const rows = columns[0].length;
    const below = top + rows * s(BUTTON) + (rows - 1) * s(SPACING) + s(SPACING);
    const legendPlace =
      beside + s(LEGEND_WIDTH) + s(12) <= windowWidth
        ? { top, right: beside, maxHeight: Math.max(available, s(160)) }
        : {
            top: below,
            right: s(12),
            maxHeight: Math.max(available - (below - top), s(160)),
          };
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
          <Legend entries={legend} style={legendPlace} />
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

/*
 * The entries scroll inside the card: capped at the room beside the buttons, a
 * long key (the GPS units' ten) was cut off at the bottom with no way to read
 * the rest.
 */
const Legend: React.FC<{ entries: LegendEntry[]; style: object }> = ({ entries, style }) => (
  <View style={[floating.card, styles.legend, style]} accessibilityLabel="Map legend">
    <Text style={styles.legendTitle}>LEGEND</Text>
    <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
      {entries.map((entry, index) => (
        <View key={entry.label} style={[styles.legendRow, index > 0 ? styles.legendRowSpacer : null]}>
          <View style={styles.legendSwatchBox}>
            {entry.shape === 'truck' ? (
              // The map's own truck, small and on its side so it fits the row.
              <LegendTruck colour={entry.color} scale={0.42} />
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
    </ScrollView>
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
    width: s(LEGEND_WIDTH),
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
  // The line's look in small: the colour on its white casing.
  swatchLine: {
    width: s(18),
    height: s(5),
    borderRadius: radius.full,
    borderWidth: s(1),
    borderColor: palette.white,
    shadowColor: '#0f172a',
    shadowOpacity: 0.18,
    shadowRadius: 1.5,
    shadowOffset: { width: 0, height: 0.5 },
    elevation: 1,
  },
  legendText: { ...font(9.5, '700', { color: palette.navy }), flex: 1 },
});
