import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Marker } from 'react-native-maps';

import type { LatLng } from '@utils/polyline';

import { useMarkerSnapshot } from './useMarkerSnapshot';

/**
 * A small white open arrow on a driven line, pointing the way the lorry went
 * — the web panel's `FORWARD_OPEN_ARROW` symbols, every ~110 px along the
 * route. `PathLines` places them (`arrowMarks`).
 *
 * The maps are locked north-up and `flat` never reaches this build's Fabric
 * marker on Google's map, so the arrow is turned inside its own view. Its
 * picture is retaken only when it turns (`useMarkerSnapshot`); a few dozen at
 * most are ever on a map.
 */

/** The arrow's box, in points — room for the chevron turned any way. */
const BOX = 14;
/** The chevron's arms: a square's two edges, turned 45° into a `^`. */
const ARM = 6;
const STROKE = 2;

export const DirectionArrow: React.FC<{
  coordinate: LatLng;
  /** Degrees clockwise from north. */
  bearing: number;
  mapReady: boolean;
  zIndex?: number;
}> = memo(({ coordinate, bearing, mapReady, zIndex = 7 }) => {
  const turn = Math.round(bearing);
  const tracks = useMarkerSnapshot(mapReady, String(turn));
  return (
    <Marker
      coordinate={coordinate}
      anchor={CENTRE}
      tracksViewChanges={tracks}
      tappable={false}
      zIndex={zIndex}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.box}>
        <View style={[styles.turn, { transform: [{ rotate: `${turn}deg` }] }]}>
          <View style={styles.chevron} />
        </View>
      </View>
    </Marker>
  );
});
DirectionArrow.displayName = 'DirectionArrow';

const CENTRE = { x: 0.5, y: 0.5 };

const styles = StyleSheet.create({
  box: { width: BOX, height: BOX, alignItems: 'center', justifyContent: 'center' },
  turn: { width: BOX, height: BOX, alignItems: 'center', justifyContent: 'center' },
  /* A `^`: the top and left edges of a square, turned 45°, nudged down to centre. */
  chevron: {
    width: ARM,
    height: ARM,
    marginTop: STROKE + 1,
    borderTopWidth: STROKE,
    borderLeftWidth: STROKE,
    borderColor: 'rgba(255,255,255,0.95)',
    transform: [{ rotate: '45deg' }],
  },
});
