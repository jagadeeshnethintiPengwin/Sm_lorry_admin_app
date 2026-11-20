import React, { memo, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@components/index';
import { useDriverStatuses } from '@hooks/useDriverStatuses';
import { driverService } from '@services/fleet.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  WARNING_COLOURS,
  appStatusView,
  freshestStatus,
  type DriverAppStatus,
} from '@utils/driverStatus';

/**
 * One driver app's state in a line — a dot and its words — the driver's duty
 * first, then the phone: "Online · App open", "Online · In background",
 * "Online · Phone service tracking", "Online · No signal since 20:09",
 * "Offline · App open", "Offline"; then a small chip for each thing on the phone working against tracking. The
 * web panel's `DriverAppStatusLine`: same words, same colours. Renders nothing
 * without a status (an older server).
 */
export const DriverAppStatusLine: React.FC<{
  status: DriverAppStatus | null | undefined;
  /** Chips only — the card already says the same thing in its own line. */
  hideLabel?: boolean;
  style?: StyleProp<ViewStyle>;
}> = memo(({ status, hideLabel = false, style }) => {
  const view = appStatusView(status);
  if (!view || (hideLabel && view.warnings.length === 0)) {
    return null;
  }
  return (
    <View
      style={[styles.line, style]}
      accessible
      accessibilityLabel={[
        hideLabel ? null : `Driver app: ${view.label}`,
        ...view.warnings.map(w => w.label),
        view.detail,
      ]
        .filter(Boolean)
        .join('. ')}
      testID={`app-status-${view.kind}`}
    >
      {hideLabel ? null : (
        <View style={styles.labelBox}>
          <View
            style={[
              styles.dot,
              { borderColor: view.colour },
              view.outline ? null : { backgroundColor: view.colour },
            ]}
          />
          <Text style={[styles.label, { color: view.colour }]} numberOfLines={1}>
            {view.label}
          </Text>
        </View>
      )}
      {view.warnings.map(warning => (
        <View
          key={warning.label}
          style={[styles.chip, { backgroundColor: WARNING_COLOURS[warning.level].bg }]}
        >
          <Text style={[styles.chipText, { color: WARNING_COLOURS[warning.level].fg }]}>
            {warning.label}
          </Text>
        </View>
      ))}
    </View>
  );
});

/** How often a detail screen re-reads `drivers/:id/status` behind the pushes. */
const STATUS_POLL_MS = 15_000;

/**
 * One driver's app, kept current on a detail screen (a trip, a driver): read
 * from `drivers/:id/status`, re-read every 15 s, and moved at once by every
 * `driver-status` push — the web panel's `DriverAppCard`. Starts from
 * `initial` (the record's own `appStatus`); shows nothing while the server
 * has said nothing, and two failed reads stop the polling. A tap spells out
 * the app version and the phone.
 */
export const DriverAppCard: React.FC<{
  driverId: string | null | undefined;
  initial?: DriverAppStatus | null;
  style?: StyleProp<ViewStyle>;
}> = ({ driverId, initial, style }) => {
  const live = useDriverStatuses(Boolean(driverId));
  const [read, setRead] = useState<{ id: string; status: DriverAppStatus | null; at: number } | null>(
    null,
  );
  useEffect(() => {
    if (!driverId) {
      return;
    }
    let active = true;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      // Inside the chain, so even a read that cannot start counts as a failed one.
      Promise.resolve()
        .then(() => driverService.appStatus(driverId))
        .then(status => {
          if (!active) {
            return;
          }
          failures = 0;
          setRead({ id: driverId, status: status ?? null, at: Date.now() });
          timer = setTimeout(load, STATUS_POLL_MS);
        })
        .catch(() => {
          failures += 1;
          if (active && failures < 2) {
            timer = setTimeout(load, STATUS_POLL_MS);
          }
        });
    };
    load();
    return () => {
      active = false;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [driverId]);

  if (!driverId) {
    return null;
  }
  const own = read && read.id === driverId ? read : null;
  const polled = own?.status ?? initial ?? null;
  const status = polled
    ? freshestStatus(polled, own?.at ?? 0, live)
    : (live[driverId]?.status ?? null);
  const view = appStatusView(status);
  if (!view) {
    return null;
  }
  return (
    <Pressable
      onPress={
        view.detail ? () => Alert.alert('Driver app', view.detail ?? undefined) : undefined
      }
      accessibilityRole={view.detail ? 'button' : undefined}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null, style]}
      testID="driver-app-card"
    >
      <View style={styles.well}>
        <Icon name="smartphone" size={14} color={palette.navy} />
      </View>
      <View style={styles.cardBody}>
        <Text style={styles.kicker}>DRIVER APP</Text>
        <DriverAppStatusLine status={status} />
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  labelBox: { flexDirection: 'row', alignItems: 'center', marginRight: s(5), marginVertical: s(1) },
  dot: {
    width: s(7),
    height: s(7),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    marginRight: s(4),
  },
  label: font(9.5, '800'),
  chip: {
    paddingHorizontal: s(5),
    paddingVertical: s(1),
    borderRadius: radius.full,
    marginRight: s(4),
    marginVertical: s(1),
  },
  chipText: font(8, '800'),
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  pressed: { opacity: 0.85 },
  well: {
    width: s(28),
    height: s(28),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.navyTint,
    marginRight: s(9),
  },
  cardBody: { flex: 1, minWidth: 0 },
  kicker: { ...font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }), marginBottom: s(2) },
});
