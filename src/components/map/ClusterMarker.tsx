import React, { memo, useCallback } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Marker } from 'react-native-maps';

import { fontFamily } from '@theme/fonts';
import { clusterSize, type MarkerCluster } from '@utils/mapGraphics';

import { useMarkerSnapshot } from './useMarkerSnapshot';

/**
 * The bubble a group of lorries folds into when the map is zoomed out: a
 * white disc ringed in blue with the count in bold — the web panel's
 * MarkerClusterer look, quiet on the tiles so the coloured trucks around it
 * stay the loudest thing. Bigger for a busier spot. A tap zooms in on its
 * lorries (the map decides how far).
 *
 * Sizes are the shared spec's points, not run through `s()`, like the truck.
 */
export const ClusterMarker: React.FC<{
  cluster: MarkerCluster;
  mapReady: boolean;
  onPress: (cluster: MarkerCluster) => void;
}> = memo(({ cluster, mapReady, onPress }) => {
  const size = clusterSize(cluster.count);
  // Retaken when the count (and so the size) changes — never every frame.
  const tracks = useMarkerSnapshot(mapReady, String(cluster.count));
  const press = useCallback(() => onPress(cluster), [onPress, cluster]);
  return (
    <Marker
      coordinate={cluster.position}
      anchor={CENTRE}
      tracksViewChanges={tracks}
      // Above the trucks, so a bubble is never drawn under a lone lorry.
      zIndex={40 + Math.min(cluster.count, 50)}
      stopPropagation
      onPress={press}
      accessibilityLabel={`${cluster.count} vehicles in this area. Zoom in`}
    >
      <View style={[styles.box, { width: size + SHADOW_ROOM, height: size + SHADOW_ROOM }]}>
        <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={cluster.count >= 10 ? styles.countBig : styles.count}>
            {cluster.count}
          </Text>
        </View>
      </View>
    </Marker>
  );
});
ClusterMarker.displayName = 'ClusterMarker';

const CENTRE = { x: 0.5, y: 0.5 };
/** Room round the disc for its shadow — Android clips a marker to its view. */
const SHADOW_ROOM = 6;

const countText = {
  color: '#1e3a8a',
  fontFamily: fontFamily.extraBold,
  textAlign: 'center' as const,
  ...(Platform.OS === 'android' ? { includeFontPadding: false } : null),
};

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  disc: {
    backgroundColor: '#ffffff',
    borderWidth: 3,
    borderColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  count: { ...countText, fontSize: 12 },
  countBig: { ...countText, fontSize: 13 },
});
