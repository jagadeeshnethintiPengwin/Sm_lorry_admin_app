import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { IconName } from '@components/common/Icon';
import { ROUTE_COLORS } from '@components/common/TwoToneRoute';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { FLEET_TONE, SOURCE_META } from '@utils/liveFleet';

import { REPLAY_PALETTE, UNIT_TRAIL_COLOUR, controlColumns } from './helpers';
import type { TrackingView } from './types';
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

export type LegendEntry = {
  label: string;
  /** A rounded square (a puck), a dot (a badge) or a line swatch. */
  shape: 'puck' | 'badge' | 'line' | 'pin';
  color: string;
};

const onRoute: LegendEntry = {
  label: FLEET_TONE.moving.legend,
  shape: 'puck',
  color: FLEET_TONE.moving.color,
};
const atStop: LegendEntry = {
  label: FLEET_TONE.parked.legend,
  shape: 'puck',
  color: FLEET_TONE.parked.color,
};
const inYard: LegendEntry = {
  label: FLEET_TONE.yard.legend,
  shape: 'puck',
  color: FLEET_TONE.yard.color,
};
const noSignal: LegendEntry = {
  label: FLEET_TONE.no_signal.legend,
  shape: 'puck',
  color: FLEET_TONE.no_signal.color,
};
/* A picked trip's planned road: driven, then still to go. */
const routeCovered: LegendEntry = {
  label: 'Route · covered',
  shape: 'line',
  color: ROUTE_COLORS.completed,
};
const routeRemaining: LegendEntry = {
  label: 'Route · remaining',
  shape: 'line',
  color: ROUTE_COLORS.remaining,
};
const lorryGps: LegendEntry = {
  label: 'Tracked · Lorry GPS',
  shape: 'badge',
  color: SOURCE_META.tracker.color,
};

/**
 * The key for each view, drawn from the same tables the markers are.
 *
 * "On the road" is the web panel's legend in its order — on route, at stop,
 * route line, the two feed badges — plus the two states this app also draws:
 * no signal, and delivered. The unit and replay views add what they draw.
 */
export const LEGENDS: Record<TrackingView, LegendEntry[]> = {
  trips: [
    onRoute,
    atStop,
    inYard,
    routeCovered,
    routeRemaining,
    lorryGps,
    { label: 'Tracked · Driver mobile', shape: 'badge', color: SOURCE_META.app.color },
    noSignal,
    {
      label: FLEET_TONE.delivered.legend,
      shape: 'puck',
      color: FLEET_TONE.delivered.color,
    },
  ],
  units: [
    onRoute,
    atStop,
    inYard,
    noSignal,
    lorryGps,
    {
      label: 'Last known position',
      shape: 'badge',
      color: SOURCE_META['last-known'].color,
    },
    { label: "Day's trail", shape: 'line', color: UNIT_TRAIL_COLOUR },
    // A unit whose lorry is on a trip also draws that trip's road.
    routeCovered,
    routeRemaining,
    { label: 'Stop', shape: 'pin', color: palette.gold },
    { label: 'Stop · still there', shape: 'pin', color: palette.red },
  ],
  replay: [
    onRoute,
    atStop,
    {
      label: 'Recorded trail · one colour per lorry',
      shape: 'line',
      color: REPLAY_PALETTE[0],
    },
  ],
};

/** The single-trip screen: the fleet key, plus the halts it pins. */
export const TRIP_LEGEND: LegendEntry[] = [
  ...LEGENDS.trips,
  { label: 'Halt', shape: 'pin', color: palette.gold },
  { label: 'Halt · still there', shape: 'pin', color: palette.red },
];

const Legend: React.FC<{ entries: LegendEntry[]; style: object }> = ({ entries, style }) => (
  <View style={[floating.card, styles.legend, style]} accessibilityLabel="Map legend">
    <Text style={styles.legendTitle}>LEGEND</Text>
    {entries.map((entry, index) => (
      <View key={entry.label} style={[styles.legendRow, index > 0 ? styles.legendRowSpacer : null]}>
        <View style={styles.legendSwatchBox}>
          <View
            style={[
              entry.shape === 'puck'
                ? styles.swatchPuck
                : entry.shape === 'line'
                  ? styles.swatchLine
                  : entry.shape === 'pin'
                    ? styles.swatchPin
                    : styles.swatchBadge,
              { backgroundColor: entry.color },
            ]}
          />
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
  swatchPuck: {
    width: s(13),
    height: s(13),
    borderRadius: s(4),
    borderWidth: s(1.5),
    borderColor: palette.white,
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
