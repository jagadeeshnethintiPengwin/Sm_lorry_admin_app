import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Callout } from '@components/common/Callout';
import { Icon } from '@components/common/Icon';
import { PlaceInput } from '@components/inputs/PlaceInput';
import { bookingEditsService } from '@services/bookingEdits.service';
import { placesService, type PlaceDetail } from '@services/places.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { BOOKING_TEXT_MAX } from '@utils/bookingEdit';
import {
  endOfRecent,
  locationsNoteOf,
  locationsSavedMessage,
  pickEnd,
  pinned,
  planTripLocations,
  recentChipsFor,
  retypeEnd,
  tripEndOf,
  usesLabel,
  type RecentPlace,
  type TripEnd,
  type TripEndKey,
} from '@utils/tripLocations';

import { LocationsPreviewMap } from './LocationsPreviewMap';

/**
 * "Edit locations" — the office moving a running trip's pickup or drop from
 * Trip Details, the web panel's `EditTripLocations`.
 *
 * Two cards, the pickup in green and the drop in red, each a place search:
 * picking a suggestion fills the address and the exact spot; typing over it
 * lets the spot go, and typing the old name back brings the old spot back.
 * Under each search, the customer's own recent places as chips — one tap
 * fills the place, its address and its exact spot, as good as a suggestion.
 * Once the load is aboard the pickup is shown locked and only the drop can
 * move. A small map shows the new pickup → drop before anything is sent.
 *
 * Save sends only the end that moved (`PATCH /bookings/:reference`) and stays
 * off until something has. A refusal stays on the sheet in the server's own
 * words; on success the screen closes the sheet, re-reads the trip and says
 * who was told.
 *
 * Open while mounted — the screen renders it only while editing, so every
 * opening starts from the trip as it stands then, and a re-read of the trip
 * landing mid-edit does not wipe what the office has picked.
 */
export type EditTripLocationsSheetProps = {
  /** The trip's booking — its places, addresses and pins. */
  booking: unknown;
  /** What `PATCH /bookings/:key` is sent to — the booking's reference. */
  bookingKey: string;
  /** The trip's own reference, for the title and the confirmation. */
  tripReference: string;
  /** The booking's customer — whose recent places are offered. */
  customerId: string | null;
  /** The load is aboard — the pickup can no longer move. */
  pickupLocked: boolean;
  driverName: string | null;
  onClose: () => void;
  /** The server took it; the screen closes the sheet, re-reads and says so. */
  onSaved: (message: string) => void;
};

const END_LOOK: Record<TripEndKey, { word: string; icon: 'map-pin' | 'flag'; color: string }> = {
  pickup: { word: 'PICKUP', icon: 'map-pin', color: palette.green },
  drop: { word: 'DROP', icon: 'flag', color: palette.red },
};

