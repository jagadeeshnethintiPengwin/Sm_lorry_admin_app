import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from './Icon';
import { useOfficeWatch } from '@hooks/useOfficeWatch';
import { officeWatch } from '@services/officeWatch';
import { buzz } from '@services/vibrate';
import { navigationRef } from '@navigation/navigationRef';
import {
  freshAlerts,
  pruneSilenced,
  ringing,
  separationDetail,
  separationKey,
  type Separation,
} from '@utils/separations';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/**
 * The office's alarm for a driver who is not with their lorry — the web
 * panel's buzzer, on the phone.
 *
 * The push rings the alarm tone once, on a locked phone. With the app open
 * there is no tray sound at all, and a one-off five-second banner is easy to
 * miss while reading something else. This stays: a red card per open alert,
 * on every screen, buzzing when an alert first appears and again every thirty
 * seconds until someone silences it — and it goes by itself when the API
 * closes the alert (the driver is back with the lorry, or the trip ended).
 *
 * Mounted once above the navigator. It also starts the app's one background
 * poller, which the pending-bookings badge reads as well.
 */
const REPEAT_MS = 30_000;
/** More than this and the cards would cover the screen they sit over. */
const MAX_CARDS = 2;

const SeparationAlarmComponent: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { separations } = useOfficeWatch();
  const [silenced, setSilenced] = useState<ReadonlySet<string>>(new Set());
  /*
   * Starts empty rather than "not read yet", deliberately: an alert already
   * open when the app comes up buzzes on the first read, as the web buzzer
   * does. The push may have rung while the phone was locked, but the operator
   * opening the app now is exactly who should be told again.
   */
  const known = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    officeWatch.start();
    return () => officeWatch.stop();
  }, []);

  useEffect(() => {
    const { fresh, known: next } = freshAlerts(known.current, separations);
    known.current = next;
    if (fresh.length > 0) {
      buzz();
    }
    /* A closed episode can never ring again; its silence is dropped. */
    setSilenced(prev => {
      const pruned = pruneSilenced(prev, separations);
      return pruned.size === prev.size ? prev : pruned;
    });
  }, [separations]);

  const active = useMemo(
    () => ringing(separations, silenced),
    [separations, silenced],
  );

  // Keep buzzing, gently, while an alert is unanswered and the app is in front.
  useEffect(() => {
    if (active.length === 0) {
      return;
    }
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        buzz();
      }
    }, REPEAT_MS);
    return () => clearInterval(timer);
  }, [active.length]);

  const silence = useCallback((alert: Separation) => {
    setSilenced(prev => new Set(prev).add(separationKey(alert)));
  }, []);

  const open = useCallback((alert: Separation) => {
    if (navigationRef.isReady()) {
      navigationRef.navigate('TripDetails', { tripId: alert.tripId });
    }
  }, []);

  if (active.length === 0) {
    return null;
  }

  const shown = active.slice(0, MAX_CARDS);
  const more = active.length - shown.length;

  return (
    <View
      style={[styles.wrap, { top: insets.top + s(6) }]}
      pointerEvents="box-none"
      accessibilityLiveRegion="assertive"
    >
      {shown.map((alert, index) => (
        <View
          key={separationKey(alert)}
          style={[styles.card, index > 0 && styles.cardGap]}
          accessibilityRole="alert"
        >
          <View style={styles.iconWell}>
            <Icon name="alert-triangle" size={14} color={palette.white} />
          </View>

          <View style={styles.body}>
            {/*
              * Two lines, not one: beside the View trip / Silence column a
              * 360dp phone has room for barely "Driver away from the lorry",
              * and the ellipsis ate the trip reference — the one part that
              * says which trip is ringing.
              */}
            <Text style={styles.title} numberOfLines={2}>
              Driver away from the lorry · #{alert.reference}
            </Text>
            <Text style={styles.detail} numberOfLines={3}>
              {separationDetail(alert)} Check the driver is with the lorry.
            </Text>
            {index === shown.length - 1 && more > 0 ? (
              <Text style={styles.more}>
                +{more} more {more === 1 ? 'trip' : 'trips'} with the same alarm
              </Text>
            ) : null}
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={() => open(alert)}
              accessibilityRole="button"
              accessibilityLabel={`View trip ${alert.reference}`}
              style={({ pressed }) => [styles.view, pressed && styles.pressed]}
            >
              <Text style={styles.viewText}>View trip</Text>
            </Pressable>
            <Pressable
              onPress={() => silence(alert)}
              accessibilityRole="button"
              accessibilityLabel={`Silence the alarm for ${alert.reference}`}
              style={({ pressed }) => [
                styles.silence,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="bell-off" size={11} color={palette.white} />
              <Text style={styles.silenceText}>Silence</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: s(10),
    right: s(10),
    // Under the notification banner (1000), which is gone in five seconds;
    // above every screen, sheet and tab bar.
    zIndex: 900,
    elevation: 11,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(10),
    paddingHorizontal: s(11),
    backgroundColor: '#b91c1c',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
    ...shadows.elevatedCard,
  },
  cardGap: { marginTop: s(6) },
  iconWell: {
    width: s(26),
    height: s(26),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    marginRight: s(9),
  },
  body: { flex: 1, minWidth: 0, marginRight: s(8) },
  title: font(11, '800', { color: palette.white }),
  detail: {
    ...font(9, '600', { color: 'rgba(255,255,255,0.9)', lineHeight: 1.4 }),
    marginTop: s(2),
  },
  more: {
    ...font(9, '800', { color: palette.goldSoft }),
    marginTop: s(4),
  },
  actions: { alignItems: 'stretch' },
  view: {
    paddingVertical: s(5),
    paddingHorizontal: s(9),
    borderRadius: radius.sm,
    backgroundColor: palette.white,
    alignItems: 'center',
  },
  viewText: font(9, '800', { color: '#b91c1c' }),
  silence: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(5),
    paddingVertical: s(5),
    paddingHorizontal: s(9),
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.6)',
  },
  silenceText: {
    ...font(9, '700', { color: palette.white }),
    marginLeft: s(4),
  },
  pressed: { opacity: 0.8 },
});

export const SeparationAlarm = memo(SeparationAlarmComponent);
SeparationAlarm.displayName = 'SeparationAlarm';
