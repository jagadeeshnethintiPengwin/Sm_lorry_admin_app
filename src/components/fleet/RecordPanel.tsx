import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@components/common/Card';
import { Icon, type IconName } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * A record's analytics and its ways in — the phone's version of the web
 * profile's metric strip and section tabs.
 *
 * The panel puts Trips, Revenue, Expenses and Timeline behind tabs on one
 * page. A phone screen that already runs a hero, papers and a map would bury
 * a tab bar halfway down, so each section is a row here that opens its own
 * screen, and the metric cells above them open the same screens.
 */

export type Metric = {
  label: string;
  value: string;
  icon: IconName;
  color?: string;
  onPress?: () => void;
};

/** Metric cells, three to a row, each tappable into its section. */
export const MetricGrid = memo<{ metrics: readonly Metric[] }>(({ metrics }) => {
  const rows: Metric[][] = [];
  for (let i = 0; i < metrics.length; i += 3) {
    rows.push(metrics.slice(i, i + 3));
  }
  return (
    <Card padding={0} clip marginBottom={0}>
      {rows.map((row, r) => (
        <View key={r} style={[styles.metricRow, r > 0 && styles.metricRowDivider]}>
          {row.map((metric, c) => {
            const color = metric.color ?? palette.navy;
            const body = (
              <>
                <Icon name={metric.icon} size={12} color={color} />
                <Text style={[styles.metricValue, { color }]} numberOfLines={1}>
                  {metric.value}
                </Text>
                <Text style={styles.metricLabel} numberOfLines={1}>
                  {metric.label}
                </Text>
              </>
            );
            const cellStyle = [styles.metricCell, c > 0 && styles.metricCellDivider];
            return metric.onPress ? (
              <Pressable
                key={metric.label}
                onPress={metric.onPress}
                accessibilityRole="button"
                accessibilityLabel={`${metric.label}: ${metric.value}`}
                style={({ pressed }) => [cellStyle, pressed && styles.pressed]}
              >
                {body}
              </Pressable>
            ) : (
              <View
                key={metric.label}
                style={cellStyle}
                accessibilityLabel={`${metric.label}: ${metric.value}`}
              >
                {body}
              </View>
            );
          })}
          {/* A short last row keeps its cells the width of the others. */}
          {Array.from({ length: 3 - row.length }).map((_, i) => (
            <View key={`pad-${i}`} style={[styles.metricCell, styles.metricCellDivider]} />
          ))}
        </View>
      ))}
    </Card>
  );
});
MetricGrid.displayName = 'MetricGrid';

export type RecordLinkProps = {
  icon: IconName;
  title: string;
  subtitle?: string;
  /** A figure beside the chevron — `₹1.2L`, `14 trips`. */
  value?: string;
  tint?: string;
  color?: string;
  onPress: () => void;
  divider?: boolean;
  disabled?: boolean;
};

/** One way into a record's section: icon, name, a line, a figure, a chevron. */
export const RecordLink = memo<RecordLinkProps>(
  ({
    icon,
    title,
    subtitle,
    value,
    tint = palette.navyTint,
    color = palette.navy,
    onPress,
    divider,
    disabled,
  }) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={[title, value].filter(Boolean).join(', ')}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [
        styles.link,
        divider && styles.linkDivider,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <IconWell
        icon={icon}
        size={30}
        iconSize={15}
        backgroundColor={tint}
        color={color}
        borderRadius={radius.md}
      />
      <View style={styles.linkBody}>
        <Text style={styles.linkTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.linkSub} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={styles.linkValue}>{value}</Text> : null}
      <Icon name="chevron-right" size={14} color={palette.slate400} />
    </Pressable>
  ),
);
RecordLink.displayName = 'RecordLink';

const styles = StyleSheet.create({
  metricRow: { flexDirection: 'row' },
  metricRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(4),
  },
  metricCellDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: palette.divider,
  },
  metricValue: { ...font(14, '800', { lineHeight: 1.2 }), marginTop: s(3) },
  metricLabel: {
    ...font(7.5, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    textTransform: 'uppercase',
    marginTop: s(1),
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.white,
  },
  linkDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  linkBody: { flex: 1, minWidth: 0, marginLeft: s(10), marginRight: s(8) },
  linkTitle: font(11, '800', { color: palette.navy }),
  linkSub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  linkValue: { ...font(10, '800', { color: palette.navy }), marginRight: s(6) },
});