const EditTripLocationsSheetComponent: React.FC<EditTripLocationsSheetProps> = ({
  booking,
  bookingKey,
  tripReference,
  customerId,
  pickupLocked,
  driverName,
  onClose,
  onSaved,
}) => {
  const [initial] = useState(() => ({
    pickup: tripEndOf(booking, 'pickup'),
    drop: tripEndOf(booking, 'drop'),
  }));
  const [pickup, setPickup] = useState<TripEnd>(initial.pickup);
  const [drop, setDrop] = useState<TripEnd>(initial.drop);
  /** Problems stay quiet until Save is pressed once, then follow the typing. */
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  const [failure, setFailure] = useState('');

  const plan = useMemo(
    () => planTripLocations({ initial, pickup, drop, pickupLocked }),
    [initial, pickup, drop, pickupLocked],
  );
  const moved = plan.pickupMoved || plan.dropMoved;

  /*
   * The customer's recent places, read once per opening. Best-effort: a
   * failure or an empty answer shows no chips and never holds the form up.
   */
  const [recent, setRecent] = useState<RecentPlace[]>([]);
  useEffect(() => {
    if (!customerId) {
      return;
    }
    let live = true;
    placesService.recent(customerId).then(places => {
      if (live) {
        setRecent(places);
      }
    });
    return () => {
      live = false;
    };
  }, [customerId]);

  /*
   * A chip writes the field from outside — the place search searches only
   * what is typed, so its list stays shut. The end's own original spot
   * chosen again puts the original back rather than counting as a move.
   */
  const takeRecent = useCallback(
    (which: TripEndKey, place: RecentPlace) =>
      (which === 'pickup' ? setPickup : setDrop)(endOfRecent(place, initial[which])),
    [initial],
  );

  const retype = useCallback(
    (which: TripEndKey, value: string) =>
      (which === 'pickup' ? setPickup : setDrop)(retypeEnd(initial[which], value)),
    [initial],
  );
  const pick = useCallback(
    (which: TripEndKey, detail: PlaceDetail) =>
      (which === 'pickup' ? setPickup : setDrop)(current => pickEnd(current, detail)),
    [],
  );

  // The new road, for a look before saving: the locked pickup stays where it is.
  const from = pickupLocked ? initial.pickup : pickup;
  const preview =
    pinned(from) && pinned(drop)
      ? {
          pickup: { latitude: from.lat, longitude: from.lng },
          drop: { latitude: drop.lat, longitude: drop.lng },
        }
      : null;

  // Not while the request is out — its answer would land on a closed sheet.
  const close = useCallback(() => {
    if (!sending.current) {
      onClose();
    }
  }, [onClose]);

  const save = useCallback(async () => {
    setTried(true);
    if (!plan.ready || sending.current) {
      return;
    }
    sending.current = true;
    setSaving(true);
    setFailure('');
    try {
      await bookingEditsService.update(bookingKey, plan.body);
      sending.current = false;
      onSaved(
        locationsSavedMessage({
          tripReference,
          pickupMoved: plan.pickupMoved,
          dropMoved: plan.dropMoved,
          driverName,
        }),
      );
    } catch (error) {
      sending.current = false;
      // The server's own words — a refused change says why.
      setFailure(
        error instanceof Error && error.message
          ? error.message
          : 'Could not change the locations. Try again.',
      );
      setSaving(false);
    }
  }, [plan, bookingKey, tripReference, driverName, onSaved]);

  const endCard = (
    which: TripEndKey,
    value: TripEnd,
    locked: boolean,
    issue: string | null,
    /** Where the other end is — never offered as a chip here. */
    other: TripEnd,
  ) => {
    const look = END_LOOK[which];
    return (
      <View style={[styles.end, which === 'drop' ? styles.endGap : null]}>
        <View style={styles.endHead}>
          <Icon name={look.icon} size={13} color={look.color} strokeWidth={2.5} />
          <Text style={[styles.endWord, { color: look.color }]}>{look.word}</Text>
          {locked ? (
            <View style={styles.lockTag}>
              <Icon name="lock" size={10} color={palette.slate500} strokeWidth={2.5} />
              <Text style={styles.lockText}>{'Load aboard — locked'}</Text>
            </View>
          ) : null}
        </View>
        {locked ? (
          <>
            <Text style={styles.lockedPlace}>{value.place.trim() || '—'}</Text>
            {value.address.trim() && value.address.trim() !== value.place.trim() ? (
              <Text style={styles.address}>{value.address}</Text>
            ) : null}
          </>
        ) : (
          <>
            <PlaceInput
              value={value.place}
              onChangeText={text => retype(which, text)}
              onSelect={detail => pick(which, detail)}
              placeholder={which === 'pickup' ? 'Search the pickup place' : 'Search the drop place'}
              accessibilityLabel={which === 'pickup' ? 'Pickup place' : 'Drop place'}
              maxLength={BOOKING_TEXT_MAX}
              editable={!saving}
              error={tried && issue ? issue : undefined}
            />
            <Text style={styles.address}>
              {value.address || 'Pick a suggestion to fill the address.'}
            </Text>
            <RecentPlaces
              places={recentChipsFor(recent, which, value, other)}
              disabled={saving}
              onPick={place => takeRecent(which, place)}
            />
          </>
        )}
      </View>
    );
  };

  return (
    <BottomSheet
      visible
      onClose={close}
      dismissOnBackdropPress={!saving}
      scrollable
      maxHeightRatio={0.92}
    >
      <Text style={styles.title}>Edit locations</Text>
      <Text style={styles.sub}>
        {`Trip #${tripReference}`}
        {pickupLocked ? ' · the load is aboard, so only the drop can change' : ''}
      </Text>

      {endCard('pickup', from, pickupLocked, plan.pickupProblem, drop)}
      {endCard('drop', drop, false, plan.dropProblem, from)}

      {preview ? (
        <View style={styles.preview}>
          <LocationsPreviewMap pickup={preview.pickup} drop={preview.drop} />
        </View>
      ) : null}

      <Callout
        icon="route"
        iconSize={14}
        iconColor={palette.navy}
        backgroundColor={palette.navyTint}
        borderColor={palette.navyTint}
        textColor={palette.navy}
        text={locationsNoteOf(driverName)}
        style={styles.note}
      />

      {/* The server's refusal, word for word, beside the button. */}
      {failure ? (
        <Callout
          icon="alert-circle"
          iconColor={palette.red}
          backgroundColor={palette.redTint}
          borderColor={palette.redSoft}
          textColor={palette.redDark}
          title="Not saved"
          text={failure}
          style={styles.note}
        />
      ) : null}

      <View style={styles.actions}>
        <Button
          label="Cancel"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={saving}
          onPress={close}
          style={styles.btnGap}
        />
        <Button
          label={saving ? 'Saving…' : 'Save locations'}
          variant="gold"
          icon="check-circle-2"
          iconSize={14}
          flex={1.4}
          padding={10}
          fontSize={12}
          gap={6}
          loading={saving}
          // Nothing to send until an end has moved; nothing wrong left to send.
          disabled={saving || !moved || (tried && !plan.ready)}
          onPress={save}
        />
      </View>
    </BottomSheet>
  );
};

