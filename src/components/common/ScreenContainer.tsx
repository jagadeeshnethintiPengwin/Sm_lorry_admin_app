import React, { createContext, memo, useCallback, useRef } from 'react';
import {
  ScrollView,
  ScrollViewProps,
  StatusBar,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { palette } from '@theme/colors';
import { s } from '@theme/metrics';

/**
 * `.screen` + `.content` from the mock:
 *
 *   .screen  { background:#fff; display:flex; flex-direction:column }
 *   .content { flex:1; overflow-y:auto; background:#f5f7fa; padding:12px }
 *   .content::-webkit-scrollbar { display:none }
 */
export type ScreenProps = {
  children: React.ReactNode;
  /** `.screen` background. */
  backgroundColor?: string;
  /** Light content for navy headers, dark for white screens. */
  statusBarStyle?: 'light-content' | 'dark-content';
  style?: StyleProp<ViewStyle>;
};

/*
 * `backgroundColor` and `translucent` are gone from `StatusBar` in React Native
 * 0.87. Android 15 draws every app edge-to-edge and ignores both, so they were
 * removed rather than left as props that quietly did nothing.
 *
 * Nothing is lost here: this passed `translucent` with a transparent colour,
 * which is precisely the behaviour the platform now applies by default. The
 * `statusBarColor` prop went with them — no caller ever set it.
 */
const ScreenComponent: React.FC<ScreenProps> = ({
  children,
  backgroundColor = palette.screenBg,
  statusBarStyle = 'light-content',
  style,
}) => (
  <View style={[styles.screen, { backgroundColor }, style]}>
    <StatusBar barStyle={statusBarStyle} />
    {children}
  </View>
);

export const Screen = memo(ScreenComponent);
Screen.displayName = 'Screen';

/**
 * The scrollable `.content` region. Scroll indicators are hidden to match
 * `::-webkit-scrollbar { display:none }`.
 */
export type ContentProps = ScrollViewProps & {
  children: React.ReactNode;
  /** Overrides `padding:12px`. Pass 0 for the `padding:0` screens. */
  padding?: number;
  backgroundColor?: string;
  /** Adds bottom inset so content clears the home indicator. */
  safeBottom?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /**
   * The scroll view itself — for a screen that scrolls to one of its own
   * sections (React 19 hands a function component its `ref` as a prop).
   */
  ref?: React.Ref<ScrollViewInstance>;
};

/**
 * Scrolls a field inside the form's `Content` to the top of what can be seen.
 *
 * For a field whose answer appears *below* it — `PlaceInput`'s suggestions.
 * Android scrolls a focused field only until it clears the keyboard, which
 * leaves it on the last visible line with its list drawn behind the keyboard
 * and the form's footer: an operator typing "Vijayawada" in New Trip saw no
 * suggestions at all, and a place typed but never picked was saved with no
 * coordinates. Null outside a `Content`, where there is nothing to scroll.
 */
export type RevealInScroll = (target: { measureLayout?: unknown } | null) => void;
export const ScrollRevealContext = createContext<RevealInScroll | null>(null);

const ContentComponent: React.FC<ContentProps> = ({
  children,
  padding = 12,
  backgroundColor = palette.screenBg,
  safeBottom = false,
  contentStyle,
  style,
  ref,
  ...rest
}) => {
  const insets = useSafeAreaInsets();
  // Our own handle on the scroll view, alongside the one a screen passes in.
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const setRefs = useCallback(
    (node: ScrollViewInstance | null) => {
      scrollRef.current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        (ref as React.RefObject<ScrollViewInstance | null>).current = node;
      }
    },
    [ref],
  );
  const reveal = useCallback<RevealInScroll>(target => {
    const scroll = scrollRef.current;
    const inner = scroll?.getInnerViewRef?.();
    const measure = (target as {
      measureLayout?: (
        relativeTo: unknown,
        onSuccess: (x: number, y: number) => void,
        onFail?: () => void,
      ) => void;
    } | null)?.measureLayout;
    if (!scroll || !inner || typeof measure !== 'function') {
      return;
    }
    measure.call(
      target,
      inner,
      (_x, y) => scroll.scrollTo({ y: Math.max(0, y - s(8)), animated: true }),
      () => undefined,
    );
  }, []);
  return (
    <ScrollRevealContext.Provider value={reveal}>
      <ScrollView
        ref={setRefs}
        style={[styles.content, { backgroundColor }, style]}
        contentContainerStyle={[
          {
            padding: s(padding),
            paddingBottom: safeBottom ? insets.bottom + s(padding) : s(padding),
          },
          contentStyle,
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        {...rest}
      >
        {children}
      </ScrollView>
    </ScrollRevealContext.Provider>
  );
};

export const Content = memo(ContentComponent);
Content.displayName = 'Content';

/**
 * How a form's `KeyboardAvoidingView` keeps its fields and its footer above
 * the keyboard: `padding`, on BOTH platforms.
 *
 * The forms used to pass `padding` on iOS and nothing on Android, trusting
 * `windowSoftInputMode="adjustResize"` to shrink the window instead. That
 * stopped being true on Android 15 and later. The app targets SDK 36, so the
 * OS draws it edge to edge (React Native switches that on by itself — see
 * `updateEdgeToEdgeFeatureFlag` in its WindowUtil), and an edge-to-edge window
 * is not resized for the keyboard: the keyboard arrives as an inset and is
 * simply drawn over the bottom of the screen. With no behaviour on Android the
 * avoiding view did nothing, and the keyboard covered the lower fields and the
 * Save / Send footer on exactly the phones the office buys today.
 *
 * `padding` is harmless where the window does still resize (Android 14 and
 * older): the view works the overlap out from its own frame against the top of
 * the keyboard, and a window that has already shrunk leaves no overlap, so it
 * adds nothing. `BottomSheet` and the document sheets already avoid the
 * keyboard this way on both platforms.
 */
export const FORM_KEYBOARD_BEHAVIOR = 'padding' as const;

/**
 * The sticky action bar that ends most screens:
 *
 *   flex-shrink:0; background:#fff; border-top:1px solid #eef2f7;
 *   padding:10px 14px 14px;
 */
export type FooterProps = {
  children: React.ReactNode;
  paddingHorizontal?: number;
  paddingTop?: number;
  paddingBottom?: number;
  /** Lays children out in a row with `gap:8px`. */
  row?: boolean;
  gap?: number;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
};

const FooterComponent: React.FC<FooterProps> = ({
  children,
  paddingHorizontal = 14,
  paddingTop = 10,
  paddingBottom = 14,
  row = false,
  gap = 8,
  backgroundColor = palette.white,
  style,
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.footer,
        {
          backgroundColor,
          paddingHorizontal: s(paddingHorizontal),
          paddingTop: s(paddingTop),
          paddingBottom: s(paddingBottom) + insets.bottom,
        },
        row ? styles.footerRow : null,
        style,
      ]}
    >
      {/*
        * In a row, a fixed spacer between each pair of actions — `gap` laid
        * out by hand, since style `gap` misbehaves on this build and the
        * children are arbitrary nodes that cannot all be handed a margin.
        */}
      {row
        ? React.Children.toArray(children).map((child, index) => (
            <React.Fragment key={index}>
              {index > 0 ? <View style={{ width: s(gap) }} /> : null}
              {child}
            </React.Fragment>
          ))
        : children}
    </View>
  );
};

export const Footer = memo(FooterComponent);
Footer.displayName = 'Footer';

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    flexDirection: 'column',
  },
  content: { flex: 1 },
  footer: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  footerRow: { flexDirection: 'row' },
});
