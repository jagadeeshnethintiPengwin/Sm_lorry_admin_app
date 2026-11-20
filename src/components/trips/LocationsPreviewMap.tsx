import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE, type Region } from 'react-native-maps';

import { EndPin, PathLines } from '@components/map';
import { directionsService } from '@services/directions.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { PATH_BLUE } from '@utils/mapGraphics';
import type { LatLng } from '@utils/polyline';

/**
 * A look at the new pickup → drop before it is saved — the web panel's
 * preview map in Edit locations.
 *
 * The two ends as every SMT map pins them (green pin, red flag) and the road
 * between them, asked of `/directions` once per pair. Until that answers — or
 * when it cannot — the two are joined by a dotted straight line, which says
 * "as the crow flies" rather than passing itself off as the road.
 *
 * A picture, not a map to work in: it does not pan, zoom or take touches, so
 * the sheet scrolls straight over it, and it reframes itself whenever an end
 * moves. North-up, like every map in the app.
 */

type Props = {
  pickup: LatLng;
  drop: LatLng;
  height?: number;
};

/** A margin round the fit. */
const FIT_MARGIN = 28;
/** Fit padding is points on iOS but raw pixels on Android. */
const toNative = (points: number) =>
  Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(points) : points;

/*
 * The straight stand-in, dotted — a booking preview, not a GPS line, so it
 * keeps saying "as the crow flies". Google draws a round-capped dash as a dot
 * the line's width, so the gap is the visible gap; Apple caps a near-zero dash
 * round into a dot centred on it, so its gap must clear the dot too.
 */
const DOT_WIDTH = 4.5;
const DOT_GAP = 6;
const DOT_PATTERN =
  Platform.OS === 'android' ? [1, toNative(DOT_GAP)] : [0.01, DOT_GAP + DOT_WIDTH];

const LocationsPreviewMapComponent: React.FC<Props> = ({ pickup, drop, height = 170 }) => {
  const mapRef = useRef<MapView | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [road, setRoad] = useState<{ key: string; path: LatLng[] } | null>(null);

  const { latitude: aLat, longitude: aLng } = pickup;
  const { latitude: bLat, longitude: bLng } = drop;
  const key = `${aLat},${aLng}>${bLat},${bLng}`;

  // Framed on the two ends from the first frame, before any fit runs.
  const [initialRegion] = useState<Region>(() => ({
    latitude: (aLat + bLat) / 2,
    longitude: (aLng + bLng) / 2,
    latitudeDelta: Math.max(Math.abs(aLat - bLat) * 1.6, 0.2),
    longitudeDelta: Math.max(Math.abs(aLng - bLng) * 1.6, 0.2),
  }));

  // The road along the carriageway, once per pair — best-effort.
  useEffect(() => {
    let live = true;
    directionsService
      .road({ latitude: aLat, longitude: aLng }, { latitude: bLat, longitude: bLng })
      .then(route => {
        if (live && route && route.path.length > 1) {
          setRoad({ key: `${aLat},${aLng}>${bLat},${bLng}`, path: route.path });
        }
      });
    return () => {
      live = false;
    };
  }, [aLat, aLng, bLat, bLng]);

  const roadPath = road?.key === key ? road.path : null;
  const straight = useMemo<LatLng[]>(
    () => [
      { latitude: aLat, longitude: aLng },
      { latitude: bLat, longitude: bLng },
    ],
    [aLat, aLng, bLat, bLng],
  );

  // Reframe once the map is up, whenever an end moves, and when the road lands.
  useEffect(() => {
    if (!mapReady) {
      return;
    }
    const timer = setTimeout(() => {
      mapRef.current?.fitToCoordinates(roadPath ? [...straight, ...roadPath] : straight, {
        edgePadding: {
          top: toNative(FIT_MARGIN),
          right: toNative(FIT_MARGIN),
          bottom: toNative(FIT_MARGIN),
          left: toNative(FIT_MARGIN),
        },
        animated: true,
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [mapReady, straight, roadPath]);

  const onMapReady = useCallback(() => setMapReady(true), []);

  return (
    <View style={[styles.wrap, { height: s(height) }]} pointerEvents="none">
      <MapView
        ref={mapRef}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        style={styles.map}
        initialRegion={initialRegion}
        onMapReady={onMapReady}
        scrollEnabled={false}
        zoomEnabled={false}
        // North-up, like every map in the app.
        rotateEnabled={false}
        pitchEnabled={false}
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        moveOnMarkerPress={false}
        loadingEnabled
        loadingBackgroundColor={palette.screenBg}
        loadingIndicatorColor={palette.gold}
      >
        {roadPath ? (
          <PathLines points={roadPath} />
        ) : (
          <Polyline
            coordinates={straight}
            strokeColor={PATH_BLUE}
            strokeWidth={DOT_WIDTH}
            lineCap="round"
            lineJoin="round"
            lineDashPattern={DOT_PATTERN}
          />
        )}
        <EndPin coordinate={straight[0]} kind="pickup" mapReady={mapReady} />
        <EndPin coordinate={straight[1]} kind="drop" mapReady={mapReady} />
      </MapView>
      <View style={styles.tag}>
        <Text style={styles.tagText}>PREVIEW</Text>
      </View>
    </View>
  );
};

export const LocationsPreviewMap = memo(LocationsPreviewMapComponent);
LocationsPreviewMap.displayName = 'LocationsPreviewMap';

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    overflow: 'hidden',
    backgroundColor: palette.screenBg,
  },
  map: { width: '100%', height: '100%' },
  tag: {
    position: 'absolute',
    top: s(8),
    left: s(8),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.full,
    backgroundColor: palette.white,
  },
  tagText: font(8.5, '800', { color: palette.navy, letterSpacing: 0.5 }),
});
