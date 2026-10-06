import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Marker } from 'react-native-maps';

import { palette } from '@theme/colors';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { PATH_BLUE } from '@utils/mapGraphics';
import type { LatLng } from '@utils/polyline';

import { useMarkerSnapshot } from './useMarkerSnapshot';

/**
 * Where a recorded path starts — a white dot ringed in the path's colour, the
 * web panel's trail start — or, filled, where a past day's path ends.
 */
export const TrailDot: React.FC<{
  coordinate: LatLng;
  kind: 'start' | 'end';
  mapReady: boolean;
  color?: string;
  /** A callout title (the fix's time), where the map wants one. */
  title?: string;
}> = memo(({ coordinate, kind, mapReady, color = PATH_BLUE, title }) => {
  const tracks = useMarkerSnapshot(mapReady, `${kind}|${color}`);
  return (
    <Marker
      coordinate={coordinate}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
      tappable={Boolean(title)}
      zIndex={4}
      title={title}
      accessibilityLabel={kind === 'start' ? 'Start of the trail' : 'End of the trail'}
    >
      <View style={styles.box}>
        <View
          style={[
            styles.dot,
            kind === 'start'
              ? { borderColor: color, backgroundColor: palette.white }
              : { borderColor: palette.white, backgroundColor: color },
          ]}
        />
      </View>
    </Marker>
  );
});
TrailDot.displayName = 'TrailDot';

const styles = StyleSheet.create({
  // Room round the dot for its shadow — Android clips a marker to its view.
  box: {
    width: s(18),
    height: s(18),
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: s(12),
    height: s(12),
    borderRadius: radius.full,
    borderWidth: s(3),
    ...shadows.subtle,
  },
});