/** The customer's recent places under a field — nothing at all when there are none. */
const RecentPlaces: React.FC<{
  places: RecentPlace[];
  disabled: boolean;
  onPick: (place: RecentPlace) => void;
}> = ({ places, disabled, onPick }) =>
  places.length ? (
    <View style={styles.recent}>
      <Text style={styles.recentLabel}>RECENT PLACES</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.recentRow}
      >
        {places.map((place, index) => (
          <Pressable
            key={`${place.lat},${place.lng}:${place.place}`}
            onPress={() => onPick(place)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`Use ${place.place}, ${usesLabel(place.uses)}`}
            style={({ pressed }) => [
              styles.chip,
              index < places.length - 1 ? styles.chipGap : null,
              pressed ? styles.chipPressed : null,
            ]}
          >
            <Icon name="history" size={11} color={palette.goldDark} />
            <Text style={styles.chipPlace} numberOfLines={1}>
              {place.place}
            </Text>
            <Text style={styles.chipUses}>{usesLabel(place.uses)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  ) : null;

export const EditTripLocationsSheet = memo(EditTripLocationsSheetComponent);
EditTripLocationsSheet.displayName = 'EditTripLocationsSheet';

const styles = StyleSheet.create({
  title: font(15, '800', { color: palette.navy }),
  sub: {
    ...font(10, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
    marginBottom: s(12),
  },

  end: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.card,
    padding: s(11),
    backgroundColor: palette.white,
  },
  endGap: { marginTop: s(10) },
  endHead: { flexDirection: 'row', alignItems: 'center', marginBottom: s(8) },
  endWord: {
    ...font(9, '800', { letterSpacing: 1 }),
    marginLeft: s(5),
  },
  lockTag: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 'auto',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
  },
  lockText: {
    ...font(8.5, '800', { color: palette.slate700 }),
    marginLeft: s(4),
  },
  lockedPlace: font(11.5, '800', { color: palette.navy, lineHeight: 1.35 }),
  address: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },

  recent: { marginTop: s(9) },
  recentLabel: {
    ...font(8, '800', { color: palette.slate400, letterSpacing: 1 }),
    marginBottom: s(5),
  },
  recentRow: { flexDirection: 'row', alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(5),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.goldSoft,
    backgroundColor: palette.goldTint,
  },
  chipGap: { marginRight: s(6) },
  chipPressed: { opacity: 0.7 },
  chipPlace: {
    ...font(10, '800', { color: palette.navy }),
    marginLeft: s(5),
    maxWidth: s(150),
  },
  chipUses: {
    ...font(8.5, '600', { color: palette.goldText }),
    marginLeft: s(5),
  },

  preview: { marginTop: s(12) },
  note: { marginTop: s(12) },

  actions: { flexDirection: 'row', marginTop: s(14) },
  btnGap: { marginRight: s(8) },
});
