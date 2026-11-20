import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@components/common/Icon';
import { useGpsSignals, useNow, type GpsSignalsSubject } from '@hooks/useGpsSignals';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import { TONE_COLOURS, istToday, liveSignalLine } from '@utils/gpsSignals';

/**
 * The live card's one line — "Last GPS signal 40 s ago · 5-min coverage
 * today 92%" — the web panel's `LiveSignalLine`. Read when the card opens
 * and once a minute after; red once the newest signal is over five minutes
 * old.
 *
 * Whose signals: the driver's today when the driver is known, else the
 * trip's window ("this trip"); neither, and there is nothing to read. Says
 * nothing while it loads, when the server has no signals read, or when the
 * read fails — the card already says how fresh the position is.
 */
export const LiveSignalLine: React.FC<{
  driverId?: string | null;
  tripId?: string | null;
  /** Off (another view on show, a closed card): reads nothing. */
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}> = memo(({ driverId = null, tripId = null, active = true, style }) => {
  const today = istToday();
  const subject = useMemo<GpsSignalsSubject | null>(
    () =>
      !active
        ? null
        : driverId
          ? { kind: 'driver', driverId, day: today }
          : tripId
            ? { kind: 'trip', tripId }
            : null,
    [active, driverId, tripId, today],
  );
  const { signals, error } = useGpsSignals(subject);
  // Nothing rather than an age that may no longer be true.
  if (!signals || error || !subject) {
    return null;
  }
  return (
    <LiveSignalText
      summary={signals.summary}
      scope={subject.kind === 'driver' ? 'today' : 'trip'}
      style={style}
    />
  );
});
LiveSignalLine.displayName = 'LiveSignalLine';

/** The words themselves, on their own clock so the age counts up. */
const LiveSignalText: React.FC<{
  summary: Parameters<typeof liveSignalLine>[0];
  scope: 'today' | 'trip';
  style?: StyleProp<ViewStyle>;
}> = ({ summary, scope, style }) => {
  const now = useNow(1000);
  const line = liveSignalLine(summary, now, scope);
  const colour = line.alert ? TONE_COLOURS.red.fg : palette.slate700;
  return (
    <View
      style={[styles.row, style]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={line.text}
      testID="live-signal-line"
    >
      <Icon name="signal" size={11} color={colour} />
      <Text style={[styles.text, { color: colour }]} numberOfLines={1}>
        {line.text}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  text: { ...font(9.5, '700'), flex: 1, marginLeft: s(5) },
});
