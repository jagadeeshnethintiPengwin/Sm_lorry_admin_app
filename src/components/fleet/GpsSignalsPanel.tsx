import React, { memo, useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Icon } from '@components/common/Icon';
import { DateField } from '@components/inputs/DateField';
import {
  signalsKey,
  useGpsSignals,
  useNow,
  type GpsSignalsSubject,
} from '@hooks/useGpsSignals';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  LOG_PAGE_SIZE,
  NO_SIGNAL_RED,
  SOURCE_META,
  TONE_COLOURS,
  countText,
  gapRows,
  hourlyStrip,
  istDayMonth,
  istToday,
  pageOf,
  signalLog,
  summaryChips,
  type HourCell,
  type LogRow,
  type SignalSummary,
  type Signals,
  type StripWindow,
} from '@utils/gpsSignals';
import { mapsLink } from '@utils/routeHistory';

/**
 * "GPS signals" — what a driver's phone actually sent, laid out so the
 * office can see a five-minute hole at a glance. The web panel's
 * `GpsSignalsPanel`, from the same view-model (`@utils/gpsSignals`):
 *
 *   chips · Last signal 2 min ago · Points 512 · Heartbeats 3 · Longest gap
 *     1 h 21 min · 5-min coverage 86% (green ≥ 95, amber ≥ 80, red below)
 *   an hour-by-hour strip coloured by coverage, red wherever a gap fell —
 *     tap an hour for its figures
 *   the gaps, newest first — "No signal 20:09 → 21:30 · 1 h 21 min"
 *   the signal log — every fix and heartbeat, newest first, a page at a time
 *     ("No GPS signals today." when there is none: the strip and the gaps
 *     still show the silence)
 *
 * On a driver's profile it reads one India-time day (`DriverGpsSignals`, with
 * a day picker); on a trip, the trip's window (`TripGpsSignals`). Re-read
 * once a minute while the screen is in front. A server without the read
 * says so calmly rather than as an error.
 */

type Props = {
  /** Whose signals; null reads nothing. */
  subject: GpsSignalsSubject | null;
  /** A day (24 hours) or a trip's window (an hour per cell). */
  window: StripWindow;
  /** The driver should be sending now (online / on a trip, and it is today). */
  expectLive: boolean;
  /** The day picker, under the title. */
  toolbar?: React.ReactNode;
  /** "View on route history" — the history map on this day or trip. */
  onOpenHistory?: (() => void) | null;
  /**
   * When set, the long signal log is not drawn inline — a button opens it on
   * its own screen instead (Trip Details, to keep that screen light). Absent,
   * the log shows inline as before (the driver profile).
   */
  onOpenLog?: (() => void) | null;
  /** `today` / `on 5 Oct` / `on this trip` — for the empty line. */
  scopeText: string;
};

