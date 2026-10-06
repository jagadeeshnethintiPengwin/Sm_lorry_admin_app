import React, { memo } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { PATH_BLUE, STOP_COLOURS } from '@utils/mapGraphics';
import {
  istStamp,
  lengthTone,
  mapsLink,
  spanLabel,
  type RouteHistoryStop,
} from '@utils/routeHistory';

import { useAreaName } from '../tracking/areaNames';
import { TONE_STYLE } from './tones';

/**
 * The card a picked stop opens over the map, the way a tracker's stoppage
 * pop-up works: how long the lorry stood there, where, from when to when
 * (India time), the driver's reason when they logged one, its coordinates
 * with a way into Google Maps — and the stop before and after a tap away.
 * The web panel's `StopDetailCard`.
 *
 * A stop sent without a place (a halt the GPS watch spotted never carries
 * one) has it looked up once for its spot — "17.52, 82.81" tells nobody
 * where the lorry stood.
 */
export const StopDetailCard: React.FC<{
  stop: RouteHistoryStop;
  /** How many stops the map has, for "Stop 4 of 10". */
  total: number;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  onClose: () => void;
  /** The driver's reason, when they logged a halt here ("Lunch", "Tyre puncture"). */
  note?: string | null;
}> = memo(({ stop, total, onPrev, onNext, onClose, note }) => {
  const tone = TONE_STYLE[lengthTone(stop.minutes, stop.ongoing)];
  const badge = stop.ongoing ? STOP_COLOURS.ongoing : STOP_COLOURS.done;
  const looked = useAreaName(stop.place ? null : { lat: stop.lat, lng: stop.lng });
  const where =
    stop.place ?? (looked === undefined ? 'Finding the place…' : (looked ?? 'Place not known'));
  return (
    <View
      style={styles.card}
      accessibilityLabel={`Stop ${stop.number} details`}
      testID="stop-detail-card"
    >
      <View style={styles.head}>
        <View style={[styles.badge, { backgroundColor: badge }]}>
          <Text style={styles.badgeText}>{stop.number}</Text>
        </View>
        <View style={styles.headBody}>
          <Text style={styles.title} numberOfLines={1}>
            {stop.ongoing ? 'Stopped here now' : `Stop ${stop.number}`}
          </Text>
          <View style={styles.stoodRow}>
            <Text style={styles.stood}>{stop.ongoing ? 'Standing for ' : 'Stood for '}</Text>
            <View style={[styles.span, { backgroundColor: tone.bg }]}>
              <Text style={[styles.spanText, { color: tone.fg }]}>{spanLabel(stop.minutes)}</Text>
            </View>
          </View>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={s(10)}
          accessibilityRole="button"
          accessibilityLabel="Close stop details"
          style={({ pressed }) => [styles.close, pressed ? styles.pressed : null]}
        >
          <Icon name="x" size={13} color={palette.slate500} />
        </Pressable>
      </View>

      <View style={styles.placeRow}>
        <Icon name="map-pin" size={12} color={palette.red} />
        <Text style={styles.place} numberOfLines={2}>
          {where}
        </Text>
      </View>

      <View style={styles.times}>
        <View style={styles.timeCell}>
          <Text style={styles.timeLabel}>ARRIVED</Text>
          <Text style={styles.timeValue} numberOfLines={1}>
            {istStamp(stop.startedAt)}
          </Text>
        </View>
        <View style={[styles.timeCell, styles.timeCellSpaced]}>
          <Text style={styles.timeLabel}>LEFT</Text>
          {stop.ongoing ? (
            <Text style={[styles.timeValue, styles.stillHere]}>Still here</Text>
          ) : (
            <Text style={styles.timeValue} numberOfLines={1}>
              {istStamp(stop.endedAt)}
            </Text>
          )}
        </View>
      </View>

      {note ? (
        <View style={styles.note}>
          <Text style={styles.noteText} numberOfLines={2}>{`Driver: ${note}`}</Text>
        </View>
      ) : null}

      <View style={styles.coordRow}>
        <Text style={styles.coords} numberOfLines={1}>
          {`${stop.lat.toFixed(5)}, ${stop.lng.toFixed(5)}`}
        </Text>
        <Pressable
          onPress={() => Linking.openURL(mapsLink(stop.lat, stop.lng)).catch(() => undefined)}
          hitSlop={s(8)}
          accessibilityRole="link"
          accessibilityLabel="Open this stop in Maps"
          style={({ pressed }) => [styles.mapsLink, pressed ? styles.pressed : null]}
        >
          <Text style={styles.mapsText}>Open in Maps</Text>
          <Icon name="external-link" size={11} color={PATH_BLUE} />
        </Pressable>
      </View>

      <View style={styles.nav}>
        <Pressable
          onPress={onPrev ?? undefined}
          disabled={!onPrev}
          hitSlop={s(6)}
          accessibilityRole="button"
          accessibilityLabel="Previous stop"
          accessibilityState={{ disabled: !onPrev }}
          style={({ pressed }) => [styles.navButton, !onPrev ? styles.navOff : null, pressed ? styles.pressed : null]}
        >
          <Icon name="chevron-left" size={13} color={palette.navy} />
          <Text style={styles.navText}>Prev</Text>
        </Pressable>
        <Text style={styles.count}>{`Stop ${stop.number} of ${total}`}</Text>
        <Pressable
          onPress={onNext ?? undefined}
          disabled={!onNext}
          hitSlop={s(6)}
          accessibilityRole="button"
          accessibilityLabel="Next stop"
          accessibilityState={{ disabled: !onNext }}
          style={({ pressed }) => [styles.navButton, !onNext ? styles.navOff : null, pressed ? styles.pressed : null]}
        >
          <Text style={styles.navText}>Next</Text>
          <Icon name="chevron-right" size={13} color={palette.navy} />
        </Pressable>
      </View>
    </View>
  );
});
StopDetailCard.displayName = 'StopDetailCard';

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  card: {
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    paddingTop: s(10),
    ...shadows.elevatedCard,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: s(10) },
  badge: {
    width: s(22),
    height: s(22),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: font(9.5, '800', { color: palette.white }),
  headBody: { flex: 1, minWidth: 0, marginLeft: s(8) },
  title: font(11.5, '800', { color: palette.navy }),
  stoodRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(2) },
  stood: font(8.5, '700', { color: palette.slate500 }),
  span: { paddingHorizontal: s(4), paddingVertical: s(1), borderRadius: radius.xs },
  spanText: font(8.5, '800'),
  close: {
    width: s(24),
    height: s(24),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: s(6),
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(8),
    paddingHorizontal: s(10),
  },
  place: {
    ...font(10, '600', { color: palette.slate700, lineHeight: 1.35 }),
    flex: 1,
    marginLeft: s(5),
  },
  times: {
    flexDirection: 'row',
    marginTop: s(8),
    marginHorizontal: s(10),
    paddingVertical: s(6),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
    backgroundColor: palette.screenBg,
  },
  timeCell: { flex: 1, minWidth: 0 },
  timeCellSpaced: { marginLeft: s(8) },
  timeLabel: font(7, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  timeValue: { ...font(9.5, '800', { color: palette.navy }), marginTop: s(1) },
  stillHere: { color: palette.red },
  note: {
    marginTop: s(7),
    marginHorizontal: s(10),
    paddingVertical: s(4),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
    backgroundColor: palette.goldTint,
  },
  noteText: font(9, '800', { color: palette.goldText }),
  coordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(7),
    paddingHorizontal: s(10),
  },
  coords: { ...font(8.5, '600', { color: palette.slate500 }), flexShrink: 1, marginRight: s(8) },
  mapsLink: { flexDirection: 'row', alignItems: 'center' },
  mapsText: { ...font(9, '800', { color: PATH_BLUE }), marginRight: s(3) },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(8),
    paddingHorizontal: s(4),
    paddingVertical: s(4),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
  },
  navOff: { opacity: 0.3 },
  navText: { ...font(9.5, '800', { color: palette.navy }), marginHorizontal: s(2) },
  count: font(9, '700', { color: palette.slate500 }),
});
