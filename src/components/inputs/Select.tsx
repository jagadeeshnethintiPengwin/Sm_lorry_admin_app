import React, { memo, useCallback, useMemo, useState } from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';

import { Icon } from '@components/common/Icon';
import { RadialGlow } from '@components/common/RadialGlow';
import { CenterModal } from '@components/modals/CenterModal';
import { FieldError, FieldLabel } from './Input';
import { gradients, palette } from '@theme/colors';
import { font, typography } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { hp, s, wp } from '@theme/metrics';

/**
 * `select.f7b-input` from the mock. The CSS renders a native `<select>` with a
 * chevron painted via an inline SVG background:
 *
 *   appearance:none; background-image:url('…polyline 6 9 12 15 18 9…');
 *   background-position:right 10px center; padding-right:28px;
 *
 * RN has no native inline picker, so the control keeps the exact closed-state
 * appearance and opens an action-sheet styled to match the app.
 */
export type SelectOption = {
  label: string;
  value: string;
  /**
   * Drawn under the label inside the picker only — never in the closed field.
   * The assign pickers put each driver's or truck's papers here, with their
   * dates, so the choice is made with them in view.
   */
  detail?: React.ReactNode;
};

export type SelectProps = {
  label?: string;
  required?: boolean;
  options: SelectOption[];
  value?: string;
  placeholder?: string;
  onChange?: (value: string) => void;
  marginBottom?: number;
  /** `padding-right:28px` vs `24px` in the two-column variants. */
  paddingRight?: number;
  containerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  /** Why this field was rejected, shown beneath it in red. */
  error?: string;
  /** Shows a search box at the top of the picker that filters by label. */
  searchable?: boolean;
  /** Placeholder for the search box when `searchable`. */
  searchPlaceholder?: string;
};

