import React, { memo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Marker } from 'react-native-maps';

import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { MOTION_COLOURS } from '@utils/liveFleet';
import type { TrackSource } from '@utils/mapGraphics';
import type { LatLng } from '@utils/polyline';

import { SourceBadge, TRUCK_BOX, TruckGlyph } from './TruckGlyph';
import { useMarkerSnapshot } from './useMarkerSnapshot';

/**
 * A lorry on the map: the top-down truck turned to its heading and coloured
 * by what it is doing, a badge on its corner for the feed that placed it, and
 * its plate beneath — the badge and plate always upright.
 *
 * The truck sits in a 44pt square centred on the fix, and turns about its
 * middle. How it turns depends on the map underneath:
 *
 *   - Android (Google): the marker turns natively (`rotation`). The bitmap is
 *     only the truck and is never re-taken for a new heading. Because the
 *     whole bitmap turns, the badge and plate ride a second, upright marker on
 *     the same fix.
 *   - iOS (Apple): `rotation` is a Google-only prop, so the truck view itself
 *     is turned inside one live marker that also carries the badge and plate.
 *
 * Either way the turn is against the screen: Apple's map turns views with the
 * screen, and this build's Fabric marker (react-native-maps 1.29) never
 * receives `flat` — it is not in the marker's native spec — so Google's is
 * screen-relative too. Maps that draw trucks therefore keep north up.
 */

const ANDROID = Platform.OS === 'android';

/*
 * The plate beneath. The marker is rasterised to the size of its view on
 * Android and anything outside is clipped, so the view contains everything it
 * draws and the anchor is moved instead — the fraction down the view where
 * the truck's centre sits, so the truck lands exactly on the coordinate.
 */
const PLATE_GAP = s(2);
const PLATE_HEIGHT = s(15);
/** Room under the plate for its own shadow, which the bitmap would clip. */
const PLATE_SHADOW = s(4);
/**
 * Wide enough for the longest plate in the fleet: a plate that needs more is
 * ellipsised, and half a registration on a fleet map is worse than none.
 */
const PLATE_WIDTH = s(118);
const WITH_PLATE_HEIGHT = TRUCK_BOX + PLATE_GAP + PLATE_HEIGHT + PLATE_SHADOW;

const CENTRE = { x: 0.5, y: 0.5 };
/** The truck's centre as a fraction of the plated marker — Google's `anchor`. */
const PLATE_ANCHOR = { x: 0.5, y: TRUCK_BOX / 2 / WITH_PLATE_HEIGHT };
/**
 * The same for Apple Maps, which centres a marker view on its coordinate and
 * reads only `centerOffset`: moved down by the gap between the view's centre
 * and the truck's.
 */
const PLATE_OFFSET = { x: 0, y: WITH_PLATE_HEIGHT / 2 - TRUCK_BOX / 2 };
const NO_OFFSET = { x: 0, y: 0 };

/*
 * A quiet lorry's note — "No signal · last seen yesterday 20:09" — always
 * shown, in a second slot of the plate's height. The marker keeps one size
 * whether the plate shows or not (the note moves up into the plate's slot
 * while the plate is hidden), so the anchor never changes under it.
 */
const NOTE_WIDTH = s(184);
const WITH_NOTE_HEIGHT = TRUCK_BOX + 2 * (PLATE_GAP + PLATE_HEIGHT) + PLATE_SHADOW;
const NOTE_ANCHOR = { x: 0.5, y: TRUCK_BOX / 2 / WITH_NOTE_HEIGHT };
const NOTE_OFFSET = { x: 0, y: WITH_NOTE_HEIGHT / 2 - TRUCK_BOX / 2 };

