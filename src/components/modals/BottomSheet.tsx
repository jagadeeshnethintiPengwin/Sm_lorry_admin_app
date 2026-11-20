import React, { memo, useEffect } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { palette } from '@theme/colors';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/**
 * The logout confirmation sheet (screen 18):
 *
 *   scrim : background:rgba(0,0,0,0.55)
 *   sheet : position:absolute; left:0; right:0; bottom:0; background:#fff;
 *           border-radius:24px 24px 0 0; padding:18px 16px 16px;
 *           box-shadow:0 -8px 30px rgba(0,0,0,0.2)
 *   grip  : width:36px; height:4px; background:#e5e7eb; border-radius:2px;
 *           margin:0 auto 14px
 */
export type BottomSheetProps = {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /**
   * Detaches the sheet from the bottom edge — inset on all sides with every
   * corner rounded, so it reads as a floating card rather than a drawer welded
   * to the screen. Used by the action sheets.
   */
  floating?: boolean;
  /** Renders the drag grip. */
  showHandle?: boolean;
  /** Tapping the scrim dismisses the sheet. */
  dismissOnBackdropPress?: boolean;
  paddingHorizontal?: number;
  paddingTop?: number;
  paddingBottom?: number;
  /**
   * Scrolls the sheet's body, and lets it shrink to the room left above the
   * keyboard. (Every sheet rises above the keyboard; see the frame.)
   *
   * Opt-in, because most sheets here are a title and two buttons and a
   * ScrollView around those would add a scroll container that never scrolls.
   * A sheet carrying a form needs it: without it a six-field form runs off the
   * top of the screen with no way to reach the rest — all the more once the
   * keyboard has taken the bottom half.
   */
  scrollable?: boolean;
  /**
   * How much of the screen a scrollable sheet may take before it scrolls.
   *
   * Not the whole height: the scrim above has to stay visible, or the sheet
   * reads as a page that arrived from nowhere rather than something laid over
   * the list — and there is nothing left to tap to dismiss it.
   */
  maxHeightRatio?: number;
  style?: StyleProp<ViewStyle>;
};

/*
 * The Modal is a window of its own, drawn edge to edge, so it measures its own
 * safe area: a provider inside it, and the sheet's content in a SafeAreaView.
 *
 * The bottom padding used to be a guess — screen height minus window height,
 * taken as the navigation bar. On Android 15, where apps are edge to edge,
 * those two are equal, the guess came back 0, and every sheet's buttons (Log
 * out, the document sheets) sat under the gesture bar. The white sheet still
 * runs to the very bottom edge; only its content stops above the bar.
 *
 * The provider is seeded with the window's metrics, as every other modal's
 * in the app is. Unseeded, its first frame borrows whatever provider sits
 * above in React — and with none there it draws nothing until the native
 * measurement arrives.
 */
const BottomSheetComponent: React.FC<BottomSheetProps> = props => (
  <Modal
    visible={props.visible}
    transparent
    animationType="none"
    onRequestClose={props.onClose}
    statusBarTranslucent
    navigationBarTranslucent
  >
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <SheetFrame {...props} />
    </SafeAreaProvider>
  </Modal>
);

/** How long the sheet takes to rise; the scrim is in by 70% of it. */
const RISE_MS = 300;

