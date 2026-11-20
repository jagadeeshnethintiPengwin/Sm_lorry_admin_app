import React, { memo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { Icon, type IconName } from '@components/common/Icon';
import { HighlightText } from '@components/common/ListSearch';
import { alpha, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { hp, s } from '@theme/metrics';
import {
  TRIP_SORTS,
  entityChipLabel,
  sortLabel,
  type SuggestionGroup,
  type SuggestionRow,
  type TripEntity,
  type TripSort,
} from '@utils/tripSuggest';

/**
 * The Trips search's pieces, as on the web panel: the customers, drivers and
 * vehicles behind what was typed (a list under the box — not a popover, so
 * nothing is clipped — and only a helper to narrow: tapping one applies its
 * chip, nothing navigates), the chip a picked one leaves, and the list's Sort.
 */

// -------------------------------------------------------------- suggestions

const GROUP_ICON: Record<SuggestionGroup['key'], IconName> = {
  customers: 'building-2',
  drivers: 'user',
  vehicles: 'truck',
};

/** What a row says to the screen reader: "Vehicle AP31TE6165, 4 trips · 1 live". */
export const suggestionA11yLabel = (row: SuggestionRow): string =>
  `${row.kind[0].toUpperCase()}${row.kind.slice(1)} ${row.title}, ${row.countLabel}`;

export type TripSuggestionListProps = {
  groups: readonly SuggestionGroup[];
  /** The text the rows answer — what is marked in them. */
  term: string;
  onPick: (row: SuggestionRow) => void;
  onHide: () => void;
};

const TripSuggestionListComponent: React.FC<TripSuggestionListProps> = ({
  groups,
  term,
  onPick,
  onHide,
}) => (
  <View style={styles.panel} testID="trip-suggestions">
    <ScrollView
      style={styles.panelScroll}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
    >
      {groups.map(group => (
        <View key={group.key} accessibilityLabel={group.title}>
          <Text style={styles.groupTitle}>{group.title.toUpperCase()}</Text>
          {group.rows.map(row => (
            <Pressable
              key={row.key}
              testID={`suggestion-${row.key}`}
              onPress={() => onPick(row)}
              accessibilityRole="button"
              accessibilityLabel={suggestionA11yLabel(row)}
              accessibilityHint="Shows all of their trips in this list"
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <View style={styles.rowIcon}>
                <Icon name={GROUP_ICON[group.key]} size={13} color={palette.navy} />
              </View>
              <View style={styles.rowBody}>
                <HighlightText
                  text={row.title}
                  query={term}
                  style={styles.rowTitle}
                  numberOfLines={1}
                />
                {row.subtitle ? (
                  <HighlightText
                    text={row.subtitle}
                    query={term}
                    style={styles.rowSub}
                    numberOfLines={1}
                  />
                ) : null}
              </View>
              <View style={[styles.countChip, row.noTrips && styles.countChipEmpty]}>
                <Text
                  style={[styles.countText, row.noTrips && styles.countTextEmpty]}
                  numberOfLines={1}
                >
                  {row.countLabel}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ))}
    </ScrollView>
    <View style={styles.panelFoot}>
      <Text style={styles.footHint} numberOfLines={1}>
        Tap one to see all of their trips
      </Text>
      <Pressable
        onPress={onHide}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Hide the suggestions"
      >
        <Text style={styles.footHide}>Hide</Text>
      </Pressable>
    </View>
  </View>
);

export const TripSuggestionList = memo(TripSuggestionListComponent);
TripSuggestionList.displayName = 'TripSuggestionList';

// --------------------------------------------------------------------- chip

/** "Vehicle: AP31TE6165 ×" — the picked entity, and how the trips under it add up. */
const TripEntityBarComponent: React.FC<{
  entity: Pick<TripEntity, 'kind' | 'label'>;
  headline: string;
  onClear: () => void;
}> = ({ entity, headline, onClear }) => {
  const label = entityChipLabel(entity);
  return (
    <View style={styles.entityBar}>
      <View style={styles.chip}>
        <Text style={styles.chipText} numberOfLines={1}>
          {label}
        </Text>
        <Pressable
          onPress={onClear}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove the filter ${label}`}
          testID="entity-chip-clear"
          style={styles.chipX}
        >
          <Icon name="x" size={10} color={palette.white} strokeWidth={2.6} />
        </Pressable>
      </View>
      <Text style={styles.headline} accessibilityLiveRegion="polite" testID="entity-headline">
        {headline}
      </Text>
    </View>
  );
};

export const TripEntityBar = memo(TripEntityBarComponent);
TripEntityBar.displayName = 'TripEntityBar';

// --------------------------------------------------------------------- sort

/** The list's order, as a pill beside Export: "Live first ▾". */
const TripSortPillComponent: React.FC<{ sort: TripSort; onPress: () => void }> = ({
  sort,
  onPress,
}) => (
  <Pressable
    onPress={onPress}
    hitSlop={6}
    accessibilityRole="button"
    accessibilityLabel={`Sort: ${sortLabel(sort)}. Change the order`}
    testID="trip-sort-pill"
    style={({ pressed }) => [styles.sortPill, pressed && styles.rowPressed]}
  >
    <Icon name="arrow-up-down" size={11} color={palette.navy} />
    <Text style={styles.sortPillText}>{sortLabel(sort)}</Text>
    <Icon name="chevron-down" size={11} color={palette.slate500} />
  </Pressable>
);

export const TripSortPill = memo(TripSortPillComponent);
TripSortPill.displayName = 'TripSortPill';

type TripSortSheetProps = {
  visible: boolean;
  sort: TripSort;
  onPick: (sort: TripSort) => void;
  onClose: () => void;
};

/**
 * The orders to pick from, in a small sheet from the bottom. A plain fading
 * `Modal` — no layout animation — with the sheet kept clear of the home
 * indicator.
 *
 * The Modal is a native window of its own, so the inset is measured inside
 * it: a provider in the Modal, seeded with the window's metrics so the first
 * frame is not blank. It used to be read from the screen's context, outside
 * the Modal — the insets of a different window.
 */
const TripSortSheetComponent: React.FC<TripSortSheetProps> = props => (
  <Modal
    visible={props.visible}
    transparent
    animationType="fade"
    onRequestClose={props.onClose}
    statusBarTranslucent
  >
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <TripSortBody {...props} />
    </SafeAreaProvider>
  </Modal>
);

const TripSortBody: React.FC<TripSortSheetProps> = ({ sort, onPick, onClose }) => {
  const insets = useSafeAreaInsets();
  const bottom = s(14) + insets.bottom;
  return (
    <View style={styles.scrim}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      <View style={[styles.sheet, { paddingBottom: bottom }]}>
        <View style={styles.grip} />
        <Text style={styles.sheetTitle}>Sort trips</Text>
        {TRIP_SORTS.map(option => {
          const on = option.key === sort;
          return (
            <Pressable
              key={option.key}
              onPress={() => onPick(option.key)}
              accessibilityRole="radio"
              // A radio is announced "checked"; `selected` is the tab's state.
              accessibilityState={{ checked: on }}
              accessibilityLabel={option.label}
              testID={`trip-sort-${option.key}`}
              style={({ pressed }) => [
                styles.sortRow,
                on && styles.sortRowOn,
                pressed && styles.rowPressed,
              ]}
            >
              <Text style={on ? styles.sortRowTextOn : styles.sortRowText}>
                {option.label}
              </Text>
              {on ? <Icon name="check" size={14} color={palette.navy} strokeWidth={2.6} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

export const TripSortSheet = memo(TripSortSheetComponent);
TripSortSheet.displayName = 'TripSortSheet';

const styles = StyleSheet.create({
  panel: {
    backgroundColor: palette.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  panelScroll: { maxHeight: hp(42) },
  groupTitle: {
    ...font(8, '800', { color: palette.slate400, letterSpacing: 0.6 }),
    paddingTop: s(8),
    paddingBottom: s(3),
    paddingHorizontal: s(14),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(7),
    paddingHorizontal: s(12),
  },
  rowPressed: { opacity: 0.6 },
  rowIcon: {
    width: s(26),
    height: s(26),
    borderRadius: radius.md,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: font(10.5, '800', { color: palette.navy }),
  rowSub: { ...font(8.5, '600', { color: palette.slate500 }), marginTop: s(1) },
  countChip: {
    marginLeft: s(8),
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
  },
  countChipEmpty: { backgroundColor: palette.surfaceAlt },
  countText: font(8, '800', { color: palette.navy }),
  countTextEmpty: { color: palette.slate400, fontWeight: '700' },
  panelFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(6),
    paddingHorizontal: s(14),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  footHint: { ...font(8, '700', { color: palette.slate400 }), flex: 1, marginRight: s(8) },
  footHide: font(9, '800', { color: palette.navy }),

  entityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingTop: s(10),
    paddingHorizontal: s(12),
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: '100%',
    paddingVertical: s(4),
    paddingLeft: s(10),
    paddingRight: s(5),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
    marginRight: s(8),
  },
  chipText: { ...font(9.5, '800', { color: palette.white }), flexShrink: 1 },
  chipX: {
    width: s(16),
    height: s(16),
    borderRadius: s(8),
    marginLeft: s(6),
    backgroundColor: alpha.white20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: { ...font(9.5, '800', { color: palette.navy }), marginVertical: s(3) },

  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
    marginRight: s(6),
  },
  sortPillText: { ...font(9, '800', { color: palette.navy }), marginHorizontal: s(4) },

  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: alpha.scrim },
  sheet: {
    backgroundColor: palette.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: s(10),
    paddingHorizontal: s(14),
  },
  grip: {
    alignSelf: 'center',
    width: s(36),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: palette.gray200,
    marginBottom: s(12),
  },
  sheetTitle: { ...font(12, '800', { color: palette.navy }), marginBottom: s(8) },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(11),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    marginBottom: s(4),
  },
  sortRowOn: { backgroundColor: palette.navyTint },
  sortRowText: font(11, '700', { color: palette.slate700 }),
  sortRowTextOn: font(11, '800', { color: palette.navy }),
});
