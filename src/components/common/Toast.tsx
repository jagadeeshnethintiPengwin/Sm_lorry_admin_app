import React, { memo, useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from './Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';

/**
 * A short confirmation at the foot of the screen — "Driving License uploaded —
 * pending your review." — that goes away on its own.
 *
 * In the screen's flow rather than floating over it: it sits between the
 * scrolling content and the footer, so it can never cover the button the
 * operator reaches for next, and it needs no guess at how tall a header or a
 * footer is. It fades in with React Native's own `Animated` (not a reanimated
 * layout animation, which does not reliably play on this New Architecture
 * build) and is announced to screen readers.
 */
export type ToastProps = {
  /** What to say; nothing is drawn while null. */
  message: string | null;
  /** Called when it times out or is dismissed — clear `message` here. */
  onHide: () => void;
  tone?: 'success' | 'error';
  /** Pads for the home indicator — for a screen with no footer beneath it. */
  safeBottom?: boolean;
  /** How long it stays, in ms. */
  duration?: number;
};

const ToastComponent: React.FC<ToastProps> = ({
  message,
  onHide,
  tone = 'success',
  safeBottom = false,
  duration = 4500,
}) => {
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(0)).current;
  /*
   * `onHide` read through a ref, not as an effect dependency.
   *
   * Several screens pass `() => setToast(null)` inline, a new function on
   * every render. As a dependency it restarted the effect on each re-render of
   * the screen — a poll landing, a keystroke — so the toast faded in again,
   * was re-announced to the screen reader, and its timer started over; on a
   * screen that re-renders more often than `duration` it never went away.
   * Only a new message (or a new duration) starts a new toast now.
   */
  const onHideRef = useRef(onHide);
  onHideRef.current = onHide;

  useEffect(() => {
    if (!message) {
      return;
    }
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
    AccessibilityInfo.announceForAccessibility(message);
    const timer = setTimeout(() => onHideRef.current(), duration);
    return () => clearTimeout(timer);
  }, [duration, fade, message]);

  if (!message) {
    return null;
  }

  const success = tone === 'success';
  return (
    <View
      style={[
        styles.wrap,
        safeBottom ? { paddingBottom: insets.bottom + s(8) } : null,
      ]}
    >
      <Animated.View
        style={[
          styles.toast,
          success ? styles.success : styles.error,
          {
            opacity: fade,
            transform: [
              {
                translateY: fade.interpolate({
                  inputRange: [0, 1],
                  outputRange: [s(8), 0],
                }),
              },
            ],
          },
        ]}
        accessibilityLiveRegion="polite"
      >
        <Icon
          name={success ? 'check-circle-2' : 'alert-circle'}
          size={15}
          color={success ? palette.green : palette.red}
        />
        <Text style={styles.text}>{message}</Text>
        <Pressable
          onPress={onHide}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Icon name="x" size={13} color={palette.slate400} />
        </Pressable>
      </Animated.View>
    </View>
  );
};

export const Toast = memo(ToastComponent);
Toast.displayName = 'Toast';

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: s(12),
    paddingTop: s(6),
    paddingBottom: s(8),
    backgroundColor: 'transparent',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: palette.white,
    ...shadows.elevatedCard,
  },
  success: { borderColor: 'rgba(22,163,74,0.35)' },
  error: { borderColor: palette.redSoft },
  text: {
    ...font(10, '700', { color: palette.navy, lineHeight: 1.4 }),
    flex: 1,
    minWidth: 0,
    marginLeft: s(8),
  },
  close: { marginLeft: s(8), padding: s(2) },
  pressed: { opacity: 0.6 },
});
