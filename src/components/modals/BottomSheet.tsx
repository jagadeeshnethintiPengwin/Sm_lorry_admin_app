import React, { memo } from 'react';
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
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';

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
   * Scrolls the sheet's body and keeps it clear of the keyboard.
   *
   * Opt-in, because most sheets here are a title and two buttons and a
   * ScrollView around those would add a scroll container that never scrolls.
   * A sheet carrying a form needs it: without it a six-field form runs off the
   * top of the screen with no way to reach the rest, and the keyboard covers
   * whichever field is being typed into.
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
    <SafeAreaProvider>
      <SheetFrame {...props} />
    </SafeAreaProvider>
  </Modal>
);

const SheetFrame: React.FC<BottomSheetProps> = ({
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

  const content = (
    <>
      {showHandle ? <View style={styles.handle} /> : null}
      {scrollable ? (
        <KeyboardAvoidingView
          behavior="padding"
          style={{
            maxHeight: (height - insets.top - insets.bottom) * maxHeightRatio,
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={styles.scrollContent}
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        children
      )}
    </>
  );

  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(160)}
      style={styles.scrim}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={dismissOnBackdropPress ? onClose : undefined}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
      />
      <Animated.View
        entering={SlideInDown.duration(300).dampingRatio(0.85)}
        exiting={SlideOutDown.duration(220)}
        style={[
          styles.sheet,
          floating ? styles.sheetFloating : null,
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
        ]}
      >
        {floating ? (
          content
        ) : (
          <SafeAreaView edges={['bottom']}>
            <View style={{ paddingBottom: s(paddingBottom) }}>{content}</View>
          </SafeAreaView>
        )}
      </Animated.View>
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
