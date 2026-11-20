import React, { memo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Card } from '@components/common/Card';
import { Icon } from '@components/common/Icon';
import { useApi } from '@hooks/useApi';
import { bookingEditsService } from '@services/bookingEdits.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { changeLines, istStamp, type BookingChangeEntry } from '@utils/bookingEdit';

/**
 * CHANGE HISTORY — every edit made to a booking after it was placed: who made
 * it (the office or the customer, by name), when (India time), and each field
 * from → to. On Review Booking and on Trip Details, from
 * `GET /bookings/:id/changes` — the web panel's Change history card.
 *
 * The office may change anything at any stage, so the record of what changed
 * is what keeps that honest — a weight corrected after delivery is visible to
 * the next person who opens the trip, with the name of whoever corrected it.
 *
 * Reads on its own and again whenever the screen regains focus (`useApi`), so
 * coming back from Edit Booking shows the save just made at the top. The
 * latest five are shown, as on the web panel; the rest are a tap away.
 */
type Props = {
  /** The booking's id or reference; nothing is read while it is blank. */
  bookingId: string;
  style?: StyleProp<ViewStyle>;
};

/** How many saves show before "Show all" — the newest are what is asked about. */
const FIRST = 5;

/** Who made a save — the web panel's badge, and its stand-in for a missing name. */
const ACTOR = {
  office: {
    label: 'OFFICE',
    icon: 'building-2',
    bg: palette.navyTint,
    fg: palette.navy,
    nobody: 'The office',
  },
  customer: {
    label: 'CUSTOMER',
    icon: 'user',
    bg: palette.goldTint,
    fg: palette.goldText,
    nobody: 'The customer',
  },
} as const;

const Entry: React.FC<{ entry: BookingChangeEntry; divided: boolean }> = memo(
  ({ entry, divided }) => {
    const actor = ACTOR[entry.actorRole] ?? ACTOR.office;
    const lines = changeLines(entry);
    return (
      <View style={[styles.entry, divided ? styles.entryDivided : null]}>
        <View style={styles.entryHead}>
          <View style={[styles.badge, { backgroundColor: actor.bg }]}>
            <Icon name={actor.icon} size={10} color={actor.fg} strokeWidth={2.5} />
            <Text style={[styles.badgeText, { color: actor.fg }]}>{actor.label}</Text>
          </View>
          <Text style={styles.who} numberOfLines={1}>
            {entry.actorName || actor.nobody}
          </Text>
        </View>
        {entry.createdAt ? (
          <Text style={styles.when}>{istStamp(entry.createdAt)}</Text>
        ) : null}

        {lines.map(line => (
          <View
            key={line.key}
            style={styles.line}
            accessible
            accessibilityLabel={line.sentence}
          >
            <Text style={styles.lineLabel}>{line.label.toUpperCase()}</Text>
            {line.from === null && line.to === null ? null : (
              // Was → became, as on the web panel; "not set" and "cleared" for none.
              <Text style={styles.lineValue}>
                {line.from ? (
                  <Text style={styles.from}>{line.from}</Text>
                ) : (
                  <Text style={styles.muted}>not set</Text>
                )}
                <Text style={styles.arrow}>{'  →  '}</Text>
                {line.to ? (
                  <Text style={styles.to}>{line.to}</Text>
                ) : (
                  <Text style={styles.muted}>cleared</Text>
                )}
              </Text>
            )}
          </View>
        ))}
      </View>
    );
  },
);
Entry.displayName = 'BookingChangeEntry';

