import React, { memo, useRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputInstance,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';

import { Icon } from './Icon';
import { highlightParts } from '@utils/searchMatch';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The pieces every searchable list shares, so Trips, Bookings, Vehicles,
 * Drivers, Customers and the global search look and behave alike: the box
 * (with its "Searching…" spinner), the marked match, and the Track chip.
 */

// --------------------------------------------------------------------- box

export type ListSearchBarProps = {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  /** Typing has not settled yet, or the server has not answered. */
  busy?: boolean;
  accessibilityLabel: string;
  onSubmitEditing?: () => void;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
};

/*
 * The box is the list's own search — it filters the list in place. Its
 * magnifier only puts the cursor in it; nothing here opens the app-wide
 * Search screen.
 */
const ListSearchBarComponent: React.FC<ListSearchBarProps> = ({
  value,
  onChangeText,
  placeholder,
  busy = false,
  accessibilityLabel,
  onSubmitEditing,
  autoFocus,
  style,
}) => {
  // `TextInputInstance`: as of React Native 0.87 `TextInput` names the component type.
  const inputRef = useRef<TextInputInstance>(null);
  return (
    <View style={[styles.wrap, style]}>
      <View style={styles.box}>
        <Pressable
          onPress={() => inputRef.current?.focus()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel}: type in the box`}
          testID="list-search-icon"
        >
          <Icon name="search" size={16} color={palette.slate400} />
        </Pressable>
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={palette.slate400}
          style={styles.input}
          accessibilityLabel={accessibilityLabel}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          onSubmitEditing={onSubmitEditing}
        />
        {busy && value.trim() ? (
          <View
            style={styles.busy}
            accessibilityLiveRegion="polite"
            accessibilityLabel="Searching"
          >
            <ActivityIndicator size="small" color={palette.navy} />
            <Text style={styles.busyText}>Searching…</Text>
          </View>
        ) : null}
        {value ? (
          <Pressable
            onPress={() => onChangeText('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear the search"
          >
            <Icon name="x" size={14} color={palette.slate400} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

export const ListSearchBar = memo(ListSearchBarComponent);
ListSearchBar.displayName = 'ListSearchBar';

// --------------------------------------------------------------- highlight

export type HighlightTextProps = {
  text: string | null | undefined;
  /** The term the list was searched with — empty draws the text plain. */
  query: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
};

/**
 * Text with the searched part marked — matched as the server matches, so
 * "6165" marks `6165` in `AP 31 TE 6165` and "smt181" marks `SMT181` in
 * `#SMT181`.
 */
const HighlightTextComponent: React.FC<HighlightTextProps> = ({
  text,
  query,
  style,
  numberOfLines,
}) => {
  const parts = highlightParts(text ?? '', query);
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((part, index) =>
        part.hit ? (
          <Text key={index} style={styles.hit}>
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
};

export const HighlightText = memo(HighlightTextComponent);
HighlightText.displayName = 'HighlightText';

// ------------------------------------------------------------------- track

export type TrackChipProps = {
  onPress: () => void;
  /** Names the lorry or trip, for the screen reader: "Track AP31TE6165 live". */
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
};

/** One tap from a row to the lorry's live position. */
const TrackChipComponent: React.FC<TrackChipProps> = ({
  onPress,
  accessibilityLabel,
  style,
}) => (
  <Pressable
    onPress={onPress}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    testID="track-chip"
    style={({ pressed }) => [styles.track, style, pressed && styles.pressed]}
  >
    <Icon name="locate-fixed" size={11} color={palette.white} strokeWidth={2.4} />
    <Text style={styles.trackText}>Track</Text>
  </Pressable>
);

export const TrackChip = memo(TrackChipComponent);
TrackChip.displayName = 'TrackChip';

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    backgroundColor: palette.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.screenBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.lg,
  },
  input: {
    flex: 1,
    padding: 0,
    marginLeft: s(8),
    marginRight: s(6),
    ...font(11, '600', { color: palette.navy }),
  },
  busy: { flexDirection: 'row', alignItems: 'center', marginRight: s(8) },
  busyText: {
    ...font(9, '700', { color: palette.slate500 }),
    marginLeft: s(4),
  },

  hit: {
    backgroundColor: palette.goldSoft,
    color: palette.navy,
  },

  track: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
    backgroundColor: palette.navy,
  },
  trackText: {
    ...font(9, '800', { color: palette.white, letterSpacing: 0.4 }),
    marginLeft: s(4),
  },
  pressed: { opacity: 0.75 },
});