export const GpsSignalsPanel: React.FC<Props> = memo(
  ({ subject, window: stripWindow, expectLive, toolbar, onOpenHistory, onOpenLog, scopeText }) => {
    const { signals, loading, error, missing, retry } = useGpsSignals(subject);
    const key = subject ? signalsKey(subject) : '';

    return (
      <View accessibilityLabel="GPS signals" testID="gps-signals-panel">
        <View style={styles.headRow}>
          <Text style={styles.section}>GPS SIGNALS</Text>
          {loading && signals ? (
            <ActivityIndicator size="small" color={palette.slate400} style={styles.headSpin} />
          ) : null}
          {onOpenHistory && !missing ? (
            <Pressable
              onPress={onOpenHistory}
              hitSlop={s(8)}
              accessibilityRole="link"
              accessibilityLabel="View on route history"
              style={({ pressed }) => [styles.historyLink, pressed ? styles.pressed : null]}
            >
              <Icon name="route" size={12} color={palette.navy} />
              <Text style={styles.historyText}>View on route history →</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.panel}>
          {toolbar ? <View style={styles.toolbar}>{toolbar}</View> : null}

          {loading && !signals ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color={palette.navy} />
              <Text style={styles.loadingText}>Reading the signals…</Text>
            </View>
          ) : missing ? (
            <View style={styles.calm}>
              <Text style={styles.calmText}>
                GPS signals are not available on this server yet — they appear here once it is
                updated.
              </Text>
            </View>
          ) : error && !signals ? (
            <View style={styles.failed} accessibilityRole="alert">
              <Text style={styles.failedText}>{`Could not load the GPS signals. ${error}`}</Text>
              <Pressable
                onPress={retry}
                accessibilityRole="button"
                accessibilityLabel="Try again"
                style={({ pressed }) => [styles.retry, pressed ? styles.pressed : null]}
              >
                <Icon name="refresh-cw" size={11} color={palette.redDark} />
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : signals ? (
            <SignalsBody
              key={key}
              signals={signals}
              stripWindow={stripWindow}
              expectLive={expectLive}
              scopeText={scopeText}
              onOpenLog={onOpenLog}
              stale={error}
            />
          ) : null}
        </View>
      </View>
    );
  },
);
GpsSignalsPanel.displayName = 'GpsSignalsPanel';

/* ================================================================ the read */

/** Keyed by subject, so a new day or trip starts the log on its first page. */
const SignalsBody: React.FC<{
  signals: Signals;
  stripWindow: StripWindow;
  expectLive: boolean;
  scopeText: string;
  /** When set, a button opens the log on its own screen instead of inline. */
  onOpenLog?: (() => void) | null;
  /** A failed re-read's reason — the last read stays up beneath it. */
  stale: string | null;
}> = ({ signals, stripWindow, expectLive, scopeText, onOpenLog, stale }) => {
  const empty = signals.points.length === 0 && signals.heartbeats.length === 0;
  return (
    <>
      {stale ? (
        <Text style={styles.stale}>{`Could not refresh — showing the last read. ${stale}`}</Text>
      ) : null}
      <Chips summary={signals.summary} expectLive={expectLive} />
      {/* An empty day still has its strip and its gaps — the server sends the
          whole silence, so the due hours go red; only the log has nothing. */}
      <HourStrip signals={signals} stripWindow={stripWindow} />
      <Gaps signals={signals} />
      {empty ? (
        <View style={[styles.calm, styles.blockGap]}>
          <Text style={styles.calmText}>{`No GPS signals ${scopeText}.`}</Text>
        </View>
      ) : onOpenLog ? (
        <LogButton signals={signals} onPress={onOpenLog} />
      ) : (
        <SignalLogList signals={signals} />
      )}
    </>
  );
};

/** Opens the full signal log on its own screen — keeps a heavy list off the
 * trip detail scroll. Carries the entry count so the office knows the size. */
const LogButton: React.FC<{ signals: Signals; onPress: () => void }> = ({
  signals,
  onPress,
}) => {
  const count = useMemo(() => signalLog(signals).length, [signals]);
  return (
    <View style={styles.blockGap}>
      <Text style={styles.label}>SIGNAL LOG</Text>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`View the full signal log, ${countText(count)} ${count === 1 ? 'entry' : 'entries'}`}
        style={({ pressed }) => [styles.logButton, pressed ? styles.pressed : null]}
      >
        <Icon name="list" size={14} color={palette.navy} />
        <Text style={styles.logButtonText}>
          {`View signal log · ${countText(count)} ${count === 1 ? 'entry' : 'entries'}`}
        </Text>
        <Icon name="chevron-right" size={14} color={palette.navy} />
      </Pressable>
    </View>
  );
};

/** The summary chips, on their own clock so "Last signal 2 min ago" counts up. */
const Chips: React.FC<{ summary: SignalSummary; expectLive: boolean }> = ({
  summary,
  expectLive,
}) => {
  const now = useNow(1000);
  const chips = summaryChips(summary, now, expectLive);
  return (
    <View style={styles.chips}>
      {chips.map(chip => (
        <View
          key={chip.key}
          style={[styles.chip, { backgroundColor: TONE_COLOURS[chip.tone].bg }]}
        >
          <Text style={[styles.chipText, { color: TONE_COLOURS[chip.tone].fg }]}>
            {chip.text}
          </Text>
        </View>
      ))}
    </View>
  );
};

