import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Marker } from 'react-native-maps';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { shadows } from '@theme/shadows';
import { END_COLOURS } from '@utils/mapGraphics';
import type { LatLng } from '@utils/polyline';

import { useMarkerSnapshot } from './useMarkerSnapshot';

/**
 * A trip's two ends: a green pin where the load goes on, a red flag where it
 * comes off — every SMT map, the web panel's `pinStyle` (28pt, white ring).
 */

const PIN = 28;
/** Room round the pin for its shadow — Android clips a marker to its view. */
const PIN_BOX = 36;

export const EndPin: React.FC<{
  coordinate: LatLng;
  kind: 'pickup' | 'drop';
  mapReady: boolean;
  zIndex?: number;
  /** A callout title (the place), where the map wants one. */
  title?: string;
}> = memo(({ coordinate, kind, mapReady, zIndex = 7, title }) => {
  const tracks = useMarkerSnapshot(mapReady, kind);
  return (
    <Marker
      coordinate={coordinate}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
      tappable={Boolean(title)}
      zIndex={zIndex}
      title={title}
      accessibilityLabel={kind === 'pickup' ? 'Pickup' : 'Drop'}
    >
      <View style={styles.box}>
        <View style={[styles.pin, { backgroundColor: END_COLOURS[kind] }]}>
          <Icon name={kind === 'pickup' ? 'map-pin' : 'flag'} size={12} color={palette.white} strokeWidth={2.5} />
        </View>
      </View>
    </Marker>
  );
});
EndPin.displayName = 'EndPin';

const styles = StyleSheet.create({
  box: {
    width: PIN_BOX,
    height: PIN_BOX,
    alignItems: 'center',
    justifyContent: 'center',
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
});