export type TruckMarkerProps = {
  coordinate: LatLng;
  /** The fill — `truckColour` / `truckColourOfTone`. */
  colour: string;
  /** Degrees clockwise from north — `resolveHeading`. */
  heading: number;
  /** Which feed placed it — the badge on the corner; none when absent. */
  source?: TrackSource | null;
  /** The registration, drawn upright beneath the truck. */
  plate?: string | null;
  /**
   * Whether the plate shows. Hidden, not removed, when false: the marker keeps
   * its size, so the anchor that sits the truck on its fix does not move.
   */
  showPlate?: boolean;
  /** A replay colours each lorry's plate to match its trail. */
  plateColor?: string | null;
  /** The lorry picked out: a gold halo round the truck and a gold plate. */
  selected?: boolean;
  /** Crossing a stretch with no GPS readings — drawn see-through. */
  faded?: boolean;
  /**
   * A line under the truck, always shown — a quiet lorry's
   * `No signal · last seen 20:09`. Beneath the plate when that shows.
   */
  note?: string | null;
  /** From the map's `onMapReady` — a picture taken before then is blank. */
  mapReady: boolean;
  zIndex?: number;
  onPress?: () => void;
  /** A callout title, for the maps that want one (a trail's last fix). */
  title?: string;
  accessibilityLabel?: string;
};

export const TruckMarker: React.FC<TruckMarkerProps> = memo(props =>
  ANDROID ? <AndroidTruck {...props} /> : <AppleTruck {...props} />,
);
TruckMarker.displayName = 'TruckMarker';

/** The upright part: the badge on the truck's square, and the plate below. */
const Upright: React.FC<
  TruckMarkerProps & {
    /** The truck too, turned inside the view — Apple's map only. */
    truck?: number | null;
  }
> = ({ colour, source, plate, showPlate = true, plateColor, selected, faded, note, truck }) => {
  const box = note ? styles.noted : plate ? styles.plated : styles.square;
  const plateView = plate ? (
    <View
      style={[
        styles.plate,
        plateColor ? { backgroundColor: plateColor } : null,
        selected ? styles.plateSelected : null,
        showPlate ? null : styles.hidden,
      ]}
    >
      <Text style={selected ? styles.plateTextSelected : styles.plateText} numberOfLines={1}>
        {plate}
      </Text>
    </View>
  ) : null;
  const noteView = note ? (
    <View style={styles.note}>
      <Text style={styles.noteText} numberOfLines={1}>
        {note}
      </Text>
    </View>
  ) : null;
  const plateShown = Boolean(plate) && showPlate;
  return (
  <View style={box}>
    <View style={[box, faded ? styles.faded : null]}>
      <View style={styles.square}>
        {truck !== undefined && truck !== null ? (
          <>
            {selected ? <View style={styles.halo} /> : null}
            <View style={[styles.turn, { transform: [{ rotate: `${truck}deg` }] }]}>
              <TruckGlyph colour={colour} />
            </View>
          </>
        ) : null}
        {source ? <SourceBadge source={source} style={styles.badgeAt} /> : null}
      </View>
      {note ? (
        // The note straight under the truck while the plate is hidden.
        plateShown ? (
          <>
            {plateView}
            {noteView}
          </>
        ) : (
          noteView
        )
      ) : (
        plateView
      )}
    </View>
  </View>
  );
};

/** Google: the truck turns natively; badge and plate ride an upright twin. */
const AndroidTruck: React.FC<TruckMarkerProps> = props => {
  const {
    coordinate,
    colour,
    heading,
    source,
    plate,
    showPlate = true,
    plateColor,
    selected = false,
    faded = false,
    note,
    mapReady,
    zIndex = 10,
    onPress,
    title,
    accessibilityLabel,
  } = props;
  const truckTracks = useMarkerSnapshot(
    mapReady,
    `${colour}|${selected ? 's' : ''}|${faded ? 'f' : ''}`,
  );
  const uprightTracks = useMarkerSnapshot(
    mapReady,
    [source ?? '', plate ?? '', showPlate ? 'p' : '', plateColor ?? '', selected ? 's' : '', faded ? 'f' : '', note ?? ''].join('|'),
  );
  return (
    <>
      <Marker
        coordinate={coordinate}
        anchor={CENTRE}
        // Dropped by this build (see above); lays the truck on the map once a
        // build passes it, which a north-up map draws the same.
        flat
        rotation={Math.round(heading)}
        tracksViewChanges={truckTracks}
        tappable={Boolean(onPress) || Boolean(title)}
        zIndex={zIndex}
        onPress={onPress}
        title={title}
        accessibilityLabel={accessibilityLabel}
      >
        <View style={styles.square}>
          <View style={[styles.square, faded ? styles.faded : null]}>
            {selected ? <View style={styles.halo} /> : null}
            <View style={styles.turn}>
              <TruckGlyph colour={colour} />
            </View>
          </View>
        </View>
      </Marker>
      {source || plate || note ? (
        <Marker
          coordinate={coordinate}
          anchor={note ? NOTE_ANCHOR : plate ? PLATE_ANCHOR : CENTRE}
          tracksViewChanges={uprightTracks}
          // Above the truck it labels, and passing a tap on to the same lorry.
          tappable={Boolean(onPress) || Boolean(title)}
          zIndex={zIndex + 1}
          onPress={onPress}
          title={title}
        >
          <View importantForAccessibility="no-hide-descendants">
            <Upright {...props} truck={null} />
          </View>
        </Marker>
      ) : null}
    </>
  );
};

