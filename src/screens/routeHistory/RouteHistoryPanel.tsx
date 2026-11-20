import React, { memo, useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { Button } from '@components/buttons/Button';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { MapSignals } from '@utils/gpsSignals';
import { PATH_BLUE, STOP_COLOURS } from '@utils/mapGraphics';
import {
  kmText,
  lengthTone,
  longestStop,
  orderStops,
  placeOf,
  spanLabel,
  stopWhen,
  timelineText,
  type RouteHistory,
  type RouteHistorySegment,
  type RouteHistoryStop,
} from '@utils/routeHistory';

import { historyFacts, historyLegend, type LegendEntry } from '../tracking/legend';
import { GpsPointsToggle } from './GpsPointsToggle';
import { BLUE_TINT, RUNNING, STOPPED, TONE_STYLE } from './tones';

/**
 * Everything under the route history's map, WheelsEye-style: the totals
 * ("41.55 km · Running (1 hr 45 min)", "10 stops · Stopped (14 hrs 21 min)"
 * — tap the stops card for the Stops tab), "Play route", then a Timeline |
 * Stops switch. The timeline lists every stretch newest first — a green ▲
 * for driving, a red ■ for a stop; the stops tab lists only where the lorry
 * stood, newest or longest first. A stop's row picks it on the map.
 *
 * Rows report where they sit (`onRowLayout`) so a stop picked on the map can
 * be scrolled into view here; the list is a direct child of the panel, whose
 * own top is the scroll content's.
 */

export type HistoryView = 'timeline' | 'stops';

type Props = {
  history: RouteHistory;
  /** The picked stop's number. */
  picked: number | null;
  onPickStop: (stop: RouteHistoryStop) => void;
  /** "Play route", when there is a replay to play. */
  onPlay: (() => void) | null;
  /** Where the list starts in the panel, and each stop row within it. */
  onListLayout?: (y: number) => void;
  onRowLayout?: (number: number, y: number) => void;
  /** The driver's reason for a stop, when they logged a halt there. */
  noteFor?: (stop: RouteHistoryStop) => string | null;
  /**
   * The planned road still to complete is drawn ahead of the lorry (a trip
   * still running) — the legend keys it "To complete".
   */
  hasRoad?: boolean;
  /**
   * The key to the map's lines and pins under the totals. Off where the map
   * carries its own legend (the live map's legend button).
   */
  showLegend?: boolean;
  /**
   * The history's GPS points and the optional "Show GPS points" switch over
   * them (off by default), under the totals. The legend never keys them — the
   * map's line legend is only "Completed" and "To complete". Without
   * `onShowPoints` there is no switch here (the live map's sheet header
   * carries it).
   */
  signals?: MapSignals | null;
  showPoints?: boolean;
  onShowPoints?: (next: boolean) => void;
};

export const RouteHistoryPanel: React.FC<Props> = memo(
  ({
    history,
    picked,
    onPickStop,
    onPlay,
    onListLayout,
    onRowLayout,
    noteFor,
    hasRoad = false,
    showLegend = true,
    signals = null,
    showPoints = false,
    onShowPoints,
  }) => {
    const [view, setView] = useState<HistoryView>('timeline');
    const [longestFirst, setLongestFirst] = useState(false);
    const { summary, stops, segments } = history;
    const hasStops = stops.length > 0;
    const showStops = view === 'stops' && hasStops;
    // The web panel's map legend: each key only when the map has it.
    const legend = useMemo(
      () => historyLegend(historyFacts(hasRoad, stops.length)),
      [hasRoad, stops.length],
    );

    const listLayout = useCallback(
      (event: LayoutChangeEvent) => onListLayout?.(event.nativeEvent.layout.y),
      [onListLayout],
    );

    return (
      <View>
        {/* The totals */}
        <View style={styles.cards}>
          <View style={[styles.card, styles.kmCard]} accessible accessibilityLabel={`${kmText(summary.km)} kilometres, running ${spanLabel(summary.runningMinutes)}`}>
            <Text style={styles.cardValue} numberOfLines={1}>{`${kmText(summary.km)} km`}</Text>
            <Text style={styles.cardLabel} numberOfLines={1}>
              {`Running (${spanLabel(summary.runningMinutes)})`}
            </Text>
          </View>
          <Pressable
            onPress={() => hasStops && setView('stops')}
            accessibilityRole="button"
            accessibilityLabel={`${summary.stops} ${summary.stops === 1 ? 'stop' : 'stops'}, stopped ${spanLabel(summary.stoppedMinutes)}. List every stop`}
            style={({ pressed }) => [
              styles.card,
              styles.cardSpaced,
              showStops ? styles.stopsCardOn : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={styles.cardValue} numberOfLines={1}>
              {`${summary.stops} ${summary.stops === 1 ? 'stop' : 'stops'}`}
            </Text>
            <Text style={styles.cardLabel} numberOfLines={1}>
              {`Stopped (${spanLabel(summary.stoppedMinutes)})`}
            </Text>
          </Pressable>
        </View>

        {onPlay ? (
          <Button
            label="Play route"
            variant="outline"
            icon="play"
            iconSize={13}
            padding={8}
            fontSize={11}
            gap={6}
            borderColor={palette.gray200}
            onPress={onPlay}
            style={styles.play}
          />
        ) : null}

        {onShowPoints ? (
          <GpsPointsToggle
            signals={signals}
            shown={showPoints}
            onChange={onShowPoints}
            style={styles.points}
          />
        ) : null}

        {/* What the map's lines and pins mean — each only when the map has it. */}
        {showLegend && history.path.length > 1 ? (
          <View style={styles.legend} accessibilityLabel="Map legend">
            {legend.map(entry => (
              <LegendItem key={entry.label} entry={entry} />
            ))}
          </View>
        ) : null}

        {hasStops ? (
          <View style={styles.tabs} accessibilityRole="tablist">
            {(
              [
                ['timeline', 'Timeline'],
                ['stops', `Stops (${stops.length})`],
              ] as const
            ).map(([key, label], index) => {
              const on = (key === 'stops') === showStops;
              return (
                <Pressable
                  key={key}
                  onPress={() => setView(key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={label}
                  style={[styles.tab, index > 0 ? styles.tabSpaced : null, on ? styles.tabOn : null]}
                >
                  <Text style={on ? styles.tabTextOn : styles.tabText}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {showStops ? (
          <StopsList
            stops={stops}
            picked={picked}
            onPickStop={onPickStop}
            longestFirst={longestFirst}
            onToggleOrder={() => setLongestFirst(v => !v)}
            onListLayout={listLayout}
            onRowLayout={onRowLayout}
            noteFor={noteFor}
          />
        ) : (
          <View style={styles.timeline} onLayout={listLayout} testID="route-timeline">
            {segments.map((segment, index) => (
              <TimelineRow
                key={`${segment.kind}-${segment.startedAt}`}
                segment={segment}
                last={index === segments.length - 1}
                picked={segment.kind === 'stop' && segment.number === picked}
                onPickStop={onPickStop}
                onRowLayout={onRowLayout}
                note={segment.kind === 'stop' && noteFor ? noteFor(segment) : null}
              />
            ))}
          </View>
        )}
      </View>
    );
  },
);
RouteHistoryPanel.displayName = 'RouteHistoryPanel';

/* ================================================================ timeline */

const TimelineRow: React.FC<{
  segment: RouteHistorySegment;
  last: boolean;
  picked: boolean;
  onPickStop: (stop: RouteHistoryStop) => void;
  onRowLayout?: (number: number, y: number) => void;
  /** The driver's reason, under a stop's place. */
  note?: string | null;
}> = memo(({ segment, last, picked, onPickStop, onRowLayout, note }) => {
  const text = timelineText(segment);
  const isStop = segment.kind === 'stop';
  const colour = isStop ? STOPPED : RUNNING;
  const body = (
    <>
      <View style={styles.rowHead}>
        <Text style={[styles.rowTitle, { color: colour }]} numberOfLines={1}>
          {text.title}
        </Text>
        <View style={styles.duration}>
          <Text style={styles.durationText}>{text.duration}</Text>
        </View>
      </View>
      <Text style={styles.rowDetail} numberOfLines={isStop ? 3 : 1}>
        {text.detail}
      </Text>
      {note ? (
        <Text style={styles.note} numberOfLines={2}>
          {`Driver: ${note}`}
        </Text>
      ) : null}
      <Text style={styles.rowWhen}>{text.when}</Text>
    </>
  );
  return (
    <View
      style={styles.row}
      onLayout={
        isStop && onRowLayout
          ? event => onRowLayout(segment.number, event.nativeEvent.layout.y)
          : undefined
      }
    >
      {/* The rail: an icon per row, joined by a line */}
      <View style={styles.rail}>
        {!last ? <View style={styles.railLine} /> : null}
        {isStop ? <View style={styles.square} /> : <View style={styles.triangle} />}
      </View>
      {isStop ? (
        <Pressable
          // Always a pick, never a toggle: the stop the map is on flies back into view.
          onPress={() => onPickStop(segment)}
          accessibilityRole="button"
          accessibilityState={{ selected: picked }}
          accessibilityLabel={`${text.title}, ${text.duration}, ${text.detail}${
            note ? `, driver: ${note}` : ''
          }. Show on the map`}
          style={({ pressed }) => [
            styles.rowBody,
            picked ? styles.rowBodyOn : null,
            pressed ? styles.rowPressed : null,
          ]}
        >
          {body}
        </Pressable>
      ) : (
        <View style={styles.rowBody}>{body}</View>
      )}
    </View>
  );
});
TimelineRow.displayName = 'TimelineRow';

/* ================================================================ stops */

const StopsList: React.FC<{
  stops: RouteHistoryStop[];
  picked: number | null;
  onPickStop: (stop: RouteHistoryStop) => void;
  longestFirst: boolean;
  onToggleOrder: () => void;
  onListLayout: (event: LayoutChangeEvent) => void;
  onRowLayout?: (number: number, y: number) => void;
  noteFor?: (stop: RouteHistoryStop) => string | null;
}> = memo(
  ({ stops, picked, onPickStop, longestFirst, onToggleOrder, onListLayout, onRowLayout, noteFor }) => {
  const longest = longestStop(stops);
  const ordered = useMemo(() => orderStops(stops, longestFirst), [stops, longestFirst]);
  return (
    <>
      <View style={styles.stopsHead}>
        {longest ? (
          <Text style={styles.longest} numberOfLines={1}>
            {'Longest: '}
            <Text style={styles.longestStop}>{`Stop ${longest.number}`}</Text>
            {` · ${spanLabel(longest.minutes)}`}
          </Text>
        ) : null}
        <Pressable
          onPress={onToggleOrder}
          hitSlop={s(8)}
          accessibilityRole="button"
          accessibilityLabel={longestFirst ? 'Newest first' : 'Longest first'}
        >
          <Text style={styles.order}>{longestFirst ? 'Newest first' : 'Longest first'}</Text>
        </Pressable>
      </View>
      <View onLayout={onListLayout} testID="route-stops">
        {ordered.map(stop => {
          const on = stop.number === picked;
          const tone = TONE_STYLE[lengthTone(stop.minutes, stop.ongoing)];
          const note = noteFor ? noteFor(stop) : null;
          return (
            <View
              key={stop.number}
              onLayout={
                onRowLayout ? event => onRowLayout(stop.number, event.nativeEvent.layout.y) : undefined
              }
            >
              <Pressable
                onPress={() => onPickStop(stop)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Stop ${stop.number}, ${spanLabel(stop.minutes)}, ${placeOf(stop)}. Show on the map`}
                style={({ pressed }) => [
                  styles.stopRow,
                  on ? styles.stopRowOn : null,
                  pressed ? styles.rowPressed : null,
                ]}
              >
                <View
                  style={[
                    styles.stopBadge,
                    { backgroundColor: stop.ongoing ? STOP_COLOURS.ongoing : STOP_COLOURS.done },
                  ]}
                >
                  <Text style={styles.stopBadgeText}>{stop.number}</Text>
                </View>
                <View style={styles.stopBody}>
                  <Text style={styles.stopPlace} numberOfLines={2}>
                    {placeOf(stop)}
                  </Text>
                  <Text style={styles.stopWhen}>{stopWhen(stop)}</Text>
                  {note ? (
                    <Text style={styles.note} numberOfLines={2}>
                      {`Driver: ${note}`}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.lengthPill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.lengthText, { color: tone.fg }]}>{spanLabel(stop.minutes)}</Text>
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>
    </>
  );
  },
);
StopsList.displayName = 'StopsList';

/* ================================================================ legend */

const LegendItem: React.FC<{ entry: LegendEntry }> = ({ entry }) => (
  <View style={styles.legendItem}>
    <View style={styles.swatch}>
      {entry.shape === 'pin' ? (
        <View style={[styles.swatchPin, { backgroundColor: entry.color }]} />
      ) : entry.shape === 'badge' ? (
        <View style={[styles.swatchBadge, { backgroundColor: entry.color }]} />
      ) : (
        <View style={[styles.swatchLine, { backgroundColor: entry.color }]} />
      )}
    </View>
    <Text style={styles.legendText}>{entry.label}</Text>
  </View>
);

/* ================================================================ styles */

const RAIL = s(14);
const TRIANGLE = s(5);

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },

  cards: { flexDirection: 'row' },
  card: {
    flex: 1,
    minWidth: 0,
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.gray200,
    backgroundColor: palette.white,
  },
  cardSpaced: { marginLeft: s(8) },
  kmCard: { borderColor: PATH_BLUE, backgroundColor: BLUE_TINT },
  stopsCardOn: { borderColor: STOPPED, backgroundColor: palette.redTint },
  cardValue: font(12.5, '800', { color: palette.navy }),
  cardLabel: { ...font(8.5, '700', { color: palette.slate500 }), marginTop: s(2) },

  play: { marginTop: s(8) },
  points: { marginTop: s(8) },

  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: s(8) },
  legendItem: { flexDirection: 'row', alignItems: 'center', marginRight: s(10), marginTop: s(2) },
  swatch: { flexDirection: 'row', alignItems: 'center', width: s(18), marginRight: s(4) },
  swatchLine: { width: s(18), height: s(4), borderRadius: s(2) },
  swatchPin: {
    width: s(9),
    height: s(9),
    marginLeft: s(4),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.white,
  },
  swatchBadge: {
    width: s(8),
    height: s(8),
    marginLeft: s(5),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.white,
  },
  legendText: font(8, '700', { color: palette.slate500 }),

  tabs: {
    flexDirection: 'row',
    marginTop: s(10),
    padding: s(2),
    borderRadius: radius.lg,
    backgroundColor: palette.screenBg,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: s(6), borderRadius: radius.md },
  tabSpaced: { marginLeft: s(2) },
  tabOn: {
    backgroundColor: palette.white,
    shadowColor: palette.black,
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  tabText: font(10, '800', { color: palette.slate500 }),
  tabTextOn: font(10, '800', { color: palette.navy }),

  timeline: { marginTop: s(10) },
  row: { flexDirection: 'row' },
  rail: { width: RAIL, alignItems: 'center', marginRight: s(8) },
  railLine: {
    position: 'absolute',
    top: s(18),
    bottom: 0,
    left: (RAIL - s(2)) / 2,
    width: s(2),
    borderRadius: s(1),
    backgroundColor: palette.slate300,
  },
  square: {
    width: s(9),
    height: s(9),
    marginTop: s(8),
    borderRadius: s(2),
    backgroundColor: STOPPED,
  },
  /* A ▲ drawn with borders — the running stretch's mark. */
  triangle: {
    width: 0,
    height: 0,
    marginTop: s(7),
    borderLeftWidth: TRIANGLE,
    borderRightWidth: TRIANGLE,
    borderBottomWidth: s(9),
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: RUNNING,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    marginBottom: s(8),
    paddingVertical: s(5),
    paddingHorizontal: s(7),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: 'transparent',
  },
  rowBodyOn: { backgroundColor: palette.redTint, borderColor: STOPPED },
  rowPressed: { backgroundColor: palette.screenBg },
  rowHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  rowTitle: { ...font(11, '800'), marginRight: s(6), flexShrink: 1 },
  duration: {
    paddingHorizontal: s(5),
    paddingVertical: s(1.5),
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    backgroundColor: palette.surfaceAlt,
  },
  durationText: font(8.5, '700', { color: palette.slate700 }),
  rowDetail: {
    ...font(9.5, '600', { color: palette.slate700, lineHeight: 1.35 }),
    marginTop: s(3),
  },
  rowWhen: { ...font(8.5, '500', { color: palette.slate500 }), marginTop: s(3) },
  note: { ...font(9, '800', { color: palette.goldText, lineHeight: 1.35 }), marginTop: s(2) },

  stopsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(10),
    marginBottom: s(6),
  },
  longest: { ...font(9, '700', { color: palette.slate500 }), flexShrink: 1, marginRight: s(8) },
  longestStop: font(9, '800', { color: palette.navy }),
  order: font(9, '800', { color: PATH_BLUE }),
  stopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(6),
    paddingVertical: s(8),
    paddingHorizontal: s(9),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  stopRowOn: { borderColor: STOPPED, backgroundColor: palette.redTint },
  stopBadge: {
    width: s(20),
    height: s(20),
    marginTop: s(1),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopBadgeText: font(8.5, '800', { color: palette.white }),
  stopBody: { flex: 1, minWidth: 0, marginHorizontal: s(8) },
  stopPlace: font(10, '700', { color: palette.slate800, lineHeight: 1.35 }),
  stopWhen: { ...font(8.5, '500', { color: palette.slate500 }), marginTop: s(2) },
  lengthPill: { paddingHorizontal: s(6), paddingVertical: s(2), borderRadius: radius.sm },
  lengthText: font(8.5, '800'),
});