/* ================================================================ the strip */

const STRIP_KEY = [
  ['green', '≥ 95%'],
  ['amber', '≥ 80%'],
  ['red', 'below / gap > 5 min'],
  ['empty', 'not due'],
] as const;

/**
 * The hour-by-hour coverage strip, with its key: 24 cells for a day, one per
 * hour across a trip (scrolling sideways, the date over the first hour and
 * each midnight). Counted to the minute — a second-by-second rebuild of every
 * cell buys nothing. A tapped hour spells out its figures under the strip.
 */
const HourStrip: React.FC<{ signals: Signals; stripWindow: StripWindow }> = memo(
  ({ signals, stripWindow }) => {
    const now = useNow(30_000);
    const minute = Math.floor(now / 60_000);
    const cells = useMemo(
      () => hourlyStrip(signals, stripWindow, minute * 60_000),
      [signals, stripWindow, minute],
    );
    const [tapped, setTapped] = useState<number | null>(null);
    const tappedCell = cells.find(cell => cell.start === tapped) ?? null;
    const tap = useCallback(
      (cell: HourCell) => setTapped(current => (current === cell.start ? null : cell.start)),
      [],
    );
    if (!cells.length) {
      return null;
    }
    const day = stripWindow.kind === 'day';
    return (
      <View style={styles.blockGap}>
        <Text style={styles.label}>5-MIN COVERAGE BY HOUR</Text>
        <View style={styles.stripKey}>
          {STRIP_KEY.map(([tone, text]) => (
            <View key={tone} style={styles.stripKeyItem}>
              <View style={[styles.stripKeySwatch, { backgroundColor: TONE_COLOURS[tone].fill }]} />
              <Text style={styles.stripKeyText}>{text}</Text>
            </View>
          ))}
        </View>
        {day ? (
          <View style={styles.dayStrip} accessibilityLabel="Coverage by hour">
            {cells.map((cell, index) => (
              <View
                key={cell.start}
                style={[styles.dayCell, index < cells.length - 1 ? styles.dayCellSpaced : null]}
              >
                <Cell cell={cell} picked={cell.start === tapped} onPress={tap} />
                <Text style={styles.hour}>{index % 3 === 0 ? cell.hour : ''}</Text>
              </View>
            ))}
          </View>
        ) : (
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            accessibilityLabel="Coverage by hour"
            contentContainerStyle={styles.tripStrip}
          >
            {cells.map(cell => (
              <View key={cell.start} style={styles.tripCell}>
                <Text style={styles.cellDay} numberOfLines={1}>
                  {cell.day ?? ''}
                </Text>
                <Cell cell={cell} picked={cell.start === tapped} onPress={tap} />
                <Text style={styles.hour}>{Number(cell.hour) % 3 === 0 ? cell.hour : ''}</Text>
              </View>
            ))}
          </ScrollView>
        )}
        {tappedCell ? (
          <Text style={styles.cellTitle} accessibilityLiveRegion="polite">
            {tappedCell.title}
          </Text>
        ) : null}
      </View>
    );
  },
);
HourStrip.displayName = 'HourStrip';

const Cell: React.FC<{ cell: HourCell; picked: boolean; onPress: (cell: HourCell) => void }> =
  memo(({ cell, picked, onPress }) => (
    <Pressable
      onPress={() => onPress(cell)}
      accessibilityRole="button"
      accessibilityLabel={cell.title}
      style={[
        styles.cell,
        { backgroundColor: TONE_COLOURS[cell.tone].fill },
        picked ? styles.cellPicked : null,
      ]}
    >
      {cell.gap ? <View style={styles.cellGap} /> : null}
    </Pressable>
  ));
Cell.displayName = 'HourCell';

/* ================================================================ the gaps */