const BookingChangeHistoryComponent: React.FC<Props> = ({ bookingId, style }) => {
  const history = useApi(
    () =>
      bookingId
        ? bookingEditsService.changes(bookingId)
        : Promise.resolve([] as BookingChangeEntry[]),
    [bookingId],
    { cacheKey: 'booking-history' },
  );
  const [showAll, setShowAll] = useState(false);

  const entries = history.data ?? [];
  const shown = showAll ? entries : entries.slice(0, FIRST);

  let body: React.ReactNode;
  if (!history.data && history.loading) {
    body = (
      <View style={styles.state}>
        <ActivityIndicator size="small" color={palette.navy} />
        <Text style={styles.stateText}>Loading changes…</Text>
      </View>
    );
  } else if (!history.data && history.error) {
    body = (
      <Pressable
        onPress={history.refetch}
        accessibilityRole="button"
        accessibilityLabel="Retry loading the change history"
        style={({ pressed }) => [styles.state, pressed && styles.pressed]}
      >
        <Icon name="alert-circle" size={14} color={palette.slate400} />
        <Text style={styles.stateText}>
          Could not load the change history. Tap to try again.
        </Text>
      </Pressable>
    );
  } else if (!entries.length) {
    body = (
      <View style={styles.state}>
        <Icon name="history" size={14} color={palette.slate400} />
        <Text style={styles.stateText}>
          Nobody has changed this booking since it was placed.
        </Text>
      </View>
    );
  } else {
    body = (
      <>
        {shown.map((entry, index) => (
          <Entry key={entry.id} entry={entry} divided={index > 0} />
        ))}
        {entries.length > FIRST ? (
          <Pressable
            onPress={() => setShowAll(on => !on)}
            hitSlop={6}
            accessibilityRole="button"
            style={({ pressed }) => [styles.more, pressed && styles.pressed]}
          >
            <Text style={styles.moreText}>
              {showAll ? 'Show the latest only' : `Show all ${entries.length} changes`}
            </Text>
            <Icon
              name={showAll ? 'chevron-down' : 'chevron-right'}
              size={12}
              color={palette.red}
            />
          </Pressable>
        ) : null}
      </>
    );
  }

  return (
    <View style={style}>
      <Text style={styles.section}>
        {history.data ? `CHANGE HISTORY · ${entries.length}` : 'CHANGE HISTORY'}
      </Text>
      <Text style={styles.sub}>
        Every edit to the booking since it was placed — by the customer or the office, field by
        field. Times are IST.
      </Text>
      <Card padding={12}>{body}</Card>
    </View>
  );
};

export const BookingChangeHistory = memo(BookingChangeHistoryComponent);
BookingChangeHistory.displayName = 'BookingChangeHistory';

const styles = StyleSheet.create({
  section: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  sub: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(3),
    marginBottom: s(8),
  },

  // One save: who and when, then a line per field it changed.
  entry: { paddingVertical: s(2) },
  entryDivided: {
    marginTop: s(10),
    paddingTop: s(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  entryHead: { flexDirection: 'row', alignItems: 'center' },
  // Office / Customer, a pill before the name.
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
  },
  badgeText: { ...font(7.5, '800', { letterSpacing: 0.6 }), marginLeft: s(3) },
  who: {
    ...font(11, '800', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
    marginLeft: s(7),
  },
  when: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginTop: s(3),
    marginBottom: s(2),
  },

  line: { marginTop: s(6) },
  lineLabel: font(7.5, '800', { color: palette.slate500, letterSpacing: 0.6 }),
  lineValue: { ...font(10, '700', { color: palette.navy, lineHeight: 1.4 }), marginTop: s(1) },
  from: {
    ...font(10, '600', { color: palette.slate500 }),
    textDecorationLine: 'line-through',
  },
  arrow: font(10, '800', { color: palette.gold }),
  to: font(10, '800', { color: palette.navy }),
  muted: { ...font(9.5, '600', { color: palette.slate400 }), fontStyle: 'italic' },

  state: { flexDirection: 'row', alignItems: 'center' },
  stateText: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },

  more: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(12),
    paddingVertical: s(2),
  },
  moreText: { ...font(9.5, '800', { color: palette.red }), marginRight: s(4) },

  pressed: { opacity: 0.75 },
});