const SheetFrame: React.FC<BottomSheetProps> = ({
  visible,
  onClose,
  children,
  floating = false,
  showHandle = true,
  dismissOnBackdropPress = true,
  paddingHorizontal = 16,
  paddingTop = 18,
  paddingBottom = 16,
  scrollable = false,
  maxHeightRatio = 0.88,
  style,
}) => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  /*
   * The entrance runs on a shared value, not reanimated's `entering` presets.
   *
   * The sheet used to arrive by `FadeIn` / `SlideInDown`. Those are layout
   * animations, and on this New Architecture build they do not reliably play:
   * the scrim and the sheet can mount at their first frame — transparent,
   * below the screen — and stay there, a sheet that has opened and cannot be
   * seen. Core reanimated does run here, so the same fade and rise are driven
   * from a value animated in an effect.
   *
   * Restarted whenever the sheet is shown, as iOS can keep a quickly closed
   * and reopened modal mounted. There is no exit: the Modal drops its whole
   * tree the moment `visible` goes false.
   */
  const shown = useSharedValue(0);
  useEffect(() => {
    if (visible) {
      shown.value = 0;
      shown.value = withTiming(1, {
        duration: RISE_MS,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [visible, shown]);
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(shown.value, [0, 0.7], [0, 1], Extrapolation.CLAMP),
  }));
  // From just past the bottom edge, as `SlideInDown` did.
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - shown.value) * height }],
  }));

  /*
   * Kept clear of the keyboard by one avoiding view spanning the whole modal,
   * for every sheet.
   *
   * It used to sit inside the sheet, round the scrolling body only. A
   * KeyboardAvoidingView works out how far the keyboard overlaps it from its
   * own frame — and a frame is measured against its parent, here the sheet,
   * not the screen. So it compared "a few points below the sheet's top" with
   * the keyboard's position on screen, found little or no overlap, and the
   * keyboard came up over the field being typed into. A short sheet with a
   * field but no scrolling (a payment's amount, a rejection's reason) had no
   * avoiding view at all. Spanning the modal, the frame *is* the screen, the
   * overlap is the keyboard's real height, and the whole sheet rises above it.
   *
   * A scrollable sheet may then be taller than the room left; it gives way
   * by shrinking its scrolling body (`shrink` down the chain to the
   * ScrollView), not by running off the top of the screen. `box-none` lets a
   * tap above the sheet still reach the scrim. A sheet with nothing to type
   * in never sees a keyboard, so nothing about it changes.
   */
  const shrink = scrollable ? styles.shrink : null;

  const content = (
    <>
      {showHandle ? <View style={styles.handle} /> : null}
      {scrollable ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
          style={[
            styles.scroll,
            {
              maxHeight: (height - insets.top - insets.bottom) * maxHeightRatio,
            },
          ]}
          contentContainerStyle={styles.scrollContent}
        >
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </>
  );

  return (
    <Animated.View style={[styles.scrim, scrimStyle]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={dismissOnBackdropPress ? onClose : undefined}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
      />
      <KeyboardAvoidingView
        behavior="padding"
        pointerEvents="box-none"
        style={[styles.avoid, { paddingTop: insets.top + s(8) }]}
      >
        <Animated.View
          style={[
            styles.sheet,
            floating ? styles.sheetFloating : null,
            shrink,
            {
              paddingHorizontal: s(paddingHorizontal),
              paddingTop: s(paddingTop),
            },
            // A floating card clears the bar by margin; a docked sheet by the
            // SafeAreaView below, so its white still meets the screen edge.
            floating
              ? {
                  paddingBottom: s(paddingBottom),
                  marginBottom: insets.bottom + s(12),
                }
              : null,
            style,
            sheetStyle,
          ]}
        >
          {floating ? (
            content
          ) : (
            <SafeAreaView edges={['bottom']} style={shrink}>
              <View style={[{ paddingBottom: s(paddingBottom) }, shrink]}>
                {content}
              </View>
            </SafeAreaView>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  /* A little room under the last control so it is not flush with the edge of
     the sheet when the content is long enough to scroll. */
  scrollContent: { paddingBottom: s(4) },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  avoid: { flex: 1, justifyContent: 'flex-end' },
  /* A scrollable sheet's chain down to its ScrollView — see `shrink` above. */
  shrink: { flexShrink: 1, minHeight: 0 },
  /* Sized to its content up to the cap, and the part that gives way. */
  scroll: { flexGrow: 0, flexShrink: 1 },
  sheet: {
    backgroundColor: palette.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    ...shadows.bottomSheet,
  },
  // Floating variant — inset from every edge, fully rounded.
  sheetFloating: {
    marginHorizontal: s(12),
    borderRadius: radius.sheet,
  },
  handle: {
    width: s(36),
    height: s(4),
    backgroundColor: palette.gray200,
    borderRadius: s(2),
    alignSelf: 'center',
    marginBottom: s(14),
  },
});

export const BottomSheet = memo(BottomSheetComponent);
BottomSheet.displayName = 'BottomSheet';