const Gaps: React.FC<{ signals: Signals }> = memo(({ signals }) => {
  const gaps = useMemo(() => gapRows(signals.gaps), [signals.gaps]);
  return (
    <View style={styles.blockGap}>
      <Text style={styles.label}>{`GAPS${gaps.length ? ` (${gaps.length})` : ''}`}</Text>
      {gaps.length === 0 ? (
        <Text style={styles.noGaps}>No gaps over 5 min</Text>
      ) : (
        <ScrollView style={styles.gapList} nestedScrollEnabled>
          {gaps.map((gap, index) => (
            <View key={gap.key} style={[styles.gapRow, index > 0 ? styles.gapRowSpaced : null]}>
              <View style={styles.gapDot} />
              {/* Over several days a same-day gap's label carries no date of its own. */}
              {gap.manyDays && gap.sameDay ? (
                <View style={styles.gapDay}>
                  <Text style={styles.gapDayText}>{gap.day}</Text>
                </View>
              ) : null}
              <Text style={styles.gapText}>{gap.label}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
});
Gaps.displayName = 'Gaps';

/* ================================================================ the log */

/** The log a page at a time — `map`, not a list inside the screen's scroll. */
export const SignalLogList: React.FC<{ signals: Signals }> = memo(({ signals }) => {
  const log = useMemo(() => signalLog(signals), [signals]);
  const [page, setPage] = useState(0);
  const shown = pageOf(log, page, LOG_PAGE_SIZE);
  return (
    <View style={styles.blockGap}>
      <Text style={styles.label}>SIGNAL LOG</Text>
      <View style={styles.log}>
        {shown.rows.map((row, index) => (
          <LogLine key={row.key} row={row} first={index === 0} />
        ))}
      </View>
      {shown.pages > 1 ? (
        <View style={styles.pager}>
          <Pressable
            onPress={() => setPage(shown.page - 1)}
            disabled={shown.page === 0}
            hitSlop={s(6)}
            accessibilityRole="button"
            accessibilityLabel="Previous page"
            accessibilityState={{ disabled: shown.page === 0 }}
            style={({ pressed }) => [
              styles.pageButton,
              shown.page === 0 ? styles.pageOff : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Icon name="chevron-left" size={12} color={palette.navy} />
            <Text style={styles.pageText}>Prev</Text>
          </Pressable>
          <Text style={styles.pageCaption}>
            {`Showing ${countText(shown.first)}–${countText(shown.last)} of ${countText(log.length)}`}
          </Text>
          <Pressable
            onPress={() => setPage(shown.page + 1)}
            disabled={shown.page >= shown.pages - 1}
            hitSlop={s(6)}
            accessibilityRole="button"
            accessibilityLabel="Next page"
            accessibilityState={{ disabled: shown.page >= shown.pages - 1 }}
            style={({ pressed }) => [
              styles.pageButton,
              shown.page >= shown.pages - 1 ? styles.pageOff : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={styles.pageText}>Next</Text>
            <Icon name="chevron-right" size={12} color={palette.navy} />
          </Pressable>
        </View>
      ) : (
        <Text style={styles.entries}>
          {`${countText(log.length)} ${log.length === 1 ? 'entry' : 'entries'}`}
        </Text>
      )}
    </View>
  );
});
SignalLogList.displayName = 'SignalLogList';

const Badge: React.FC<{ text: string }> = ({ text }) => (
  <View style={styles.badge}>
    <Text style={styles.badgeText}>{text}</Text>
  </View>
);

/** One fix or heartbeat: when, then where, how sure, how fast, from what and how late. */
const LogLine: React.FC<{ row: LogRow; first: boolean }> = memo(({ row, first }) => {
  if (row.kind === 'heartbeat') {
    return (
      <View style={[styles.logRow, styles.beatRow, first ? null : styles.logRule]}>
        <View style={styles.logTop}>
          <Text style={styles.time}>{row.time}</Text>
          <Text style={styles.day}>{row.day}</Text>
          <View style={styles.badges}>
            <Badge text="Heartbeat" />
          </View>
        </View>
        <Text style={styles.beatText}>
          {row.text}
          <Text style={styles.beatFix}>{` · ${row.lastFix}`}</Text>
        </Text>
      </View>
    );
  }
  const meta = SOURCE_META[row.source];
  return (
    <View
      style={[styles.logRow, first ? null : styles.logRule, row.replay || row.late ? styles.logFaded : null]}
    >
      <View style={styles.logTop}>
        <Text style={styles.time}>{row.time}</Text>
        <Text style={styles.day}>{row.day}</Text>
        <View style={[styles.sourceDot, { backgroundColor: meta.colour }]} />
        <Text style={styles.source} numberOfLines={1}>
          {row.sourceText}
        </Text>
        <View style={styles.badges}>
          {row.replay ? <Badge text="Replayed" /> : null}
          {row.late ? <Badge text="Late" /> : null}
        </View>
      </View>
      <Pressable
        onPress={() => Linking.openURL(mapsLink(row.lat, row.lng)).catch(() => undefined)}
        hitSlop={s(4)}
        accessibilityRole="link"
        accessibilityLabel={`${row.where}. Open in Maps`}
        style={({ pressed }) => [styles.whereRow, pressed ? styles.pressed : null]}
      >
        <Text style={styles.where}>{row.where}</Text>
        <Icon name="external-link" size={9} color={palette.slate400} />
      </Pressable>
      <Text style={styles.facts}>
        {'Accuracy '}
        <Text style={row.wide ? styles.factWide : styles.factValue}>{row.accuracy}</Text>
        {' · Speed '}
        <Text style={styles.factValue}>{row.speed}</Text>
        {' · Delay '}
        <Text style={row.late ? styles.factLate : styles.factValue}>{row.delay}</Text>
      </Text>
    </View>
  );
});
LogLine.displayName = 'LogLine';

/* ================================================================ the two homes */

const DayStep: React.FC<{
  icon: 'chevron-left' | 'chevron-right';
  label: string;
  disabled?: boolean;
  onPress: () => void;
}> = ({ icon, label, disabled = false, onPress }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled }}
    style={({ pressed }) => [styles.step, disabled ? styles.stepOff : null, pressed ? styles.pressed : null]}
  >
    <Icon name={icon} size={15} color={palette.navy} />
  </Pressable>
);

/** `YYYY-MM-DD` moved by whole days. */
const shiftDay = (day: string, delta: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + delta * 86_400_000).toISOString().slice(0, 10);

/**
 * A driver's GPS signals, one India-time day at a time — today by default,
 * ‹ › a day either way, never a future one. `sending` (online or on a trip)
 * turns a quiet phone today into a red chip; a past day is history.
 */
export const DriverGpsSignals: React.FC<{
  driverId: string;
  sending: boolean;
  /** "View on route history" — the driver's history map on the picked day. */
  onOpenHistory?: (day: string) => void;
}> = memo(({ driverId, sending, onOpenHistory }) => {
  const today = useMemo(() => istToday(), []);
  const [day, setDay] = useState(today);
  const pick = useCallback((next: string) => setDay(next > today ? today : next), [today]);
  const subject = useMemo<GpsSignalsSubject>(
    () => ({ kind: 'driver', driverId, day }),
    [driverId, day],
  );
  const dayWindow = useMemo<StripWindow>(() => ({ kind: 'day', day }), [day]);
  const openHistory = useMemo(
    () => (onOpenHistory ? () => onOpenHistory(day) : null),
    [onOpenHistory, day],
  );
  return (
    <GpsSignalsPanel
      subject={subject}
      window={dayWindow}
      expectLive={sending && day === today}
      scopeText={day === today ? 'today' : `on ${istDayMonth(`${day}T12:00:00+05:30`)}`}
      onOpenHistory={openHistory}
      toolbar={
        <View style={styles.dayRow}>
          <DayStep icon="chevron-left" label="Previous day" onPress={() => pick(shiftDay(day, -1))} />
          <View style={styles.dayField}>
            <DateField value={day} onChange={pick} maximumDate={new Date()} marginBottom={0} />
          </View>
          <DayStep
            icon="chevron-right"
            label="Next day"
            disabled={day >= today}
            onPress={() => pick(shiftDay(day, 1))}
          />
          {day !== today ? (
            <Pressable
              onPress={() => setDay(today)}
              hitSlop={s(6)}
              accessibilityRole="button"
              accessibilityLabel="Today"
              style={({ pressed }) => [styles.todayButton, pressed ? styles.pressed : null]}
            >
              <Text style={styles.todayText}>Today</Text>
            </Pressable>
          ) : null}
        </View>
      }
    />
  );
});
DriverGpsSignals.displayName = 'DriverGpsSignals';

/** The trip's own window — from the server's `from` / `to`, an hour per cell. */
const TRIP_WINDOW: StripWindow = { kind: 'trip', from: null, to: null };

/** A trip's GPS signals across its window, once it has started. */
export const TripGpsSignals: React.FC<{
  tripId: string;
  /** Still on the road — a quiet phone is then worth a red chip. */
  live: boolean;
  onOpenHistory?: (() => void) | null;
  /** Opens the full log on its own screen, keeping Trip Details light. */
  onOpenLog?: (() => void) | null;
}> = memo(({ tripId, live, onOpenHistory, onOpenLog }) => {
  const subject = useMemo<GpsSignalsSubject>(() => ({ kind: 'trip', tripId }), [tripId]);
  return (
    <GpsSignalsPanel
      subject={subject}
      window={TRIP_WINDOW}
      expectLive={live}
      scopeText="on this trip"
      onOpenHistory={onOpenHistory}
      onOpenLog={onOpenLog}
    />
  );
});
TripGpsSignals.displayName = 'TripGpsSignals';

/* ================================================================ styles */

const MONO = { fontVariant: ['tabular-nums' as const] };

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },

  headRow: { flexDirection: 'row', alignItems: 'center', marginBottom: s(8) },
  section: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  headSpin: { marginLeft: s(6), transform: [{ scale: 0.7 }] },
  historyLink: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto' },
  historyText: { ...font(9.5, '800', { color: palette.navy }), marginLeft: s(4) },

  panel: {
    backgroundColor: palette.white,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    padding: s(11),
  },
  toolbar: { marginBottom: s(10) },
  blockGap: { marginTop: s(12) },

  dayRow: { flexDirection: 'row', alignItems: 'center' },
  dayField: { flex: 1, marginHorizontal: s(6) },
  step: {
    width: s(32),
    height: s(32),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: { opacity: 0.35 },
  todayButton: { marginLeft: s(8), paddingVertical: s(4) },
  todayText: { ...font(9.5, '800', { color: palette.navy }), textDecorationLine: 'underline' },

  loading: { flexDirection: 'row', alignItems: 'center', paddingVertical: s(14) },
  loadingText: { ...font(10, '700', { color: palette.slate500 }), marginLeft: s(8) },
  calm: {
    paddingVertical: s(12),
    paddingHorizontal: s(11),
    borderRadius: radius.md,
    backgroundColor: palette.screenBg,
  },
  calmText: font(10, '700', { color: palette.slate500, lineHeight: 1.4 }),
  failed: {
    paddingVertical: s(10),
    paddingHorizontal: s(11),
    borderRadius: radius.md,
    backgroundColor: '#fef2f2',
  },
  failedText: font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(8),
    paddingVertical: s(4),
    paddingHorizontal: s(8),
    borderRadius: radius.sm,
    borderWidth: s(1.2),
    borderColor: palette.redDark,
  },
  retryText: { ...font(9.5, '800', { color: palette.redDark }), marginLeft: s(4) },
  stale: {
    ...font(9, '700', { color: TONE_COLOURS.amber.fg, lineHeight: 1.35 }),
    marginBottom: s(8),
  },

  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -s(5) },
  chip: {
    paddingHorizontal: s(9),
    paddingVertical: s(4),
    borderRadius: radius.full,
    marginRight: s(5),
    marginTop: s(5),
  },
  chipText: font(9.5, '800'),

  label: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 1 }),
    marginBottom: s(5),
  },

  stripKey: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: s(6) },
  stripKeyItem: { flexDirection: 'row', alignItems: 'center', marginRight: s(9), marginTop: s(1) },
  stripKeySwatch: { width: s(9), height: s(9), borderRadius: s(2.5), marginRight: s(4) },
  stripKeyText: font(8.5, '700', { color: palette.slate500 }),
  dayStrip: { flexDirection: 'row' },
  dayCell: { flex: 1, alignItems: 'stretch' },
  dayCellSpaced: { marginRight: s(2) },
  tripStrip: { flexDirection: 'row' },
  tripCell: { width: s(18), marginRight: s(2), alignItems: 'stretch' },
  cell: { height: s(22), borderRadius: s(3), overflow: 'hidden', justifyContent: 'flex-end' },
  cellPicked: { borderWidth: s(1.5), borderColor: palette.navy },
  cellGap: { height: s(3), backgroundColor: NO_SIGNAL_RED },
  hour: { ...font(7.5, '700', { color: palette.slate500 }), textAlign: 'center', marginTop: s(2) },
  cellDay: { ...font(7.5, '800', { color: palette.navy }), height: s(11), width: s(40) },
  cellTitle: { ...font(9.5, '800', { color: palette.navy }), marginTop: s(5) },

  noGaps: font(10, '800', { color: TONE_COLOURS.green.fg }),
  gapList: { maxHeight: s(168) },
  gapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(8),
    paddingVertical: s(5),
    borderRadius: radius.sm,
    backgroundColor: TONE_COLOURS.red.bg,
  },
  gapRowSpaced: { marginTop: s(4) },
  gapDot: {
    width: s(6),
    height: s(6),
    borderRadius: radius.full,
    backgroundColor: NO_SIGNAL_RED,
    marginRight: s(7),
  },
  gapDay: {
    paddingHorizontal: s(5),
    paddingVertical: s(1),
    borderRadius: radius.xs,
    backgroundColor: palette.white,
    marginRight: s(6),
  },
  gapDayText: font(8.5, '800', { color: TONE_COLOURS.red.fg }),
  gapText: { ...font(10, '800', { color: TONE_COLOURS.red.fg }), flex: 1 },

  log: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    overflow: 'hidden',
  },
  logRow: { paddingVertical: s(6), paddingHorizontal: s(9) },
  logRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.gray200 },
  logFaded: { opacity: 0.75 },
  beatRow: { backgroundColor: '#fffbeb' },
  logTop: { flexDirection: 'row', alignItems: 'center' },
  time: { ...font(10, '800', { color: palette.navy }), ...MONO },
  day: { ...font(8.5, '600', { color: palette.slate500 }), marginLeft: s(4) },
  sourceDot: { width: s(7), height: s(7), borderRadius: radius.full, marginLeft: s(9) },
  source: { ...font(9, '700', { color: palette.slate700 }), marginLeft: s(4), flexShrink: 1 },
  badges: { flexDirection: 'row', marginLeft: 'auto', paddingLeft: s(6) },
  badge: {
    paddingHorizontal: s(5),
    paddingVertical: s(1),
    borderRadius: radius.xs,
    backgroundColor: TONE_COLOURS.amber.bg,
    marginLeft: s(4),
  },
  badgeText: font(8, '800', { color: TONE_COLOURS.amber.fg }),
  whereRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: s(2) },
  where: { ...font(9, '600', { color: palette.slate700 }), ...MONO, marginRight: s(3) },
  facts: { ...font(8.5, '600', { color: palette.slate500 }), marginTop: s(2) },
  factValue: font(8.5, '700', { color: palette.slate700 }),
  factWide: font(8.5, '800', { color: TONE_COLOURS.red.fg }),
  factLate: font(8.5, '800', { color: TONE_COLOURS.amber.fg }),
  beatText: { ...font(9.5, '700', { color: '#92400e' }), marginTop: s(2) },
  beatFix: font(9, '600', { color: palette.slate500 }),

  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(8),
  },
  pageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    paddingHorizontal: s(8),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
  },
  pageOff: { opacity: 0.35 },
  pageText: { ...font(9.5, '800', { color: palette.navy }), marginHorizontal: s(2) },
  pageCaption: font(9, '700', { color: palette.slate500 }),
  entries: { ...font(9, '700', { color: palette.slate500 }), marginTop: s(6) },
  logButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    backgroundColor: palette.screenBg,
  },
  logButtonText: { ...font(11, '800', { color: palette.navy }), marginLeft: s(8), flex: 1 },
});