/** Apple: one live view — the truck turned inside it, badge and plate upright. */
const AppleTruck: React.FC<TruckMarkerProps> = props => {
  const { coordinate, heading, plate, note, mapReady, zIndex = 10, onPress, title } = props;
  // 3° steps: the view re-lays out on every change, and nobody sees 1°.
  const turned = (Math.round(heading / 3) * 3) % 360;
  const tracks = useMarkerSnapshot(
    mapReady,
    [props.colour, props.source ?? '', plate ?? '', props.showPlate === false ? '' : 'p', props.selected ? 's' : '', props.faded ? 'f' : '', note ?? '', turned].join('|'),
  );
  return (
    <Marker
      coordinate={coordinate}
      anchor={note ? NOTE_ANCHOR : plate ? PLATE_ANCHOR : CENTRE}
      centerOffset={note ? NOTE_OFFSET : plate ? PLATE_OFFSET : NO_OFFSET}
      tracksViewChanges={tracks}
      tappable={Boolean(onPress) || Boolean(title)}
      zIndex={zIndex}
      onPress={onPress}
      title={title}
      accessibilityLabel={props.accessibilityLabel}
    >
      <Upright {...props} truck={turned} />
    </Marker>
  );
};

const styles = StyleSheet.create({
  square: {
    width: TRUCK_BOX,
    height: TRUCK_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plated: {
    width: PLATE_WIDTH,
    height: WITH_PLATE_HEIGHT,
    alignItems: 'center',
  },
  noted: {
    width: NOTE_WIDTH,
    height: WITH_NOTE_HEIGHT,
    alignItems: 'center',
  },
  faded: { opacity: 0.55 },
  hidden: { opacity: 0 },
  /* The truck turns in the whole square, about its centre. */
  turn: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: TRUCK_BOX,
    height: TRUCK_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* The picked lorry: a gold halo under the truck — round, so it turns unseen. */
  halo: {
    position: 'absolute',
    top: 1,
    left: 1,
    width: TRUCK_BOX - 2,
    height: TRUCK_BOX - 2,
    borderRadius: (TRUCK_BOX - 2) / 2,
    borderWidth: 2,
    borderColor: palette.gold,
    backgroundColor: 'rgba(245,166,35,0.22)',
  },
  badgeAt: { position: 'absolute', top: 2, right: 2 },
  /*
   * The registration, on a plate rather than bare text: on a near-white map,
   * unbordered dark text at 7px reads as a smudge, and the hairline of gold
   * is what gives it an edge to resolve against.
   */
  plate: {
    marginTop: PLATE_GAP,
    height: PLATE_HEIGHT,
    maxWidth: PLATE_WIDTH,
    justifyContent: 'center',
    paddingHorizontal: s(6),
    backgroundColor: palette.navy,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245,166,35,0.55)',
    ...shadows.subtle,
  },
  plateSelected: {
    backgroundColor: palette.gold,
    borderColor: palette.goldDark,
  },
  plateText: font(7.5, '800', { color: palette.white, letterSpacing: 0.3 }),
  /* A quiet lorry's note: the "No signal" grey, as the web panel draws it. */
  note: {
    marginTop: PLATE_GAP,
    height: PLATE_HEIGHT,
    maxWidth: NOTE_WIDTH,
    justifyContent: 'center',
    paddingHorizontal: s(6),
    backgroundColor: MOTION_COLOURS.not_reporting.tint,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: MOTION_COLOURS.not_reporting.colour,
    ...shadows.subtle,
  },
  noteText: font(7.5, '800', { color: '#374151', letterSpacing: 0.2 }),
  plateTextSelected: font(7.5, '800', { color: palette.navy, letterSpacing: 0.3 }),
});
