import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BlinkDot, Icon } from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { GREEN_TEXT } from '@utils/liveFleet';

import { floating } from './ui';

/**
 * The floating top bar: back, the title with its live state and counts, and
 * the three views of Live Tracking — the web panel's `TRACKING_VIEWS`, in
 * shorter words for a phone.
 *
 * Whatever a view floats under it (search and filters, the replay's window and
 * lorries) comes in as `children`, so the whole stack is measured as one and
 * the map, the controls and the sheet can keep clear of it.
 */
/**
 * What the chip beside the title says. `delivered` and `ended` are the single
 * trip's: the load is handed over, or the trip is closed — tracking has
 * stopped either way, so nothing blinks.
 */
export type LiveState = 'live' | 'offline' | 'loading' | 'replay' | 'delivered' | 'ended';

export type SegmentOption<K extends string> = { key: K; label: string };

type Props<K extends string> = {
  top: number;
  title: string;
  subtitle: string;
  live: LiveState;
  /** The views to switch between; omitted on a single-trip screen. */
  segments?: SegmentOption<K>[];
  segment?: K;
  onSegment?: (key: K) => void;
  onBack: () => void;
  /** The bottom edge of everything floating up here, in screen points. */
  onBottom: (bottom: number) => void;
  children?: React.ReactNode;
};

const LIVE_TEXT: Record<LiveState, string> = {
  live: 'LIVE',
  offline: 'OFFLINE',
  loading: 'LOADING',
  replay: 'REPLAY',
  delivered: 'DELIVERED',
  ended: 'ENDED',
};

function TopBarComponent<K extends string>({
  top,
  title,
  subtitle,
  live,
  segments,
  segment,
  onSegment,
  onBack,
  onBottom,
  children,
}: Props<K>) {
  return (
    <View
      style={[styles.wrap, { top }]}
      onLayout={event => {
        const { y, height } = event.nativeEvent.layout;
        onBottom(y + height);
      }}
      pointerEvents="box-none"
    >
      <View style={[floating.card, styles.bar]}>
        <View style={styles.row}>
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={s(6)}
            style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
          >
            <Icon name="chevron-left" size={17} color={palette.navy} />
          </Pressable>

          <View style={styles.titleBlock}>
            <View style={styles.titleRow}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {/*
                LIVE only while the board is actually arriving. When a read
                fails the last board stays on screen, and the chip says so
                rather than blinking over positions that have stopped updating.
              */}
              <View
                style={[
                  styles.chip,
                  live === 'offline' ? styles.chipOff : null,
                  live === 'replay' ? styles.chipReplay : null,
                  live === 'ended' || live === 'loading' ? styles.chipIdle : null,
                ]}
                accessibilityLabel={`Status ${LIVE_TEXT[live].toLowerCase()}`}
              >
                {live === 'live' ? (
                  <BlinkDot color={palette.green} size={5} />
                ) : (
                  <View
                    style={[
                      styles.chipDot,
                      live === 'offline'
                        ? styles.chipDotOff
                        : live === 'replay'
                          ? styles.chipDotReplay
                          : live === 'delivered'
                            ? styles.chipDotDone
                            : null,
                    ]}
                  />
                )}
                <Text
                  style={[
                    styles.chipText,
                    live === 'offline' ? styles.chipTextOff : null,
                    live === 'replay' ? styles.chipTextReplay : null,
                    live === 'ended' || live === 'loading' ? styles.chipTextIdle : null,
                  ]}
                >
                  {LIVE_TEXT[live]}
                </Text>
              </View>
            </View>
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
        </View>

        {segments?.length ? (
        <View style={styles.segments} accessibilityRole="tablist">
          {segments.map((option, index) => {
            const on = option.key === segment;
            return (
              <Pressable
                key={option.key}
                onPress={() => onSegment?.(option.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[
                  styles.segment,
                  on ? styles.segmentOn : null,
                  index > 0 ? styles.segmentSpacer : null,
                ]}
              >
                <Text style={on ? styles.segmentTextOn : styles.segmentText} numberOfLines={1}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        ) : null}
      </View>

      {children ? <View style={styles.extras}>{children}</View> : null}
    </View>
  );
}

export const TopBar = memo(TopBarComponent) as typeof TopBarComponent;

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  wrap: { position: 'absolute', left: 0, right: 0 },
  bar: {
    marginHorizontal: s(12),
    paddingTop: s(9),
    paddingBottom: s(9),
    paddingHorizontal: s(9),
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  back: {
    width: s(32),
    height: s(32),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: { flex: 1, minWidth: 0, marginLeft: s(9) },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  title: { ...font(13, '800', { color: palette.navy }), flexShrink: 1 },
  subtitle: {
    ...font(9.5, '600', { color: palette.slate500 }),
    marginTop: s(1),
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(7),
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.greenTint,
  },
  chipOff: { backgroundColor: palette.redTint },
  chipReplay: { backgroundColor: palette.goldTint },
  chipIdle: { backgroundColor: palette.border },
  chipDot: {
    width: s(5),
    height: s(5),
    borderRadius: radius.full,
    backgroundColor: palette.slate400,
  },
  chipDotOff: { backgroundColor: palette.red },
  chipDotReplay: { backgroundColor: palette.gold },
  chipDotDone: { backgroundColor: palette.green },
  chipText: {
    ...font(8, '800', { color: GREEN_TEXT, letterSpacing: 0.6 }),
    marginLeft: s(4),
  },
  chipTextOff: { color: palette.red },
  chipTextReplay: { color: palette.goldText },
  chipTextIdle: { color: palette.slate500 },

  segments: {
    flexDirection: 'row',
    marginTop: s(9),
    padding: s(3),
    borderRadius: radius.lg,
    backgroundColor: palette.screenBg,
  },
  segment: {
    flex: 1,
    height: s(28),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  segmentSpacer: { marginLeft: s(3) },
  segmentOn: { backgroundColor: palette.navy },
  segmentText: font(9.5, '700', { color: palette.slate500 }),
  segmentTextOn: font(9.5, '800', { color: palette.white }),

  extras: { marginTop: s(8) },
});
