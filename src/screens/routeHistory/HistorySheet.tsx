import React, { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { MapSignals } from '@utils/gpsSignals';
import { PATH_BLUE } from '@utils/mapGraphics';
import {
  emptyHistoryText,
  kmText,
  spanLabel,
  type RouteHistory,
  type RouteHistoryStop,
} from '@utils/routeHistory';

import { GpsPointsToggle } from './GpsPointsToggle';
import { RouteHistoryPanel } from './RouteHistoryPanel';

/**
 * The route history in the live map's sheet — the web panel's Route History
 * column, which opens beside the map when a trip or a unit is picked: a
 * header that says what it is with its Close (the sheet's peek) and the
 * "Show GPS points" switch when the history carries points, and below it the
 * totals, Play route and the Timeline | Stops lists, or why there is nothing
 * to list.
 */

/** The sheet's peek while a history is open: what, the totals, and Close. */
export const HistorySheetHeader: React.FC<{
  /** `#SMT-101` or `AP31TE6165 · Today`. */
  subject: string;
  history: RouteHistory | null;
  loading: boolean;
  onClose: () => void;
  /** "Show GPS points" over the map's dots — shown only when the history has some. */
  showPoints?: boolean;
  onShowPoints?: (next: boolean) => void;
}> = memo(({ subject, history, loading, onClose, showPoints = true, onShowPoints }) => {
  const signals: MapSignals | null = history?.signals ?? null;
  const totals = history
    ? `${kmText(history.summary.km)} km · ${history.summary.stops} ${
        history.summary.stops === 1 ? 'stop' : 'stops'
      } · stopped ${spanLabel(history.summary.stoppedMinutes)}`
    : loading
      ? 'Reading the route…'
      : null;
  return (
    <View style={styles.headWrap}>
      <View style={styles.head}>
        <View style={styles.headIcon}>
          <Icon name="history" size={14} color={PATH_BLUE} />
        </View>
        <View style={styles.headBody}>
          <Text style={styles.headTitle} numberOfLines={1}>
            {`Route history · ${subject}`}
          </Text>
          {totals ? (
            <Text style={styles.headTotals} numberOfLines={1}>
              {totals}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={s(10)}
          accessibilityRole="button"
          accessibilityLabel="Close route history"
          style={({ pressed }) => [styles.close, pressed ? styles.pressed : null]}
        >
          <Text style={styles.closeText}>Close</Text>
          <Icon name="x" size={12} color={palette.navy} />
        </Pressable>
      </View>
      {onShowPoints ? (
        <GpsPointsToggle
          signals={signals}
          shown={showPoints}
          onChange={onShowPoints}
          style={styles.points}
        />
      ) : null}
    </View>
  );
});
HistorySheetHeader.displayName = 'HistorySheetHeader';

/** The sheet's body: the panel, or loading / the error / "coming soon" / empty. */
export const HistorySheetBody: React.FC<{
  history: RouteHistory | null;
  loading: boolean;
  error: string | null;
  missing: boolean;
  onRetry: () => void;
  kind: 'trip' | 'unit';
  picked: number | null;
  onPickStop: (stop: RouteHistoryStop) => void;
  onPlay: (() => void) | null;
  noteFor?: (stop: RouteHistoryStop) => string | null;
  hasRoad?: boolean;
}> = memo(
  ({ history, loading, error, missing, onRetry, kind, picked, onPickStop, onPlay, noteFor, hasRoad }) => {
    if (loading && !history) {
      return (
        <View style={styles.state}>
          <ActivityIndicator size="small" color={palette.navy} />
          <Text style={styles.stateText}>Reading the route…</Text>
        </View>
      );
    }
    if (!history && missing) {
      return (
        <View style={styles.state}>
          <Text style={styles.stateTitle}>Route history is coming soon</Text>
          <Text style={styles.stateText}>
            This server does not offer route history yet — it appears here once the server is
            updated.
          </Text>
        </View>
      );
    }
    if (!history && error) {
      return (
        <View style={styles.state}>
          <Text style={styles.stateTitle}>Could not load the route history</Text>
          <Text style={styles.stateText}>{error}</Text>
          <Pressable
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Try again"
            style={({ pressed }) => [styles.retry, pressed ? styles.pressed : null]}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    if (!history || history.segments.length === 0) {
      return (
        <View style={styles.state}>
          <Text style={styles.stateText}>{emptyHistoryText(kind)}</Text>
        </View>
      );
    }
    return (
      <View>
        {error ? (
          <Text style={styles.stale}>{`Could not refresh — showing the last read. ${error}`}</Text>
        ) : null}
        <RouteHistoryPanel
          history={history}
          picked={picked}
          onPickStop={onPickStop}
          onPlay={onPlay}
          noteFor={noteFor}
          hasRoad={hasRoad}
          // The live map's legend button carries the key.
          showLegend={false}
        />
      </View>
    );
  },
);
HistorySheetBody.displayName = 'HistorySheetBody';

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },

  headWrap: { paddingBottom: s(12) },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: s(2),
    paddingHorizontal: s(14),
  },
  points: { marginTop: s(10), marginHorizontal: s(14) },
  headIcon: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headBody: { flex: 1, minWidth: 0, marginHorizontal: s(9) },
  headTitle: font(11.5, '800', { color: PATH_BLUE }),
  headTotals: { ...font(9, '700', { color: palette.slate500 }), marginTop: s(2) },
  close: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
  },
  closeText: { ...font(9.5, '800', { color: palette.navy }), marginRight: s(4) },

  state: {
    alignItems: 'center',
    paddingVertical: s(20),
    paddingHorizontal: s(14),
    borderRadius: radius.xl,
    backgroundColor: palette.screenBg,
  },
  stateTitle: { ...font(11.5, '800', { color: palette.navy }), textAlign: 'center' },
  stateText: {
    ...font(9.5, '600', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(6),
    textAlign: 'center',
  },
  retry: {
    marginTop: s(10),
    paddingVertical: s(7),
    paddingHorizontal: s(14),
    borderRadius: radius.md,
    borderWidth: s(1.5),
    borderColor: palette.navy,
  },
  retryText: font(10, '800', { color: palette.navy }),
  stale: {
    ...font(8.5, '700', { color: palette.goldText, lineHeight: 1.35 }),
    marginBottom: s(8),
  },
});
