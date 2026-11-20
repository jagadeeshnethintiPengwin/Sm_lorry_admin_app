import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

import {
  DAY_MS,
  HISTORY_DAYS,
  checkRange,
  defaultSpeed,
  istDate,
  istTime,
  playTime,
  spanLabel,
  withIstDate,
  withIstTime,
} from './replayWindows';
import { toValidDate } from './helpers';
import { matchUnits, subtitleQuery, type UnitOption } from './units';
import { SearchField, SearchHighlight } from './ui';

/**
 * The Replay view's two sheets: a custom start–end range, and the lorry to
 * replay alone. The web panel's custom-range dialog and lorry picker, in the
 * phone's own pickers.
 */

/** The pickers show and hand back India time, whatever the phone's zone. */
const IST_ZONE = 'Asia/Kolkata';

/* ================================================================ frame */

/*
 * A sheet rising from the bottom over a dimmed map. Its own Modal window
 * measures its own safe area — seeded from the app's, so the first frame
 * already clears the home indicator. Driven by the core Animated API:
 * reanimated's entering/exiting presets do not play on the New Architecture.
 * Exported for the Fleet screen's Sort sheet, so both rise the same way.
 */
/**
 * A dismiss that plays the sheet's exit first. A plain `onClose` unmounts the
 * window at once; passed one of these, a control slides the sheet back down
 * and only then hands off — so a pick or a tap-away leaves the way it came in.
 */
export type SheetClose = (after: () => void) => void;

export const SheetModal: React.FC<{
  title: string;
  subtitle: string;
  icon: IconName;
  onClose: () => void;
  /** Plain nodes, or a function given the animated close for its own controls. */
  children: React.ReactNode | ((closeWith: SheetClose) => React.ReactNode);
}> = ({ title, subtitle, icon, onClose, children }) => (
  <Modal
    visible
    transparent
    animationType="fade"
    onRequestClose={onClose}
    statusBarTranslucent
    navigationBarTranslucent
  >
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <SheetFrame title={title} subtitle={subtitle} icon={icon} onClose={onClose}>
        {children}
      </SheetFrame>
    </SafeAreaProvider>
  </Modal>
);

