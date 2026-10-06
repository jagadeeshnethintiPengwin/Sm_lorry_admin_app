import React, { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { MOTION_COLOURS, SOURCE_META } from '@utils/liveFleet';
import { STOP_COLOURS } from '@utils/mapGraphics';
import {
  REPLAY_SPEEDS,
  formatMinutes,
  formatReplayKm,
  fractionOf,
  istClock,
  istDay,
  sameIstDay,
  type Interval,
  type ReplayPosition,
  type ReplaySpeedKey,
  type ReplayStop,
} from '@utils/replay';

import { Scrubber } from '../tracking/Scrubber';
import { floating } from '../tracking/ui';

/**
 * The replay's controls, floated over the foot of the map:
 *
 *   the moment (IST) and which device saw it (or "no GPS" across a silence,
 *   where the line is the road guessed) · speed now · distance so far of
 *   the total · what the lorry is doing — the scrubber across the whole trip,
 *   stops marked on it in amber — play / pause and the five speeds — Skip
 *   stops, Follow lorry and the stops list, which opens here (tap a stop to
 *   jump to it).
 */
type Props = {
  now: number;
  start: number;
  end: number;
  position: ReplayPosition | null;
  /** On a stretch with no GPS readings — the road guessed, or none found. */
  quiet: boolean;
  soFarKm: number;
  totalKm: number;
  /** The stoppage the clock is in, if any. */
  inStop: ReplayStop | null;
  playing: boolean;
  onTogglePlay: () => void;
  speed: ReplaySpeedKey;
  onSpeed: (key: ReplaySpeedKey) => void;
  skipStops: boolean;
  onToggleSkip: () => void;
  following: boolean;
  onToggleFollow: () => void;
  marks: Interval[];
  onScrubStart: () => void;
  onScrub: (fraction: number) => void;
  onScrubEnd: (fraction: number) => void;
  stops: ReplayStop[];
  stopsOpen: boolean;
  onToggleStops: () => void;
  onJumpToStop: (stop: ReplayStop) => void;
  /** Tallest the open stops list may grow. */
  stopsMaxHeight: number;
  bottomInset: number;
  onHeight: (height: number) => void;
};

/** `10:42 AM`, or `Fri 9:05 PM` when the trip runs over more than one day. */
const edgeLabel = (t: number, multiDay: boolean) =>
  multiDay ? `${istDay(t).split(' ')[0]} ${istClock(t)}` : istClock(t);

const ToggleChip: React.FC<{
  icon: IconName;
  label: string;
  on: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  trailing?: IconName;
  spaced?: boolean;
}> = ({ icon, label, on, onPress, accessibilityLabel, trailing, spaced }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="switch"
    accessibilityState={{ checked: on }}
    accessibilityLabel={accessibilityLabel}
    hitSlop={4}
    style={({ pressed }) => [
      styles.toggle,
      on ? styles.toggleOn : null,
      spaced ? styles.toggleSpaced : null,
      pressed ? styles.pressed : null,
    ]}
  >
    <Icon name={icon} size={11} color={on ? palette.white : palette.navy} />
    <Text style={on ? styles.toggleTextOn : styles.toggleText} numberOfLines={1}>
      {label}
    </Text>
    {trailing ? (
      <Icon name={trailing} size={11} color={on ? palette.white : palette.slate500} />
    ) : null}
  </Pressable>
);

const StopRow: React.FC<{
  stop: ReplayStop;
  n: number;
  active: boolean;
  divided: boolean;
  /** The trip runs over more than one day — say which. */
  showDay: boolean;
  onPress: (stop: ReplayStop) => void;
}> = memo(({ stop, n, active, divided, showDay, onPress }) => (
  <Pressable
    onPress={() => onPress(stop)}
    accessibilityRole="button"
    accessibilityLabel={`Stop ${n}, ${formatMinutes(stop.minutes)}${
      stop.place ? ` at ${stop.place}` : ''
    }, from ${istClock(stop.from)}. Jump to it.`}
    style={({ pressed }) => [
      styles.stopRow,
      divided ? styles.stopRowDivided : null,
      active ? styles.stopRowActive : null,
      pressed ? styles.pressed : null,
    ]}
  >
    <View style={styles.stopNum}>
      <Text style={styles.stopNumText}>{n}</Text>
    </View>
    <View style={styles.stopBody}>
      <Text style={styles.stopTime} numberOfLines={1}>
        {`${istClock(stop.from)} – ${istClock(stop.to)}`}
        {showDay ? `  ·  ${istDay(stop.from)}` : ''}
      </Text>
      <Text style={styles.stopPlace} numberOfLines={1}>
        {stop.place ?? `${stop.lat.toFixed(4)}, ${stop.lng.toFixed(4)}`}
      </Text>
    </View>
    <View style={styles.stopDur}>
      <Text style={styles.stopDurText}>{formatMinutes(stop.minutes)}</Text>
    </View>
  </Pressable>
));

const ReplayPanelComponent: React.FC<Props> = ({
  now,
  start,
  end,
  position,
  quiet,
  soFarKm,
  totalKm,
  inStop,
  playing,
  onTogglePlay,
  speed,
  onSpeed,
  skipStops,
  onToggleSkip,
  following,
  onToggleFollow,
  marks,
  onScrubStart,
  onScrub,
  onScrubEnd,
  stops,
  stopsOpen,
  onToggleStops,
  onJumpToStop,
  stopsMaxHeight,
  bottomInset,
  onHeight,
}) => {
  const phase = position?.phase ?? 'before';
  const source = quiet
    ? { color: MOTION_COLOURS.not_reporting.colour }
    : position?.src === 'phone'
      ? SOURCE_META.app
      : SOURCE_META.tracker;
  // The web replay's words: waiting for the first position, past the last
  // one, stopped (a recorded stoppage) or merely standing still.
  const status =
    phase === 'moving'
      ? 'Moving'
      : phase === 'before'
        ? 'Waiting'
        : phase === 'after'
          ? 'Last position'
          : inStop
            ? `Stopped ${formatMinutes(inStop.minutes)}`
            : 'Standing still';
  // No reading yet, or none since — the web's "—" rather than a made-up 0.
  const atEdge = phase === 'before' || phase === 'after';
  const multiDay = !sameIstDay(start, end);
  const elapsed = formatMinutes((now - start) / 60_000);

  return (
    <View
      style={[styles.wrap, { paddingBottom: bottomInset + s(10) }]}
      onLayout={event => onHeight(Math.round(event.nativeEvent.layout.height))}
      pointerEvents="box-none"
    >
      <View style={[floating.card, styles.card]}>
        {/* The moment, and which device saw it. */}
        <View style={styles.readHead}>
          <View style={styles.readWhen}>
            <Text style={styles.clock} accessibilityLabel={`Replay time ${istClock(now)} IST`}>
              {istClock(now)}
            </Text>
            <Text style={styles.day}>{`${istDay(now)} · IST`}</Text>
          </View>
          {position ? (
            <View style={[styles.srcChip, { borderColor: source.color }]}>
              <View style={[styles.srcDot, { backgroundColor: source.color }]} />
              <Text style={styles.srcText}>
                {quiet ? 'NO GPS' : position.src === 'phone' ? 'DRIVER’S PHONE' : 'GPS BOX'}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={styles.statValue} numberOfLines={1}>
              {atEdge ? '—' : `${phase === 'moving' ? position?.speedKph ?? 0 : 0} km/h`}
            </Text>
            <Text style={styles.statLabel}>SPEED</Text>
          </View>
          <View style={[styles.stat, styles.statRule]}>
            <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
              {`${formatReplayKm(soFarKm).replace(' km', '')} / ${formatReplayKm(totalKm)}`}
            </Text>
            <Text style={styles.statLabel}>COVERED</Text>
          </View>
          <View style={[styles.stat, styles.statRule]}>
            <Text
              style={[
                styles.statValue,
                phase === 'moving' ? styles.statMoving : phase === 'still' ? styles.statStill : null,
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {status}
            </Text>
            <Text style={styles.statLabel}>STATUS</Text>
          </View>
        </View>
        {inStop?.place ? (
          <Text style={styles.place} numberOfLines={1}>
            {`At ${inStop.place}`}
          </Text>
        ) : null}

        {/* The whole trip on one track; stops in amber. */}
        <View style={styles.scrub}>
          <Scrubber
            value={fractionOf(now, start, end)}
            onScrub={onScrub}
            onScrubStart={onScrubStart}
            onScrubEnd={onScrubEnd}
            marks={marks}
            fillColor={palette.navy}
            accessibilityLabel="Replay position"
          />
          <View style={styles.timeRow}>
            <Text style={styles.time}>{edgeLabel(start, multiDay)}</Text>
            <Text style={styles.timeNow}>{`${elapsed} in`}</Text>
            <Text style={styles.time}>{edgeLabel(end, multiDay)}</Text>
          </View>
        </View>

        {/* Play, and how fast. */}
        <View style={styles.controls}>
          <Pressable
            onPress={onTogglePlay}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause the replay' : 'Play the replay'}
            hitSlop={4}
            style={({ pressed }) => [styles.play, pressed ? styles.pressed : null]}
          >
            <Icon
              name={playing ? 'pause' : 'play'}
              size={17}
              color={palette.navy}
              fill={palette.navy}
            />
          </Pressable>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.speeds}
            contentContainerStyle={styles.speedsContent}
          >
            {REPLAY_SPEEDS.map((option, index) => {
              const on = option.key === speed;
              return (
                <Pressable
                  key={option.key}
                  onPress={() => onSpeed(option.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Speed ${option.label.replace('/s', ' per second')}`}
                  style={[
                    styles.speedChip,
                    index > 0 ? styles.speedSpaced : null,
                    on ? styles.speedChipOn : null,
                  ]}
                >
                  <Text style={on ? styles.speedTextOn : styles.speedText}>{option.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View style={styles.toggles}>
          <ToggleChip
            icon="skip-forward"
            label="Skip stops"
            on={skipStops}
            onPress={onToggleSkip}
            accessibilityLabel="Skip stops — jump over every standstill while playing"
          />
          <ToggleChip
            icon="locate-fixed"
            label="Follow lorry"
            on={following}
            onPress={onToggleFollow}
            accessibilityLabel="Follow lorry — keep the map centred on the lorry"
            spaced
          />
          <ToggleChip
            icon="pause"
            label={`Stops · ${stops.length}`}
            on={stopsOpen}
            onPress={onToggleStops}
            accessibilityLabel={stopsOpen ? 'Hide the stops list' : 'Show the stops list'}
            trailing={stopsOpen ? 'chevron-down' : 'chevron-right'}
            spaced
          />
        </View>

        {stopsOpen ? (
          stops.length ? (
            <ScrollView
              style={[styles.stopList, { maxHeight: stopsMaxHeight }]}
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
            >
              {stops.map((stop, index) => (
                <StopRow
                  key={`${stop.from}`}
                  stop={stop}
                  n={index + 1}
                  active={inStop === stop}
                  divided={index > 0}
                  showDay={multiDay}
                  onPress={onJumpToStop}
                />
              ))}
            </ScrollView>
          ) : (
            <Text style={styles.noStops}>The lorry made no recorded stoppages on this run.</Text>
          )
        ) : null}
      </View>
    </View>
  );
};

export const ReplayPanel = memo(ReplayPanelComponent);
ReplayPanel.displayName = 'ReplayPanel';

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: s(10) },
  card: { paddingTop: s(11), paddingBottom: s(11), paddingHorizontal: s(12) },

  readHead: { flexDirection: 'row', alignItems: 'center' },
  readWhen: { flex: 1, minWidth: 0 },
  clock: font(17, '800', { color: palette.navy, lineHeight: 1.1 }),
  day: { ...font(9, '700', { color: palette.slate500 }), marginTop: s(1) },
  srcChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.full,
    borderWidth: s(1.2),
    backgroundColor: palette.white,
  },
  srcDot: { width: s(6), height: s(6), borderRadius: radius.full, marginRight: s(5) },
  srcText: font(8, '800', { color: palette.navy, letterSpacing: 0.5 }),

  stats: {
    flexDirection: 'row',
    marginTop: s(9),
    paddingVertical: s(7),
    borderRadius: radius.lg,
    backgroundColor: palette.screenBg,
  },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: s(4) },
  statRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: palette.gray200 },
  statValue: font(12, '800', { color: palette.navy }),
  // The truck's own colours: green driving, red standing.
  statMoving: { color: MOTION_COLOURS.moving.colour },
  statStill: { color: MOTION_COLOURS.parked.colour },
  statLabel: {
    ...font(7, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(2),
  },
  place: {
    ...font(9, '700', { color: palette.goldText }),
    marginTop: s(6),
  },

  scrub: { marginTop: s(8) },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  time: font(8.5, '700', { color: palette.slate500 }),
  timeNow: font(8.5, '800', { color: palette.navy }),

  controls: { flexDirection: 'row', alignItems: 'center', marginTop: s(8) },
  play: {
    width: s(40),
    height: s(40),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speeds: { flex: 1, marginLeft: s(10) },
  speedsContent: { alignItems: 'center', paddingRight: s(4) },
  speedChip: {
    height: s(26),
    paddingHorizontal: s(10),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    justifyContent: 'center',
  },
  speedSpaced: { marginLeft: s(6) },
  speedChipOn: { backgroundColor: palette.navy },
  speedText: font(9, '700', { color: palette.slate700 }),
  speedTextOn: font(9, '800', { color: palette.white }),

  toggles: { flexDirection: 'row', alignItems: 'center', marginTop: s(9) },
  toggle: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: s(28),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: s(1.2),
    borderColor: palette.gray200,
    backgroundColor: palette.white,
  },
  toggleSpaced: { marginLeft: s(6) },
  toggleOn: { backgroundColor: palette.navy, borderColor: palette.navy },
  toggleText: {
    ...font(9, '800', { color: palette.navy }),
    marginLeft: s(4),
    marginRight: s(2),
    flexShrink: 1,
  },
  toggleTextOn: {
    ...font(9, '800', { color: palette.white }),
    marginLeft: s(4),
    marginRight: s(2),
    flexShrink: 1,
  },

  stopList: { marginTop: s(9) },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(7),
    paddingHorizontal: s(4),
    borderRadius: radius.md,
  },
  stopRowDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  stopRowActive: { backgroundColor: palette.goldTint },
  // The stop's pin on the map: the same number, the same orange.
  stopNum: {
    width: s(20),
    height: s(20),
    borderRadius: radius.full,
    backgroundColor: STOP_COLOURS.done,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNumText: font(8.5, '800', { color: palette.white }),
  stopBody: { flex: 1, minWidth: 0, marginHorizontal: s(9) },
  stopTime: font(10, '800', { color: palette.navy }),
  stopPlace: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(1) },
  stopDur: {
    paddingVertical: s(3),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
    backgroundColor: palette.goldTint,
  },
  stopDurText: font(8.5, '800', { color: palette.goldText }),
  noStops: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(9),
    textAlign: 'center',
  },
});
