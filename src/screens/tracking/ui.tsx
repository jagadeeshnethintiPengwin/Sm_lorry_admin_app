import React, { memo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { BlinkDot, Icon } from '@components/index';
import type { IconName } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import {
  PILL_STYLE,
  clockTime,
  formatMetres,
  type PillKind,
} from '@utils/liveFleet';

/**
 * Small pieces the three Live Tracking views share, so a pill, a chip or a
 * round map button looks the same in every one of them.
 */

/* ================================================================ pill */

/**
 * A status pill. Its wording decides its colour (`PILL_STYLE`), so a pill can
 * never say one thing in the colour of another.
 */
export const StatusPill: React.FC<{ label: string; kind: PillKind }> = memo(
  ({ label, kind }) => {
    const tone = PILL_STYLE[kind];
    return (
      <View
        style={[
          styles.pill,
          { backgroundColor: tone.bg },
          tone.border ? [styles.pillOutlined, { borderColor: tone.border }] : null,
        ]}
      >
        {kind === 'moving' ? (
          <BlinkDot color={palette.green} size={5} glow={false} style={styles.pillLead} />
        ) : kind === 'delivered' ? (
          <View style={styles.pillLead}>
            <Icon name="check-circle-2" size={10} color={tone.fg} />
          </View>
        ) : null}
        <Text style={[styles.pillText, { color: tone.fg }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    );
  },
);

/* ================================================================ separation */

/** `Driver 250 m from the lorry`, in red, wherever a separation is open. */
export const SeparationBanner: React.FC<{
  separation: { metres: number; since: string; place: string | null };
  detailed?: boolean;
  style?: StyleProp<ViewStyle>;
}> = memo(({ separation, detailed = false, style }) => (
  <View style={[styles.sepBanner, style]} accessibilityRole="alert">
    <Icon name="alert-triangle" size={12} color={palette.red} />
    <View style={styles.sepBody}>
      <Text style={styles.sepText}>
        Driver {formatMetres(separation.metres)} from the lorry
      </Text>
      {detailed ? (
        <Text style={styles.sepMeta}>
          {[
            `Since ${clockTime(separation.since)}`,
            separation.place ? `near ${separation.place}` : null,
            'the office has been alerted',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      ) : null}
    </View>
  </View>
));

/* ================================================================ progress */

/** A slim covered/total bar. */
export const ProgressTrack: React.FC<{ progress: number; done?: boolean }> = memo(
  ({ progress, done = false }) => (
    <View style={styles.track}>
      <View
        style={[
          styles.trackFill,
          done ? styles.trackFillDone : null,
          { width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` },
        ]}
      />
    </View>
  ),
);

/* ================================================================ buttons */

/** A round floating map button. */
export const RoundButton: React.FC<{
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
}> = memo(({ icon, label, onPress, active = false, size = 40, style }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected: active }}
    hitSlop={s(4)}
    style={({ pressed }) => [
      styles.round,
      { width: s(size), height: s(size) },
      active ? styles.roundOn : null,
      pressed ? styles.pressed : null,
      style,
    ]}
  >
    <Icon name={icon} size={size * 0.42} color={active ? palette.white : palette.navy} />
  </Pressable>
));

/** A compact labelled action inside a card: outline, or filled gold. */
export const CardAction: React.FC<{
  icon: IconName;
  label: string;
  onPress: () => void;
  variant?: 'outline' | 'gold' | 'navy';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}> = memo(({ icon, label, onPress, variant = 'outline', disabled = false, style }) => {
  const fg =
    variant === 'navy' ? palette.white : variant === 'gold' ? palette.navy : palette.navy;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: variant === 'navy' }}
      style={({ pressed }) => [
        styles.action,
        variant === 'gold' ? styles.actionGold : null,
        variant === 'navy' ? styles.actionNavy : null,
        disabled ? styles.actionDisabled : null,
        pressed ? styles.pressed : null,
        style,
      ]}
    >
      <Icon name={icon} size={13} color={fg} />
      <Text style={[styles.actionText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
});

/* ================================================================ chips */

export type ChipSpec<K extends string> = {
  key: K;
  label: string;
  count?: number;
  /** A colour dot before the label (the replay's lorry colours). */
  dot?: string;
};

/**
 * A horizontally scrolling row of chips. Floating over the map each chip
 * carries its own shadow, so the row needs no background of its own.
 */
export function ChipRow<K extends string>({
  chips,
  active,
  onPress,
  style,
}: {
  chips: ChipSpec<K>[];
  active: K | null;
  onPress: (key: K) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={style}
      contentContainerStyle={styles.chips}
    >
      {chips.map((chip, index) => {
        const on = chip.key === active;
        return (
          <Pressable
            key={chip.key}
            onPress={() => onPress(chip.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={
              chip.count !== undefined ? `${chip.label}, ${chip.count}` : chip.label
            }
            style={({ pressed }) => [
              styles.chip,
              on ? styles.chipOn : null,
              index === chips.length - 1 ? styles.chipLast : null,
              pressed ? styles.pressed : null,
            ]}
          >
            {chip.dot ? (
              <View style={[styles.chipDot, { backgroundColor: chip.dot }]} />
            ) : null}
            <Text style={on ? styles.chipTextOn : styles.chipText} numberOfLines={1}>
              {chip.label}
            </Text>
            {chip.count !== undefined ? (
              <View style={[styles.chipCount, on ? styles.chipCountOn : null]}>
                <Text style={on ? styles.chipCountTextOn : styles.chipCountText}>
                  {chip.count}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/* ================================================================ search */

export const SearchField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  accessibilityLabel: string;
}> = memo(({ value, onChange, placeholder, accessibilityLabel }) => (
  <View style={styles.search}>
    <Icon name="search" size={14} color={palette.slate400} />
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={palette.slate400}
      style={styles.searchInput}
      autoCapitalize="characters"
      autoCorrect={false}
      returnKeyType="search"
      accessibilityLabel={accessibilityLabel}
    />
    {value ? (
      <Pressable
        onPress={() => onChange('')}
        hitSlop={s(8)}
        accessibilityRole="button"
        accessibilityLabel="Clear search"
      >
        <Icon name="x" size={14} color={palette.slate500} />
      </Pressable>
    ) : null}
  </View>
));

/* ================================================================ facts */

/** A small uppercase label over a value — the stat grid in the cards. */
export const Stat: React.FC<{ label: string; value: string; style?: StyleProp<ViewStyle> }> =
  memo(({ label, value, style }) => (
    <View style={[styles.stat, style]}>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.statValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  ));

/** The white rounded card every floating panel is drawn on. */
export const floating = StyleSheet.create({
  card: {
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    ...shadows.elevatedCard,
  },
});

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: s(3),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
  },
  pillOutlined: { borderWidth: StyleSheet.hairlineWidth },
  pillLead: { marginRight: s(4) },
  pillText: font(8.5, '800', { letterSpacing: 0.3 }),

  sepBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(7),
    paddingHorizontal: s(9),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  sepBody: { flex: 1, marginLeft: s(6) },
  sepText: font(10, '800', { color: palette.redDark, lineHeight: 1.3 }),
  sepMeta: {
    ...font(9, '600', { color: palette.redDark, lineHeight: 1.35 }),
    marginTop: s(2),
  },

  track: {
    height: s(4),
    marginTop: s(6),
    borderRadius: radius.full,
    backgroundColor: palette.border,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: radius.full,
    backgroundColor: palette.gold,
  },
  trackFillDone: { backgroundColor: palette.green },

  round: {
    borderRadius: radius.full,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapMarker,
  },
  roundOn: { backgroundColor: palette.navy },

  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: s(32),
    paddingHorizontal: s(8),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.gray200,
    backgroundColor: palette.white,
  },
  actionGold: { backgroundColor: palette.gold, borderColor: palette.gold },
  actionNavy: { backgroundColor: palette.navy, borderColor: palette.navy },
  actionDisabled: { opacity: 0.45 },
  actionText: { ...font(10, '800'), marginLeft: s(5), flexShrink: 1 },

  chips: { paddingHorizontal: s(12) },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(28),
    paddingHorizontal: s(11),
    marginRight: s(6),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },
  chipLast: { marginRight: 0 },
  chipOn: { backgroundColor: palette.navy },
  chipDot: {
    width: s(8),
    height: s(8),
    borderRadius: radius.full,
    marginRight: s(5),
  },
  chipText: font(9.5, '700', { color: palette.slate700 }),
  chipTextOn: font(9.5, '800', { color: palette.white }),
  chipCount: {
    minWidth: s(16),
    height: s(16),
    marginLeft: s(5),
    paddingHorizontal: s(4),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipCountOn: { backgroundColor: 'rgba(255,255,255,0.18)' },
  chipCountText: font(8.5, '800', { color: palette.slate700 }),
  chipCountTextOn: font(8.5, '800', { color: palette.white }),

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(38),
    marginHorizontal: s(12),
    paddingHorizontal: s(12),
    backgroundColor: palette.white,
    borderRadius: radius.full,
    ...shadows.mapMarker,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    marginLeft: s(8),
    marginRight: s(8),
    ...font(11, '600', { color: palette.navy }),
  },

  stat: { flex: 1, minWidth: 0 },
  statLabel: font(7.5, '800', { color: palette.slate500, letterSpacing: 0.6 }),
  statValue: {
    ...font(11, '800', { color: palette.navy }),
    marginTop: s(2),
  },
});
