import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { palette } from '@theme/colors';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/**
 * A draggable bottom sheet with three resting heights: peek, half and full.
 *
 * Built from React Native's own PanResponder and Animated, with the slide on
 * the native driver. It was first written with gesture-handler's
 * GestureDetector and reanimated shared values — the first use of either in
 * this app — and on this New Architecture build (RN 0.87 with nightly
 * reanimated/worklets) opening the screen crashed the app natively inside
 * Fabric's mounting coordinator. The core APIs are the ones every other
 * animated screen here already runs on. The sheet is always laid out at its
 * *full* height and slid down with `translateY`, so dragging it never
 * re-lays-out the list inside.
 *
 * Only the header — the grab handle and whatever sits beside it — drags the
 * sheet; the list scrolls. Letting both respond to the same finger is where
 * home-made sheets fight their own scroll views.
 */
export type SheetSnap = 'peek' | 'half' | 'full';

export type SheetHeights = { peek: number; half: number; full: number };

type Props = {
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  heights: SheetHeights;
  /** The part that shows at peek; dragging it moves the sheet. */
  header: React.ReactNode;
  /** The header's measured height, from which the screen sets `peek`. */
  onHeaderLayout?: (height: number) => void;
  /** Home indicator / gesture bar. */
  bottomInset: number;
  refreshing?: boolean;
  onRefresh?: () => void;
  accessibilityLabel?: string;
  children: React.ReactNode;
};

const EASE = Easing.out(Easing.cubic);

type Offsets = { full: number; half: number; peek: number };

/** Where a flick would carry the sheet, then the nearest resting height. */
export function nearestSnap(
  offsets: Offsets,
  position: number,
  velocityY: number,
): SheetSnap {
  const projected = position + velocityY * 120;
  const candidates: Array<[SheetSnap, number]> = [
    ['full', offsets.full],
    ['half', offsets.half],
    ['peek', offsets.peek],
  ];
  let best = candidates[0];
  for (const candidate of candidates) {
    if (Math.abs(candidate[1] - projected) < Math.abs(best[1] - projected)) {
      best = candidate;
    }
  }
  return best[0];
}

/** The grab handle's own height — what shows when the sheet is tucked. */
export const SHEET_HANDLE = s(8) + s(4) + s(6);

export const BottomSheet: React.FC<Props> = ({
  snap,
  onSnapChange,
  heights,
  header,
  onHeaderLayout,
  bottomInset,
  refreshing = false,
  onRefresh,
  accessibilityLabel = 'Vehicle list',
  children,
}) => {
  /* How far down the full-height sheet is slid for each resting height. */
  const offsets = useMemo(
    () => ({
      full: 0,
      half: Math.max(0, heights.full - heights.half),
      peek: Math.max(0, heights.full - heights.peek),
    }),
    [heights.full, heights.half, heights.peek],
  );

  const translateY = useRef(new Animated.Value(offsets[snap])).current;
  // The resting position the current drag started from; Animated values
  // cannot be read synchronously, so the sheet keeps its own copy.
  const position = useRef(offsets[snap]);
  const latest = useRef({ offsets, onSnapChange });
  latest.current = { offsets, onSnapChange };

  const settle = (to: number) => {
    position.current = to;
    Animated.timing(translateY, {
      toValue: to,
      duration: 250,
      easing: EASE,
      useNativeDriver: true,
    }).start();
  };

  // A snap chosen from outside (a card picked, the back button) slides there.
  useEffect(() => {
    settle(offsets[snap]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, offsets]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        // A tap on a button in the header must stay a tap: only a real
        // vertical drag takes the gesture.
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          translateY.stopAnimation(value => {
            position.current = value;
          });
        },
        onPanResponderMove: (_, g) => {
          const { offsets: o } = latest.current;
          translateY.setValue(
            Math.min(o.peek, Math.max(0, position.current + g.dy)),
          );
        },
        onPanResponderRelease: (_, g) => {
          const { offsets: o, onSnapChange: changed } = latest.current;
          const at = Math.min(o.peek, Math.max(0, position.current + g.dy));
          const next = nearestSnap(o, at, g.vy);
          settle(o[next]);
          changed(next);
        },
        onPanResponderTerminate: () => settle(position.current),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /*
   * At half, the bottom of the full-height sheet is off screen, so the list is
   * padded by that much — otherwise its last rows could never be scrolled up
   * into view.
   */
  const hidden = snap === 'half' ? offsets.half : 0;

  return (
    <Animated.View
      style={[
        styles.sheet,
        { height: heights.full, transform: [{ translateY }] },
      ]}
      accessibilityLabel={accessibilityLabel}
    >
      <View
        {...pan.panHandlers}
        onLayout={event => onHeaderLayout?.(event.nativeEvent.layout.height)}
        style={styles.header}
      >
        <Pressable
          onPress={() => onSnapChange(snap === 'peek' ? 'half' : 'peek')}
          accessibilityRole="button"
          accessibilityLabel={
            snap === 'peek' ? 'Show the list' : 'Lower the list'
          }
          hitSlop={s(10)}
          style={styles.handleHit}
        >
          <View style={styles.handle} />
        </Pressable>
        {header}
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={[
          styles.bodyContent,
          { paddingBottom: bottomInset + hidden + s(16) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={snap !== 'peek'}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              enabled={snap !== 'peek'}
              tintColor={palette.navy}
              colors={[palette.navy]}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: palette.screenBg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    ...shadows.bottomSheet,
  },
  header: {
    backgroundColor: palette.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  handleHit: {
    alignSelf: 'center',
    paddingTop: s(8),
    paddingBottom: s(6),
    paddingHorizontal: s(24),
  },
  handle: {
    width: s(36),
    height: s(4),
    borderRadius: radius.full,
    backgroundColor: palette.slate300,
  },
  body: { flex: 1 },
  bodyContent: { paddingHorizontal: s(12), paddingTop: s(12) },
});