const SheetFrame: React.FC<{
  title: string;
  subtitle: string;
  icon: IconName;
  onClose: () => void;
  children: React.ReactNode | ((closeWith: SheetClose) => React.ReactNode);
}> = ({ title, subtitle, icon, onClose, children }) => {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const rise = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);

  useEffect(() => {
    Animated.timing(rise, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [rise]);

  /*
   * Slide the sheet back down, then hand off — so dismissing it, or picking a
   * lorry from it, leaves with the same motion it arrived on instead of the
   * window blinking out over the map. Guarded so a second tap mid-slide (two
   * quick picks, a pick and a tap-away) does not start the exit twice or fire
   * the handoff twice.
   */
  const closeWith = useCallback<SheetClose>(
    after => {
      if (closing.current) {
        return;
      }
      closing.current = true;
      Animated.timing(rise, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => after());
    },
    [rise],
  );

  const bottom = Math.max(insets.bottom, initialWindowMetrics?.insets.bottom ?? 0);
  const top = Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0);

  /*
   * The lorry sheet types into a search at its top. A Modal is a window of its
   * own: iOS never resizes it for the keyboard, and Android's edge-to-edge
   * modal (translucent bars) does not either — so a search that narrowed the
   * list to a few rows shrank the sheet down behind the keyboard, field and
   * all. Padded clear of the keyboard here (the upload sheet's way), with the
   * sheet allowed to shrink, so its search stays on screen and the list
   * scrolls in what is left.
   */
  return (
    <View style={styles.scrim}>
      <Pressable
        style={styles.backdrop}
        onPress={() => closeWith(onClose)}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
      />
      <KeyboardAvoidingView
        behavior="padding"
        style={[styles.avoid, { paddingTop: top + s(16) }]}
        pointerEvents="box-none"
      >
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: height - top - s(16),
              paddingBottom: bottom + s(12),
              opacity: rise,
              transform: [
                {
                  translateY: rise.interpolate({
                    inputRange: [0, 1],
                    outputRange: [s(60), 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.head}>
            <IconWell
              icon={icon}
              size={36}
              iconSize={17}
              backgroundColor={palette.goldTint}
              color={palette.gold}
              borderRadius={radius.lg}
            />
            <View style={styles.headBody}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.sub} numberOfLines={2}>
                {subtitle}
              </Text>
            </View>
            <Pressable
              onPress={() => closeWith(onClose)}
              hitSlop={s(8)}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.close, pressed ? styles.pressed : null]}
            >
              <Icon name="x" size={15} color={palette.slate500} />
            </Pressable>
          </View>
          {typeof children === 'function' ? children(closeWith) : children}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
};

/* ================================================================ range */

type Field = 'from' | 'to';
type Mode = 'date' | 'time';

/**
 * Pick a start and an end, each a day and a time (India time), checked as
 * they change against the server's own limits — after the start, not in the
 * future, seven days at most — so a range that cannot be replayed is said
 * beside the field, before any request.
 */
export const ReplayRangeSheet: React.FC<{
  /** When the sheet opened — "now" for the checks and the pickers' limits. */
  openedAt: number;
  initialFrom: number;
  initialTo: number;
  onClose: () => void;
  onApply: (from: number, to: number) => void;
}> = memo(({ openedAt, initialFrom, initialTo, onClose, onApply }) => {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  /** Moved on by "Now" and at Apply, so a sheet left open is judged fairly. */
  const [nowAt, setNowAt] = useState(openedAt);
  /** The picker on show: a dialog on Android, a wheel under the row on iOS. */
  const [picker, setPicker] = useState<{ field: Field; mode: Mode } | null>(null);

  const problem = checkRange(from, to, nowAt);
  const earliest = useMemo(() => new Date(openedAt - HISTORY_DAYS * DAY_MS), [openedAt]);
  const span = Math.min(to, nowAt) - from;

  /* Only the half picked changes: a new day keeps the time, a new time the day. */
  const onPicked = useCallback((field: Field, mode: Mode, picked: number) => {
    const set = field === 'from' ? setFrom : setTo;
    set(value => (mode === 'date' ? withIstDate(value, picked) : withIstTime(value, picked)));
  }, []);

  /*
   * Android's dialog is opened again whenever its `onChange` changes, so the
   * handler is kept stable and reads the open picker through a ref — a
   * re-render behind the dialog must not stack a second one on top.
   */
  const pickerRef = useRef(picker);
  pickerRef.current = picker;
  const onAndroidChange = useCallback(
    (event: DateTimePickerEvent, picked?: Date) => {
      const open = pickerRef.current;
      setPicker(null);
      if (open && event.type === 'set' && picked) {
        onPicked(open.field, open.mode, picked.getTime());
      }
    },
    [onPicked],
  );

  const apply = () => {
    // Checked again at the moment of asking — the sheet may have sat open.
    const moment = Date.now();
    if (checkRange(from, to, moment)) {
      setNowAt(moment);
      return;
    }
    onApply(from, to);
  };

  const row = (field: Field, label: string, value: number) => {
    const error = problem?.field === field ? problem.message : null;
    const open = picker?.field === field ? picker.mode : null;
    return (
      <View style={styles.field}>
        <View style={styles.fieldHead}>
          <Text style={styles.fieldLabel}>{label}</Text>
          {field === 'to' ? (
            <Pressable
              onPress={() => {
                const moment = Date.now();
                setNowAt(moment);
                setTo(moment);
                setPicker(null);
              }}
              hitSlop={s(8)}
              accessibilityRole="button"
              accessibilityLabel="Set the end to now"
            >
              <Text style={styles.nowLink}>Set to now</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.pickRow}>
          <PickChip
            icon="calendar-days"
            text={istDate(value, nowAt)}
            on={open === 'date'}
            invalid={Boolean(error)}
            accessibilityLabel={`${label} date, ${istDate(value, nowAt)}. Change`}
            onPress={() => setPicker(open === 'date' ? null : { field, mode: 'date' })}
            style={styles.pickDate}
          />
          <PickChip
            icon="clock"
            text={istTime(value)}
            on={open === 'time'}
            invalid={Boolean(error)}
            accessibilityLabel={`${label} time, ${istTime(value)}. Change`}
            onPress={() => setPicker(open === 'time' ? null : { field, mode: 'time' })}
            style={styles.pickTime}
          />
        </View>
        {error ? (
          <View style={styles.error} accessibilityLiveRegion="polite">
            <Icon name="alert-circle" size={11} color={palette.red} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {open && Platform.OS === 'ios' ? (
          <View style={styles.wheel}>
            <DateTimePicker
              value={toValidDate(value)}
              mode={open}
              display="spinner"
              timeZoneName={IST_ZONE}
              minimumDate={field === 'to' ? new Date(from) : earliest}
              maximumDate={new Date(nowAt)}
              onChange={(event, picked) => {
                if (event.type === 'set' && picked) {
                  onPicked(field, open, picked.getTime());
                }
              }}
            />
            <Pressable
              onPress={() => setPicker(null)}
              hitSlop={s(8)}
              accessibilityRole="button"
              style={styles.wheelDone}
            >
              <Text style={styles.nowLink}>Done</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SheetModal
      title="Custom range"
      subtitle={`India time · up to 7 days · readings are kept for ${HISTORY_DAYS} days`}
      icon="calendar-days"
      onClose={onClose}
    >
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {row('from', 'Start', from)}
        {row('to', 'End', to)}

        <View style={styles.summary}>
          <Icon name="clock" size={12} color={palette.slate500} />
          <Text style={styles.summaryText}>
            {problem
              ? 'Pick a start and an end up to 7 days apart.'
              : `Replays ${spanLabel(span)} — at ${defaultSpeed(span)}× that takes about ${playTime(
                  span,
                  defaultSpeed(span),
                )}.`}
          </Text>
        </View>

        <View style={styles.actions}>
          <Button
            label="Cancel"
            variant="outline"
            flex={1}
            padding={10}
            fontSize={12}
            borderColor={palette.border}
            onPress={onClose}
            style={styles.cancel}
          />
          <Button
            label="Show replay"
            variant="gold"
            icon="play"
            iconSize={14}
            flex={1.6}
            padding={10}
            fontSize={12}
            disabled={Boolean(problem)}
            onPress={apply}
          />
        </View>
      </ScrollView>

      {picker && Platform.OS === 'android' ? (
        <DateTimePicker
          value={toValidDate(picker.field === 'from' ? from : to)}
          mode={picker.mode}
          display="default"
          timeZoneName={IST_ZONE}
          minimumDate={picker.field === 'to' ? new Date(from) : earliest}
          maximumDate={new Date(nowAt)}
          onChange={onAndroidChange}
        />
      ) : null}
    </SheetModal>
  );
});

/** A tappable date or time, drawn like the app's other date fields. */
const PickChip: React.FC<{
  icon: IconName;
  text: string;
  on: boolean;
  invalid: boolean;
  accessibilityLabel: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}> = ({ icon, text, on, invalid, accessibilityLabel, onPress, style }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ expanded: on }}
    style={({ pressed }) => [
      styles.pick,
      on ? styles.pickOn : null,
      invalid ? styles.pickInvalid : null,
      pressed ? styles.pressed : null,
      style,
    ]}
  >
    <Icon name={icon} size={13} color={on ? palette.navy : palette.slate400} />
    <Text style={styles.pickText} numberOfLines={1}>
      {text}
    </Text>
  </Pressable>
);

/* ================================================================ lorry */

/**
 * Replay one lorry alone, or all of them — searched, not scrolled for. A
 * fleet of eighty-odd plates is a long scroll for the one lorry the office
 * has in mind; here they type any part of it (the last four digits are
 * usually enough — spaces, dashes and case ignored, plates that start with it
 * first) and tap. Each lorry says how far it went in the window, when known.
 * The web panel's `PlatePicker`.
 */
export const ReplayLorrySheet: React.FC<{
  /** Every unit to pick from — lorries' WheelsEye boxes and drivers' phones. */
  units: readonly UnitOption[];
  /** The unit replayed alone (its unit id); null for all of them. */
  selected: string | null;
  /** A word beside a unit — its distance in this window, when it has readings. */
  noteFor?: (unitId: string) => string | null;
  onClose: () => void;
  onPick: (unitId: string | null) => void;
}> = memo(({ units, selected, noteFor, onClose, onPick }) => {
  const [query, setQuery] = useState('');
  // "All lorries" leads while nothing is typed; a search lists only units.
  const typed = query.trim().length > 0;
  const shown = useMemo(() => (typed ? matchUnits(units, query) : units), [units, query, typed]);

  const option = (unit: UnitOption | null, closeWith: SheetClose) => {
    const id = unit?.id ?? null;
    const on = id === selected;
    const note = unit && noteFor ? noteFor(unit.id) : null;
    const phone = unit?.kind === 'phone';
    return (
      <Pressable
        key={id ?? '*'}
        // Slide the sheet down first, then load the lorry — the map it reveals
        // is already framed on that lorry's trail.
        onPress={() => closeWith(() => onPick(id))}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={
          unit
            ? `${unit.title}${phone ? ', driver mobile' : ''}${note ? `, ${note}` : ''}`
            : 'All lorries'
        }
        style={({ pressed }) => [
          styles.option,
          on ? styles.optionOn : null,
          pressed ? styles.pressed : null,
        ]}
      >
        <Icon
          name={unit ? (phone ? 'smartphone' : 'truck') : 'layers'}
          size={14}
          color={phone ? palette.goldText : on ? palette.navy : palette.slate500}
        />
        <View style={styles.optionBody}>
          {/* The digits typed, lit up in the plate. */}
          <SearchHighlight
            text={unit ? unit.title : 'All lorries'}
            query={unit ? query : ''}
            style={[styles.optionText, unit?.registration ? styles.optionPlate : null]}
            numberOfLines={1}
          />
          {unit?.subtitle ? (
            <SearchHighlight
              text={unit.subtitle}
              query={subtitleQuery(unit, query)}
              style={styles.optionSub}
              numberOfLines={1}
            />
          ) : null}
        </View>
        {note ? <Text style={styles.optionNote}>{note}</Text> : null}
        {on ? <Icon name="check" size={15} color={palette.gold} /> : null}
      </Pressable>
    );
  };

  return (
    <SheetModal
      title="Lorry"
      subtitle="Replay one lorry or driver’s phone alone, or the whole fleet"
      icon="truck"
      onClose={onClose}
    >
      {closeWith => (
        <>
          <View style={styles.search}>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Plate, driver or mobile — e.g. 6165"
              accessibilityLabel="Search lorries and drivers"
            />
          </View>
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {typed ? null : option(null, closeWith)}
            {shown.map(unit => option(unit, closeWith))}
            {shown.length === 0 ? (
              <Text style={styles.noMatch}>No lorry or driver matches “{query.trim()}”.</Text>
            ) : null}
          </ScrollView>
          <Text style={styles.listFoot}>
            {typed
              ? `${shown.length} of ${units.length} ${units.length === 1 ? 'unit' : 'units'}`
              : `${units.length} ${units.length === 1 ? 'unit' : 'units'}`}
          </Text>
        </>
      )}
    </SheetModal>
  );
});

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },

  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  avoid: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    // Shrinks into the room the keyboard leaves; its list scrolls inside.
    flexShrink: 1,
    backgroundColor: palette.white,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: s(10),
    paddingHorizontal: s(16),
  },
  handle: {
    width: s(36),
    height: s(4),
    backgroundColor: palette.gray200,
    borderRadius: s(2),
    alignSelf: 'center',
    marginBottom: s(12),
  },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(14) },
  headBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: { ...font(10, '600', { color: palette.slate500, lineHeight: 1.35 }), marginTop: s(2) },
  close: {
    width: s(30),
    height: s(30),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },

  field: { marginBottom: s(12) },
  fieldHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(5),
  },
  fieldLabel: {
    ...font(9, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    textTransform: 'uppercase',
  },
  nowLink: font(10, '800', { color: palette.goldText }),
  pickRow: { flexDirection: 'row' },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.gray200,
    borderRadius: radius.md,
  },
  pickOn: { borderColor: palette.navy },
  pickInvalid: { borderColor: palette.red },
  pickDate: { flex: 1.3, marginRight: s(8) },
  pickTime: { flex: 1 },
  pickText: { ...font(11, '700', { color: palette.navy }), marginLeft: s(7), flexShrink: 1 },
  error: { flexDirection: 'row', alignItems: 'center', marginTop: s(5) },
  errorText: { ...font(10, '700', { color: palette.red }), marginLeft: s(5), flexShrink: 1 },
  wheel: {
    marginTop: s(6),
    borderRadius: radius.md,
    backgroundColor: palette.screenBg,
    overflow: 'hidden',
  },
  wheelDone: { alignSelf: 'flex-end', paddingHorizontal: s(12), paddingBottom: s(8) },

  summary: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.screenBg,
  },
  summaryText: {
    ...font(10, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginLeft: s(6),
    flex: 1,
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  cancel: { marginRight: s(10) },

  search: { marginHorizontal: s(-12), marginBottom: s(10) },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(11),
    paddingHorizontal: s(12),
    marginBottom: s(6),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.border,
  },
  optionOn: { borderColor: palette.gold, backgroundColor: palette.goldTint },
  optionBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  optionText: font(12, '700', { color: palette.navy }),
  optionSub: { ...font(9.5, '600', { color: palette.slate500 }), marginTop: s(1) },
  optionPlate: { letterSpacing: 0.5 },
  optionNote: { ...font(9.5, '600', { color: palette.slate500 }), marginRight: s(8) },
  listFoot: {
    ...font(9, '600', { color: palette.slate400 }),
    textAlign: 'center',
    paddingTop: s(8),
  },
  noMatch: {
    ...font(10.5, '600', { color: palette.slate500 }),
    textAlign: 'center',
    paddingVertical: s(16),
  },
});
