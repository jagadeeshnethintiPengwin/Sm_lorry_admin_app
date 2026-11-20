import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  CommonActions,
  useNavigation,
  usePreventRemove,
  useRoute,
} from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  ConfirmDialog,
  Content,
  DateField,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  Icon,
  Input,
  ListState,
  PlaceInput,
  Screen,
  Select,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { TimeField } from '@components/inputs/TimeField';
import { useApi } from '@hooks/useApi';
import { bookingEditsService } from '@services/bookingEdits.service';
import { bookingService, vehicleService } from '@services/fleet.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import {
  BOOKING_TEXT_MAX,
  PACKAGE_TYPES,
  TIME_SLOTS,
  bookingEditFormOf,
  bookingSavedMessage,
  chooseVehicleType,
  clearExpected,
  editNoticeOf,
  pickPlace,
  planBookingEdit,
  routeNoteOf,
  slugChoices,
  typeAddress,
  typePlace,
  type BookingEditForm,
  type RouteEnd,
  type RouteNote,
} from '@utils/bookingEdit';

type Nav = NativeStackNavigationProp<RootStackParamList, 'EditBooking'>;

/** The form's plain text fields — what a typed value can be written into. */
type TextField = {
  [K in keyof BookingEditForm]: BookingEditForm[K] extends string ? K : never;
}[keyof BookingEditForm];

/** The vehicle-type option standing for a type that is not in the catalogue. */
const CURRENT_TYPE = '__current__';

/** `14 Feet Truck` and `14 ft truck` are one type. */
const sameName = (a: unknown, b: unknown): boolean =>
  String(a ?? '').trim().toLowerCase().replace(/\bfeet\b/g, 'ft') ===
  String(b ?? '').trim().toLowerCase().replace(/\bfeet\b/g, 'ft');

const NOTE_LOOK: Record<RouteNote['tone'], { icon: IconName; color: string }> = {
  warn: { icon: 'alert-triangle', color: palette.goldText },
  good: { icon: 'check-circle-2', color: palette.green },
  info: { icon: 'map-pin', color: palette.slate500 },
};

/** The line under an address — whether its map point stays, is new, or goes. */
const RouteNoteLine: React.FC<{ note: RouteNote }> = ({ note }) => (
  <View style={styles.note}>
    <Icon name={NOTE_LOOK[note.tone].icon} size={11} color={NOTE_LOOK[note.tone].color} />
    <Text style={[styles.noteText, { color: NOTE_LOOK[note.tone].color }]}>{note.text}</Text>
  </View>
);

/**
 * EDIT BOOKING — the office correcting anything on a booking, at any stage.
 *
 * Opened from Review Booking and from Trip Details. The form opens on the
 * booking as it stands — route, vehicle type, cargo, schedule, contacts and
 * instructions — and Save sends only what changed (`PATCH /bookings/:id`).
 * The server records each change with the office user's name, re-plans the
 * trip's road when the route moves, and tells the customer and, while the
 * trip is theirs, the driver; the note at the top says who will hear.
 *
 * Save stays off until something has changed. The checks are the server's
 * own, said on the field before anything is sent, and a refusal that still
 * comes back is shown as the server wrote it. On success the screen closes
 * and hands Review Booking or Trip Details the web panel's confirmation —
 * "Booking #SMB214 updated — Weight. The customer and driver have been
 * told." — for its toast; that screen re-reads the booking as it regains
 * focus, and its change history has this save at the top.
 */
