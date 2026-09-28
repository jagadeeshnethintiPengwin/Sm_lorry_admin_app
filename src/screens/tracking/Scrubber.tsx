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
  accessibilityLabel: string;
};

const KNOB = 16;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const Scrubber: React.FC<Props> = ({
  value,
  onScrub,
  onScrubStart,
  accessibilityLabel,
}) => {
  const [width, setWidth] = useState(0);
  // While a finger is down the knob shows where it is, not the clock.
  const [dragAt, setDragAt] = useState<number | null>(null);

  const latest = useRef({ width, onScrub, onScrubStart });
  latest.current = { width, onScrub, onScrubStart };
  const startX = useRef(0);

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
          setDragAt(next);
          scrub(next);
        },
        onPanResponderMove: (_, g) => {
          const { width: w, onScrub: scrub } = latest.current;
          const next = w > 0 ? clamp01((startX.current + g.dx) / w) : 0;
          setDragAt(next);
          scrub(next);
        },
        onPanResponderRelease: () => setDragAt(null),
        onPanResponderTerminate: () => setDragAt(null),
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
        onScrubStart?.();
        onScrub(clamp01(value + step));
      }}
    >
      <View style={styles.track} pointerEvents="none">
        <View style={[styles.fill, { width: at * width }]} />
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
