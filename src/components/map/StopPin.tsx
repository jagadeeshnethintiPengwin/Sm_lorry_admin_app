import React, { memo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Marker } from 'react-native-maps';

import { palette } from '@theme/colors';
import { font, fontFamily } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { STOP_COLOURS } from '@utils/mapGraphics';
import type { LatLng } from '@utils/polyline';

import { useMarkerSnapshot } from './useMarkerSnapshot';

/**
 * A stop or halt on the map: a round orange pin with its number in white —
 * red while the lorry is still standing there — the way the web panel's route
 * history and WheelsEye draw them. Numbered to match the stop list on the
 * same screen (`stopNumbers`), and compact: only the picked stop spells out
 * its place beneath, so a trip with a dozen stops does not bury the map.
 *
 * The pin is the shared spec's 26pt, not run through `s()`, like the truck.
 */

const PIN = 26;
/** Room round the pin for its shadow — Android clips a marker to its view. */
const PIN_BOX = 32;
const TAG_GAP = s(3);
const TAG_HEIGHT = s(16);
/** Room under the tag for its shadow. */
const TAG_SHADOW = s(3);
const TAG_WIDTH = s(160);
const LABELLED_HEIGHT = PIN_BOX + TAG_GAP + TAG_HEIGHT + TAG_SHADOW;

const CENTRE = { x: 0.5, y: 0.5 };
/** The pin's centre, as a fraction of the labelled marker — Google's `anchor`. */
const LABELLED_ANCHOR = { x: 0.5, y: PIN_BOX / 2 / LABELLED_HEIGHT };
/** The same for Apple Maps, which centres the view and reads only `centerOffset`. */
const LABELLED_OFFSET = { x: 0, y: LABELLED_HEIGHT / 2 - PIN_BOX / 2 };
const NO_OFFSET = { x: 0, y: 0 };

export type StopPinProps = {
  coordinate: LatLng;
  /** What the pin says — its number, or a letter (`H` for a halt). */
  text: string;
  /** Still standing there: red rather than orange. */
  ongoing?: boolean;
  /** Spelled out beneath — pass it only for the picked stop. */
  label?: string | null;
  /**
   * The stop whose card is open: a navy ring round the pin, so the one being
   * read about stands out from its neighbours.
   */
  highlighted?: boolean;
  mapReady: boolean;
  zIndex?: number;
  onPress?: () => void;
  accessibilityLabel: string;
};

export const StopPin: React.FC<StopPinProps> = memo(
  ({
    coordinate,
    text,
    ongoing = false,
    label,
    highlighted = false,
    mapReady,
    zIndex = 5,
    onPress,
    accessibilityLabel,
  }) => {
    const tracks = useMarkerSnapshot(
      mapReady,
      `${text}|${ongoing ? 'o' : ''}|${label ?? ''}|${highlighted ? 'h' : ''}`,
    );
    const fill = ongoing ? STOP_COLOURS.ongoing : STOP_COLOURS.done;
    return (
      <Marker
        coordinate={coordinate}
        anchor={label ? LABELLED_ANCHOR : CENTRE}
        centerOffset={label ? LABELLED_OFFSET : NO_OFFSET}
        tracksViewChanges={tracks}
        tappable={Boolean(onPress)}
        // Apple's map would also hear the tap and unpick what was just picked.
        stopPropagation={Boolean(onPress)}
        zIndex={label || highlighted ? zIndex + 1 : zIndex}
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
      >
        <View style={label ? styles.labelled : styles.box}>
          <View style={styles.box}>
            <View
              style={[styles.pin, { backgroundColor: fill }, highlighted ? styles.pinOn : null]}
            >
              <Text style={text.length > 2 ? styles.textSmall : styles.text} numberOfLines={1}>
                {text}
              </Text>
            </View>
          </View>
          {label ? (
            <View style={[styles.tag, { backgroundColor: fill }]}>
              <Text style={styles.tagText} numberOfLines={1}>
                {label}
              </Text>
            </View>
          ) : null}
        </View>
      </Marker>
    );
  },
);
StopPin.displayName = 'StopPin';

const numberText = {
  color: palette.white,
  fontFamily: fontFamily.extraBold,
  textAlign: 'center' as const,
  ...(Platform.OS === 'android' ? { includeFontPadding: false } : null),
};

const styles = StyleSheet.create({
  box: {
    width: PIN_BOX,
    height: PIN_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelled: {
    width: TAG_WIDTH,
    height: LABELLED_HEIGHT,
    alignItems: 'center',
  },
  pin: {
    width: PIN,
    height: PIN,
    borderRadius: PIN / 2,
    borderWidth: 2,
    borderColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapMarker,
  },
  /* The open card's stop: a navy ring outside the white one. */
  pinOn: {
    width: PIN + 4,
    height: PIN + 4,
    borderRadius: (PIN + 4) / 2,
    borderWidth: 3,
    borderColor: palette.navy,
  },
  text: { ...numberText, fontSize: 12 },
  textSmall: { ...numberText, fontSize: 9.5 },
  tag: {
    marginTop: TAG_GAP,
    height: TAG_HEIGHT,
    maxWidth: TAG_WIDTH,
    justifyContent: 'center',
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
    ...shadows.subtle,
  },
  tagText: font(8, '800', { color: palette.white }),
});