export const EditBookingScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { bookingId } = useRoute<RouteProp<RootStackParamList, 'EditBooking'>>().params;

  const booking = useApi(() => bookingService.get(bookingId), [bookingId]);
  const types = useApi(() => vehicleService.types(), []);

  /*
   * Seeded once, from the first read. `useApi` reads again whenever the
   * screen regains focus; a re-read landing mid-edit must not wipe what the
   * office has typed, and the changes are worked out against the booking as
   * the form opened on it.
   */
  const [initial, setInitial] = useState<BookingEditForm | null>(null);
  const [form, setForm] = useState<BookingEditForm | null>(null);
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !booking.data) {
      return;
    }
    seeded.current = true;
    const opening = bookingEditFormOf(booking.data);
    setInitial(opening);
    setForm(opening);
  }, [booking.data]);

  /** Every edit goes through here — the form exists once it is drawn. */
  const update = useCallback(
    (change: (current: BookingEditForm) => BookingEditForm) =>
      setForm(current => (current ? change(current) : current)),
    [],
  );
  const set = useCallback(
    (field: TextField) => (value: string) =>
      update(current => ({ ...current, [field]: value })),
    [update],
  );

  const plan = useMemo(
    () => (initial && form ? planBookingEdit(initial, form) : null),
    [initial, form],
  );
  const notice = useMemo(() => editNoticeOf(booking.data), [booking.data]);

  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  /** Errors stay quiet until Save is pressed once, then follow the typing. */
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const errors = tried && plan ? plan.errors : {};
  const hasErrors = Boolean(plan && Object.keys(plan.errors).length);

  /* --------------------------------------------------------- vehicle type */

  /*
   * The catalogue the New Booking form picks from, as options keyed by id.
   * A booking whose type is not in the catalogue (an older one, or one the
   * catalogue has since dropped) keeps it as a choice of its own, so opening
   * the form never changes it by itself.
   */
  const catalogue = useMemo(
    () => (types.data ?? []).filter(row => row && row.name),
    [types.data],
  );
  const typeValue = useMemo(() => {
    if (!form) {
      return '';
    }
    const match =
      catalogue.find(row => form.vehicleTypeId && String(row.id) === form.vehicleTypeId) ??
      catalogue.find(row => sameName(row.name, form.vehicleType));
    return match ? String(match.id) : form.vehicleType.trim() ? CURRENT_TYPE : '';
  }, [catalogue, form]);
  const typeOptions = useMemo(() => {
    const options = catalogue.map(row => ({
      value: String(row.id),
      label: row.capacityLabel ? `${row.name} · ${row.capacityLabel}` : row.name,
    }));
    if (typeValue === CURRENT_TYPE && form) {
      options.unshift({ value: CURRENT_TYPE, label: `${form.vehicleType.trim()} (current)` });
    }
    return options;
  }, [catalogue, typeValue, form]);
  const pickType = useCallback(
    (value: string) => {
      const row = catalogue.find(option => String(option.id) === value);
      if (row) {
        update(current => chooseVehicleType(current, { id: String(row.id), name: row.name }));
      }
    },
    [catalogue, update],
  );

  /* ------------------------------------------- the slot and the package */

  // A value written some other way stays choosable, marked "(current)".
  const slotOptions = useMemo(
    () => slugChoices(TIME_SLOTS, form?.timeSlot ?? ''),
    [form?.timeSlot],
  );
  const packageOptions = useMemo(
    () => slugChoices(PACKAGE_TYPES, form?.packageType ?? ''),
    [form?.packageType],
  );

  /* ------------------------------------------------------- saving, leaving */

  /*
   * Set the moment leaving is meant — saved, or changes discarded — so the
   * guard below lets that one Back through.
   */
  const allowLeave = useRef(false);

  /*
   * Back to the screen that opened this one, with the confirmation for its
   * toast — set on that screen's own route, which it reads as it returns.
   */
  const handBack = useCallback(
    (message: string) => {
      const state = navigation.getState?.();
      const previous = state ? state.routes[state.index - 1] : undefined;
      if (previous && (previous.name === 'BookingReview' || previous.name === 'TripDetails')) {
        navigation.dispatch({ ...CommonActions.setParams({ saved: message }), source: previous.key });
      }
      allowLeave.current = true;
      navigation.goBack();
    },
    [navigation],
  );

  const save = useCallback(async () => {
    if (!plan || sending.current) {
      return;
    }
    if (Object.keys(plan.errors).length) {
      setTried(true);
      return;
    }
    if (!Object.keys(plan.body).length) {
      return;
    }
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await bookingEditsService.update(bookingId, plan.body);
      const opened = (booking.data ?? null) as { reference?: unknown; trip?: unknown } | null;
      handBack(
        bookingSavedMessage({
          reference: String(opened?.reference ?? '') || bookingId,
          body: plan.body,
          trip: opened?.trip ?? null,
        }),
      );
    } catch (error) {
      setFailure(
        error instanceof Error && error.message
          ? error.message
          : 'The changes could not be saved. Try again.',
      );
      setBusy(false);
    } finally {
      sending.current = false;
    }
  }, [plan, bookingId, booking.data, handBack]);

  // Unsaved edits are not dropped on a stray tap of the X.
  const leave = useCallback(() => {
    if (sending.current) {
      return;
    }
    if (plan?.dirty) {
      setLeaving(true);
      return;
    }
    navigation.goBack();
  }, [plan, navigation]);

  /*
   * Nor on the phone's own Back — Android's back button, the iOS swipe.
   * `leave` only guards the X and Cancel, so a stray back gesture threw every
   * edit away without a word. The same question is asked; a save or a
   * Discard already in hand goes straight through.
   */
  usePreventRemove(Boolean(plan?.dirty), ({ data }) => {
    if (allowLeave.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (sending.current) {
      return;
    }
    setLeaving(true);
  });

  const reference = (booking.data as { reference?: string } | null)?.reference;
  const hasTrip = Boolean((booking.data as { trip?: unknown } | null)?.trip);
  const typeChangedOnTrip =
    hasTrip && Boolean(initial && form && initial.vehicleType.trim() !== form.vehicleType.trim());

  /* -------------------------------------------------------------- drawing */

  const route = (end: RouteEnd) => {
    if (!form || !initial) {
      return null;
    }
    const pickup = end === 'pickup';
    return (
      <>
        <PlaceInput
          label={pickup ? 'Pickup point' : 'Drop point'}
          required
          value={pickup ? form.pickupPlace : form.dropPlace}
          onChangeText={value => update(current => typePlace(current, initial, end, value))}
          onSelect={detail => update(current => pickPlace(current, end, detail))}
          placeholder={pickup ? 'Start typing — e.g. Kondapur' : 'Start typing — e.g. Gachibowli'}
          maxLength={BOOKING_TEXT_MAX}
          error={pickup ? errors.pickupPlace : errors.dropPlace}
          marginBottom={s(8)}
        />
        <Input
          label={pickup ? 'Pickup address' : 'Drop address'}
          required
          value={pickup ? form.pickupAddress : form.dropAddress}
          onChangeText={value => update(current => typeAddress(current, initial, end, value))}
          placeholder="Full address"
          maxLength={BOOKING_TEXT_MAX}
          multiline
          error={pickup ? errors.pickupAddress : errors.dropAddress}
        />
        <RouteNoteLine note={routeNoteOf(form, initial, end)} />
      </>
    );
  };

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Edit Booking"
        subtitle={reference ? `#${reference}` : 'Any field, at any stage'}
        showBack
        backIcon="x"
        onBackPress={leave}
      />

      {/*
        * The keyboard pushes the form up rather than covering it — the
        * contacts and the driver's instructions sit at the foot of a long
        * form, under the keyboard otherwise. Both platforms, as on the other
        * forms (see `FORM_KEYBOARD_BEHAVIOR`).
        */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content>
          {!form || !initial ? (
            <ListState
              // Try again re-reads quietly; still "loading", not a blank card.
              loading={booking.loading || booking.refreshing}
              error={booking.error}
              what="the booking"
              onRetry={booking.refetch}
            />
          ) : (
            <>
              {/* Who will hear about it — said before anything is changed. */}
              {notice.tone === 'alert' ? (
                <Callout
                  icon="bell-ring"
                  iconSize={15}
                  title={notice.title ?? undefined}
                  text={notice.text}
                  marginBottom={12}
                />
              ) : (
                <View style={styles.info}>
                  <Icon name="bell" size={12} color={palette.slate500} />
                  <Text style={styles.infoText}>{notice.text}</Text>
                </View>
              )}

              {/* ROUTE */}
              <Text style={styles.section}>ROUTE</Text>
              <Card padding={12}>
                {route('pickup')}
                <View style={styles.divider} />
                {route('drop')}
              </Card>

              {/* VEHICLE TYPE */}
              <Text style={[styles.section, styles.sectionGap]}>VEHICLE TYPE</Text>
              <Card padding={12}>
                <Select
                  label="Vehicle type"
                  required
                  options={typeOptions}
                  value={typeValue}
                  onChange={pickType}
                  placeholder={types.loading ? 'Loading the catalogue…' : 'Select a vehicle type'}
                  error={errors.vehicleType}
                />
                {typeChangedOnTrip ? (
                  <Text style={styles.hint}>
                    The lorry already assigned stays on the trip — reassign it from the trip if it no
                    longer fits.
                  </Text>
                ) : null}
              </Card>

              {/* CARGO */}
              <Text style={[styles.section, styles.sectionGap]}>CARGO</Text>
              <Card padding={12}>
                <Input
                  label="Material"
                  required
                  value={form.material}
                  onChangeText={set('material')}
                  placeholder="e.g. Steel pipes"
                  maxLength={BOOKING_TEXT_MAX}
                  error={errors.material}
                  marginBottom={10}
                />
                <View style={styles.row}>
                  <View style={[styles.col, styles.colLeft]}>
                    <Input
                      label="Weight (tonnes)"
                      required
                      value={form.weightTons}
                      onChangeText={set('weightTons')}
                      placeholder="e.g. 12.5"
                      keyboardType="decimal-pad"
                      maxLength={10}
                      error={errors.weightTons}
                    />
                    {errors.weightTons ? null : (
                      <Text style={styles.hint}>0.1 to 1000 tonnes</Text>
                    )}
                  </View>
                  <View style={styles.col}>
                    <Input
                      label="Units"
                      value={form.units}
                      onChangeText={set('units')}
                      placeholder="e.g. 25 bundles"
                      maxLength={BOOKING_TEXT_MAX}
                      error={errors.units}
                    />
                  </View>
                </View>
                <Select
                  label="Package type"
                  options={packageOptions}
                  value={form.packageType.trim()}
                  onChange={set('packageType')}
                  placeholder="Not set"
                  error={errors.packageType}
                  containerStyle={styles.fieldGap}
                />
              </Card>

              {/* SCHEDULE */}
              <Text style={[styles.section, styles.sectionGap]}>SCHEDULE</Text>
              <Card padding={12}>
                <View style={styles.row}>
                  <View style={[styles.col, styles.colLeft]}>
                    <DateField
                      label="Pickup date"
                      required
                      value={form.pickupDay}
                      onChange={set('pickupDay')}
                      placeholder="Select a date"
                      error={errors.pickupDay}
                    />
                  </View>
                  <View style={styles.col}>
                    <TimeField
                      label="Pickup time"
                      value={form.pickupTime}
                      onChange={set('pickupTime')}
                      placeholder="Select a time"
                    />
                  </View>
                </View>
                <Select
                  label="Time slot"
                  options={slotOptions}
                  value={form.timeSlot.trim()}
                  onChange={set('timeSlot')}
                  placeholder="Not set"
                  error={errors.timeSlot}
                  containerStyle={styles.fieldGap}
                />
                <View style={[styles.row, styles.fieldGap]}>
                  <View style={[styles.col, styles.colLeft]}>
                    <DateField
                      label="Expected delivery"
                      value={form.expectedDay}
                      onChange={set('expectedDay')}
                      placeholder="Not set"
                      error={errors.expectedDay}
                    />
                  </View>
                  <View style={styles.col}>
                    <TimeField
                      label="Delivery time"
                      value={form.expectedTime}
                      onChange={set('expectedTime')}
                      placeholder="Not set"
                    />
                  </View>
                </View>
                {/* Cleared, it is sent as none — the booking then has no expected delivery. */}
                {form.expectedDay || form.expectedTime ? (
                  <Pressable
                    onPress={() => update(clearExpected)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Clear the expected delivery"
                    style={({ pressed }) => [styles.clear, pressed ? styles.pressed : null]}
                  >
                    <Icon name="x" size={11} color={palette.red} />
                    <Text style={styles.clearText}>Clear expected delivery</Text>
                  </Pressable>
                ) : null}
                <Text style={styles.hint}>Dates and times are India time (IST).</Text>
              </Card>

              {/* CONTACTS */}
              <Text style={[styles.section, styles.sectionGap]}>CONTACTS</Text>
              <Card padding={12}>
                <View style={styles.row}>
                  <View style={[styles.col, styles.colLeft]}>
                    <Input
                      label="Sender"
                      value={form.senderName}
                      onChangeText={set('senderName')}
                      placeholder="Who hands it over"
                      maxLength={BOOKING_TEXT_MAX}
                      error={errors.senderName}
                    />
                  </View>
                  <View style={styles.col}>
                    <Input
                      label="Sender phone"
                      value={form.senderPhone}
                      onChangeText={set('senderPhone')}
                      placeholder="Mobile"
                      keyboardType="phone-pad"
                      maxLength={BOOKING_TEXT_MAX}
                      error={errors.senderPhone}
                    />
                  </View>
                </View>
                <View style={[styles.row, styles.fieldGap]}>
                  <View style={[styles.col, styles.colLeft]}>
                    <Input
                      label="Receiver"
                      value={form.receiverName}
                      onChangeText={set('receiverName')}
                      placeholder="Who takes delivery"
                      maxLength={BOOKING_TEXT_MAX}
                      error={errors.receiverName}
                    />
                  </View>
                  <View style={styles.col}>
                    <Input
                      label="Receiver phone"
                      value={form.receiverPhone}
                      onChangeText={set('receiverPhone')}
                      placeholder="Mobile"
                      keyboardType="phone-pad"
                      maxLength={BOOKING_TEXT_MAX}
                      error={errors.receiverPhone}
                    />
                  </View>
                </View>
                <Text style={styles.hint}>
                  Clear the sender to remove it. The receiver is required — the driver calls them at the drop.
                </Text>
              </Card>

              {/* INSTRUCTIONS */}
              <Text style={[styles.section, styles.sectionGap]}>INSTRUCTIONS</Text>
              <Card padding={12}>
                <Input
                  label="For the driver"
                  labelNote={`${form.notes.length}/${BOOKING_TEXT_MAX}`}
                  labelNoteColor={palette.slate400}
                  value={form.notes}
                  onChangeText={set('notes')}
                  placeholder="Gate timings, unloading help, who to ask for…"
                  maxLength={BOOKING_TEXT_MAX}
                  multiline
                  minHeight={64}
                  error={errors.notes}
                />
              </Card>

              {/* What Save will send, in the history's own words. */}
              {plan && plan.changed.length ? (
                <View style={styles.summary}>
                  <Icon name="file-pen" size={12} color={palette.navy} />
                  <Text style={styles.summaryText}>
                    {`${plan.changed.length} ${plan.changed.length === 1 ? 'change' : 'changes'}: ${plan.changed.join(' · ')}`}
                  </Text>
                </View>
              ) : null}

              {tried && hasErrors ? (
                <Callout
                  icon="alert-circle"
                  iconColor={palette.red}
                  backgroundColor={palette.redTint}
                  borderColor={palette.redSoft}
                  textColor={palette.redDark}
                  text="Fix the fields marked in red, then save."
                  style={styles.alert}
                />
              ) : null}

              {/* The server's own refusal, word for word. */}
              {failure ? (
                <Callout
                  icon="alert-circle"
                  iconColor={palette.red}
                  backgroundColor={palette.redTint}
                  borderColor={palette.redSoft}
                  textColor={palette.redDark}
                  title="Not saved"
                  text={failure}
                  style={styles.alert}
                />
              ) : null}
            </>
          )}
        </Content>

        <Footer row>
          <Button
            label="Cancel"
            variant="outline"
            flex={1}
            padding={11}
            fontSize={12}
            borderColor={palette.border}
            disabled={busy}
            onPress={leave}
          />
          <Button
            label={busy ? 'Saving…' : 'Save changes'}
            variant="gold"
            icon="check-circle-2"
            iconSize={14}
            flex={1.7}
            padding={11}
            fontSize={12}
            gap={6}
            loading={busy}
            // Nothing to send until something has changed.
            disabled={busy || !plan?.dirty}
            onPress={save}
          />
        </Footer>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={leaving}
        tone="danger"
        icon="alert-triangle"
        title="Discard your changes?"
        message="Nothing has been saved — the booking stays as it was."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setLeaving(false);
          allowLeave.current = true;
          navigation.goBack();
        }}
        onCancel={() => setLeaving(false)}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },

  info: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(12),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  infoText: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(7),
  },

  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.border,
    marginVertical: s(12),
  },
  note: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(6) },
  noteText: {
    ...font(8.5, '600', { lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(5),
  },

  row: { flexDirection: 'row' },
  col: { flex: 1, minWidth: 0 },
  colLeft: { marginRight: s(8) },
  fieldGap: { marginTop: s(10) },

  hint: {
    ...font(8.5, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  clear: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(8),
    paddingVertical: s(3),
  },
  clearText: { ...font(9, '800', { color: palette.red }), marginLeft: s(4) },
  pressed: { opacity: 0.7 },

  summary: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(2),
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.navyTint,
    borderRadius: radius.lg,
  },
  summaryText: {
    ...font(9.5, '700', { color: palette.navy, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(7),
  },
  alert: { marginTop: s(10) },
});