const SelectComponent: React.FC<SelectProps> = ({
  label,
  required = false,
  options,
  value,
  placeholder = 'Select',
  onChange,
  marginBottom = 0,
  paddingRight = 28,
  containerStyle,
  style,
  error,
  searchable = false,
  searchPlaceholder = 'Search…',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const visibleOptions = useMemo(() => {
    if (!searchable) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o => o.label.toLowerCase().includes(q));
  }, [options, query, searchable]);

  /**
   * Opening the picker puts the keyboard away first.
   *
   * An open keyboard is drawn over the lower half of any modal. The options
   * underneath are still in the view tree and still report themselves as
   * tappable — but the keyboard window takes the touch before the modal ever
   * sees it, so they simply cannot be chosen.
   *
   * On a seven-option list opened from the field above it, that was five of
   * the seven: tapping them dismissed the picker and left the previous value.
   * A picker accepts no typing, so there is nothing the keyboard is for here.
   */
  const openPicker = useCallback(() => {
    Keyboard.dismiss();
    setQuery('');
    setOpen(true);
  }, []);

  const closePicker = useCallback(() => {
    setQuery('');
    setOpen(false);
  }, []);

  const selected = useMemo(
    () => options.find(o => o.value === value),
    [options, value],
  );

  const handleSelect = useCallback(
    (option: SelectOption) => {
      onChange?.(option.value);
      setQuery('');
      setOpen(false);
    },
    [onChange],
  );

  return (
    <View style={[{ marginBottom: s(marginBottom) }, containerStyle]}>
      {label ? <FieldLabel required={required}>{label}</FieldLabel> : null}

      <Pressable
        onPress={openPicker}
        accessibilityRole="button"
        accessibilityLabel={
          error ? `${label ?? placeholder}, ${error}` : (label ?? placeholder)
        }
        accessibilityValue={{ text: selected?.label ?? placeholder }}
        style={[
          styles.control,
          { paddingRight: s(paddingRight) },
          error ? styles.controlInvalid : null,
          style,
        ]}
      >
        <Text
          style={selected ? styles.valueText : styles.placeholderText}
          numberOfLines={1}
        >
          {selected?.label ?? placeholder}
        </Text>
        <View style={styles.chevron}>
          {/* `<polyline points="6 9 12 15 18 9"/>` == chevron-down */}
          <Icon name="chevron-right" size={12} color={palette.slate400} />
        </View>
      </Pressable>

      <FieldError>{error}</FieldError>

      {/*
        The picker sits wider than `CenterModal`'s default.

        A dialog of three or four actions reads well inset; a picker is a list
        of option rows whose labels run long — "19 Ft Truck (up to 12 Ton)", a
        registration plus its status — and the narrower margin buys the room
        that keeps them on one line. It is the one place a different width is
        deliberate, so it is stated here rather than left to the default.
      */}
      <CenterModal
        visible={open}
        onClose={closePicker}
        padding={0}
        style={styles.dialog}
      >
        {/*
          The same navy cap the Upload Document dialog wears.

          This picker used to be a plain white drawer with a grip and a red
          caption, which read as a different app to the dialog one field below
          it. Sharing the header, the card rows and the tile treatment makes
          the two feel like one product — and being centred rather than
          bottom-anchored sidesteps the drawer's other problem entirely: a
          sheet welded to the bottom of the screen sat 204px clear of it,
          because a modal lays its contents out inside the app's content area
          while its window covers the display.
        */}
        <LinearGradient
          colors={gradients.navyHero as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.header}
        >
          <RadialGlow
            size={110}
            color={palette.gold}
            opacity={0.28}
            top={-34}
            right={-24}
          />
          <View style={styles.headerIcon}>
            <Icon name="chevron-down" size={20} color={palette.gold} />
          </View>
          <Text style={styles.headerTitle}>{label ?? 'Select'}</Text>
          <Text style={styles.headerSubtitle}>
            {selected ? selected.label : `${options.length} to choose from`}
          </Text>
        </LinearGradient>

        <View style={styles.body}>
          {searchable ? (
            <View style={styles.searchBox}>
              <Icon name="search" size={14} color={palette.slate400} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={searchPlaceholder}
                placeholderTextColor={palette.slate400}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {query.length > 0 ? (
                <Pressable
                  onPress={() => setQuery('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  hitSlop={8}
                >
                  <Icon name="x" size={14} color={palette.slate400} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {searchable && visibleOptions.length === 0 ? (
            <Text style={styles.noMatch}>No match for “{query.trim()}”.</Text>
          ) : null}

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            {visibleOptions.map((option, index) => {
              const isActive = option.value === value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => handleSelect(option)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  style={({ pressed }) => [
                    styles.option,
                    option.detail ? styles.optionTall : null,
                    index > 0 ? styles.optionGap : null,
                    isActive ? styles.optionActive : null,
                    pressed ? styles.optionPressed : null,
                  ]}
                >
                  <View
                    style={[
                      styles.optionTile,
                      isActive ? styles.optionTileActive : null,
                    ]}
                  >
                    <Icon
                      name={isActive ? 'check' : 'chevron-right'}
                      size={14}
                      color={isActive ? palette.white : palette.slate400}
                      strokeWidth={isActive ? 3 : 2}
                    />
                  </View>

                  {option.detail ? (
                    <View style={styles.optionBody}>
                      <Text
                        style={isActive ? styles.optionTextOn : styles.optionText}
                        numberOfLines={2}
                      >
                        {option.label}
                      </Text>
                      <View style={styles.optionDetail}>{option.detail}</View>
                    </View>
                  ) : (
                    <Text
                      style={isActive ? styles.optionLabelOn : styles.optionLabel}
                      numberOfLines={2}
                    >
                      {option.label}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            onPress={closePicker}
            accessibilityRole="button"
            accessibilityLabel="Close picker"
            style={({ pressed }) => [
              styles.cancel,
              pressed ? styles.optionPressed : null,
            ]}
          >
            <Text style={styles.cancelText}>CANCEL</Text>
          </Pressable>
        </View>
      </CenterModal>
    </View>
  );
};

const styles = StyleSheet.create({
  control: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingLeft: s(11),
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
  },
  controlInvalid: {
    borderColor: palette.red,
  },
  valueText: {
    ...typography.input,
    color: palette.navy,
    flex: 1,
  },
  placeholderText: {
    ...font(11, '500', { color: palette.slate400 }),
    flex: 1,
  },
  chevron: {
    position: 'absolute',
    right: s(10),
    // The CSS chevron points down; the shared glyph points right.
    transform: [{ rotate: '90deg' }],
  },
  /** 5% a side, against `CenterModal`'s 8% — see the note at the modal. */
  dialog: { marginHorizontal: wp(5) },

  header: {
    alignItems: 'center',
    paddingTop: s(20),
    paddingBottom: s(18),
    paddingHorizontal: s(18),
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  headerIcon: {
    width: s(42),
    height: s(42),
    borderRadius: radius.full,
    backgroundColor: 'rgba(245,166,35,0.18)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245,166,35,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(10),
  },
  /*
   * Smaller and tracked, which is where the premium feel comes from.
   *
   * Weight was carrying the hierarchy on its own at 15/800, which reads as
   * loud rather than considered. Dropping the size and letting negative
   * tracking tighten the word does the same job more quietly, and leaves the
   * card's whitespace — not its type — as the dominant impression.
   */
  headerTitle: font(13, '800', { color: palette.white, letterSpacing: -0.2 }),
  headerSubtitle: {
    ...font(9, '600', { color: palette.white, letterSpacing: 0.2 }),
    opacity: 0.75,
    marginTop: s(3),
    textAlign: 'center',
  },

  // `flexShrink` so that when room is tight it is the *list* that gives way.
  // The action below it must never be what gets squeezed off the card.
  body: { padding: s(14), flexShrink: 1, minHeight: 0 },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingHorizontal: s(11),
    paddingVertical: s(8),
    marginBottom: s(10),
    backgroundColor: palette.surfaceAlt,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    ...font(11, '600', { color: palette.navy }),
  },
  noMatch: {
    ...font(10, '600', { color: palette.slate500 }),
    textAlign: 'center',
    paddingVertical: s(16),
  },

  /*
   * Capped against the screen's height, not its width.
   *
   * This was `s(300)` — and `s()` scales by screen *width*, so a vertical
   * limit was being derived from a horizontal measurement. On this handset it
   * worked out at 43% of the height by coincidence; on a short wide screen it
   * would have exceeded it. `hp` asks the question actually being asked.
   */
  list: {
    maxHeight: hp(42),
    flexShrink: 1,
    minHeight: 0,
    marginBottom: s(10), // + the cancel's own 4px above its rule
  },
  /*
   * Room for the cards' shadows inside the scroll area.
   *
   * A ScrollView clips its children, so a card flush against the edge loses
   * the shadow that separates it from the one behind — and the last row ended
   * up looking cut off rather than scrollable.
   */
  listContent: { paddingVertical: s(3), paddingHorizontal: s(2) },

  option: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(11),
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.xl,
    ...shadows.card,
  },
  optionGap: { marginTop: s(8) },
  // A row with papers under its label is tall; the tile sits at its top.
  optionTall: { alignItems: 'flex-start' },
  optionActive: {
    backgroundColor: palette.goldTint,
    borderColor: palette.gold,
  },
  optionPressed: { opacity: 0.72 },
  optionTile: {
    width: s(32),
    height: s(32),
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surfaceAlt,
    flexShrink: 0,
    marginRight: s(12),
  },
  optionTileActive: { backgroundColor: palette.gold },
  optionLabel: {
    ...font(11, '600', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
  },
  optionLabelOn: {
    ...font(11, '800', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
  },
  // A label with a detail under it: the column takes the row's spare width,
  // and the label inside it is plain text — `flex: 1` on a child of a column
  // sized by its content would collapse it.
  optionBody: { flex: 1, minWidth: 0 },
  optionText: font(11, '600', { color: palette.navy }),
  optionTextOn: font(11, '800', { color: palette.navy }),
  optionDetail: { marginTop: s(5) },

  /*
   * The action, set apart from the list rather than stacked onto it.
   *
   * It had `marginTop: s(2)` and a tinted background with the same radius as
   * the option rows, so it sat flush under the last white card and read as one
   * more item in the list — the thing you scroll past, not the way out. A
   * hairline and real space above it make it a footer; the border gives it an
   * edge of its own so it stops borrowing the cards' shape.
   */
  cancel: {
    marginTop: s(4),
    paddingTop: s(12),
    paddingBottom: s(2),
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  // Micro-label treatment: small, heavy, widely tracked. Uppercase at this
  // size needs the extra spacing or the letters run together.
  cancelText: font(10, '800', { color: palette.slate500, letterSpacing: 1.2 }),
});

export const Select = memo(SelectComponent);
Select.displayName = 'Select';
