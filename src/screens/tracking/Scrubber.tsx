import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';

import { palette } from '@theme/colors';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/**
 * The replay's time scrubber: a track, a gold fill and a knob.
 *
 * There is no slider library in the app, so this is a pan over a track. It
 * uses React Native's own PanResponder: the first version used
 * gesture-handler's GestureDetector with reanimated shared values, and on this
 * New Architecture build that pairing crashed the app natively (see the
 * tracking BottomSheet). The knob follows the finger through plain state; the
 * screen is told the new fraction as it moves, and it is the screen's clock
 * that moves the lorries.
 *
 * A touch anywhere on the track seeks straight there, so it is a tap-to-jump
 * control as well as a drag one.
 */
type Props = {
  /** Where the replay clock is, 0–1 across the window. */
  value: number;
  onScrub: (fraction: number) => void;
  /** Called once as a drag begins — the replay pauses. */
  onScrubStart?: () => void;
  /** Called once as the finger lifts, with where it let go. */
  onScrubEnd?: (fraction: number) => void;
  /** Spans to mark on the track (0–1 each) — a trip replay's stops. */
  marks?: ReadonlyArray<{ from: number; to: number }>;
  /** The played part of the track; gold unless said otherwise. */
  fillColor?: string;
  accessibilityLabel: string;
};

const KNOB = 16;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const Scrubber: React.FC<Props> = ({
  value,
  onScrub,
  onScrubStart,
  onScrubEnd,
  marks,
  fillColor,
  accessibilityLabel,
}) => {
  const [width, setWidth] = useState(0);
  // While a finger is down the knob shows where it is, not the clock.
  const [dragAt, setDragAt] = useState<number | null>(null);

  const latest = useRef({ width, onScrub, onScrubStart, onScrubEnd });
  latest.current = { width, onScrub, onScrubStart, onScrubEnd };
  const startX = useRef(0);
  /** Where the finger is now, for the release. */
  const lastAt = useRef(0);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Keep the drag even when it strays off the track vertically.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: event => {
          const { width: w, onScrub: scrub, onScrubStart: begin } =
            latest.current;
          begin?.();
          startX.current = event.nativeEvent.locationX;
          const next = w > 0 ? clamp01(startX.current / w) : 0;
          lastAt.current = next;
          setDragAt(next);
          scrub(next);
        },
        onPanResponderMove: (_, g) => {
          const { width: w, onScrub: scrub } = latest.current;
          const next = w > 0 ? clamp01((startX.current + g.dx) / w) : 0;
          lastAt.current = next;
          setDragAt(next);
          scrub(next);
        },
        onPanResponderRelease: () => {
          setDragAt(null);
          latest.current.onScrubEnd?.(lastAt.current);
        },
        onPanResponderTerminate: () => {
          setDragAt(null);
          latest.current.onScrubEnd?.(lastAt.current);
        },
      }),
    [],
  );

  const at = dragAt ?? clamp01(value);

  return (
    <View
      {...pan.panHandlers}
      style={styles.hit}
      hitSlop={{ top: 12, bottom: 12 }}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(at * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event => {
        const step = event.nativeEvent.actionName === 'increment' ? 0.05 : -0.05;
        const next = clamp01(value + step);
        onScrubStart?.();
        onScrub(next);
        onScrubEnd?.(next);
      }}
    >
      <View style={styles.track} pointerEvents="none">
        <View
          style={[
            styles.fill,
            fillColor ? { backgroundColor: fillColor } : null,
            { width: at * width },
          ]}
        />
        {width > 0 && marks?.length
          ? marks.map(mark => (
              <View
                key={`${mark.from}-${mark.to}`}
                style={[
                  styles.mark,
                  {
                    left: mark.from * width,
                    width: Math.max(s(3), (mark.to - mark.from) * width),
                  },
                ]}
              />
            ))
          : null}
      </View>
      <View
        pointerEvents="none"
        style={[
          styles.knob,
          { transform: [{ translateX: at * width - s(KNOB) / 2 }] },
        ]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  hit: { height: s(24), justifyContent: 'center' },
  track: {
    height: s(4),
    borderRadius: radius.full,
    backgroundColor: palette.border,
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: palette.gold },
  // A stop on the track: amber, over the fill, so it reads played or not.
  mark: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: '#f59e0b',
    opacity: 0.85,
  },
  knob: {
    position: 'absolute',
    left: 0,
    top: (s(24) - s(KNOB)) / 2,
    width: s(KNOB),
    height: s(KNOB),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    borderWidth: s(3),
    borderColor: palette.gold,
    ...shadows.switchKnob,
  },
});
