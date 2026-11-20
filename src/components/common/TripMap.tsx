import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import MapView, {
  type MapType,
  Marker,
  PROVIDER_GOOGLE,
  PROVIDER_DEFAULT,
  Region,
} from 'react-native-maps';

import { Icon } from './Icon';
import {
  EndPin,
  LineSticker,
  MapTypeToggle,
  StopPin,
  TruckMarker,
  useMarkerSnapshot,
} from '@components/map';
import { palette } from '@theme/colors';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { font } from '@theme/fonts';
import type { Halt } from '@services/fleet.service';
import type { TripDistance } from '@utils/distance';
import type { FleetTone } from '@utils/liveFleet';
import {
  resolveHeading,
  stopLabel,
  stopNumbers,
  truckColourOfTone,
  type TrackSource,
} from '@utils/mapGraphics';
import type { RouteSplit } from '@utils/routeSplit';

import { RouteLegend, TwoToneRoute } from './TwoToneRoute';

/**
 * Real Google map for the Route Overview screen.
 *
 * The mock draws a fake grid with an SVG bezier; this renders the actual route
 * with the SMT map spec's furniture (`components/map`) — the green pickup pin,
 * red drop flag, numbered halt pins and the top-down truck, coloured by what
 * the lorry is doing and turned to its heading. With `route` the planned road
 * is drawn in two colours (blue completed, slate still to complete) under a
 * completed / to complete / total legend.
 *
 * Android uses PROVIDER_GOOGLE (key injected via AndroidManifest). iOS falls
 * back to the default provider (Apple Maps) so no extra SDK/pod is required.
 */
export type LatLng = { latitude: number; longitude: number };

export type TripMapProps = {
  pickup: LatLng;
  drop: LatLng;
  /** Vehicle's live position — draws the truck. */
  current?: LatLng;
  /**
   * What the lorry is doing (`toneOf`), which way it faces and which feed
   * placed it — the truck's colour, turn and badge. Grey without a tone.
   */
  tone?: FleetTone | null;
  heading?: number | null;
  source?: TrackSource | null;
  /** Travelled + remaining path. Falls back to a straight pickup→drop line. */
  routeCoordinates?: LatLng[];
  /**
   * The trip's planned road cut at its progress — two colours in place of
   * `routeCoordinates`. Null or absent keeps the single-colour line.
   */
  route?: RouteSplit | null;
  /** With `route`: the covered / remaining / total legend over the map. */
  distance?: TripDistance | null;
  /**
   * Places the lorry sat still too long — numbered orange pins (red while it
   * is still stopped), the halt list's numbers; tapping one names the place
   * (its reason leading it when logged), or the minutes stopped when there is
   * no place. Absent or empty draws nothing.
   */
  halts?: Halt[];
  height: number;
  /**
   * The driver behind the wheel — drawn as their own avatar beside the lorry's
   * truck (they share the fix, so it is nudged clear rather than stacked),
   * so a live-track map shows both the vehicle and the driver location.
   */
  driver?: { name: string; onTrip?: boolean } | null;
  /** Full-screen: adds the Map | Satellite switch and a recentre button on top
   *  of the always-on gestures. */
  interactive?: boolean;
  /** Chrome drawn over the map — plate tag, zoom, recentre, coords. */
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || '—'
  );
}

const TripMapComponent: React.FC<TripMapProps> = ({
  pickup,
  drop,
  current,
  tone,
  heading,
  source,
  routeCoordinates,
  route,
  distance,
  halts,
  height,
  driver,
  interactive = false,
  children,
  style,
}) => {
  const mapRef = useRef<MapView | null>(null);
  const [mapType, setMapType] = useState<MapType>('standard');
  // The split dot's bitmap is only worth taking once the map is up.
  const [mapReady, setMapReady] = useState(false);
  // The halt tapped — the one pin that names its place.
  const [pickedHalt, setPickedHalt] = useState<string | null>(null);
  const haltNumbers = useMemo(
    () => stopNumbers(halts ?? [], halt => halt.startedAt),
    [halts],
  );
  const twoTone = route && route.path.length > 1 ? route : null;
  // Frame both endpoints with padding so neither pin sits on the edge.
  const region = useMemo<Region>(() => {
    const midLat = (pickup.latitude + drop.latitude) / 2;
    const midLng = (pickup.longitude + drop.longitude) / 2;
    const latDelta = Math.abs(pickup.latitude - drop.latitude) * 1.6 || 0.5;
    const lngDelta = Math.abs(pickup.longitude - drop.longitude) * 1.6 || 0.5;
    return {
      latitude: midLat,
      longitude: midLng,
      latitudeDelta: Math.max(latDelta, 0.2),
      longitudeDelta: Math.max(lngDelta, 0.2),
    };
  }, [pickup, drop]);

  // An empty or one-point road is no line at all — fall back to the straight
  // pickup → drop, as DriverGeoMap does, rather than drawing nothing.
  const path = useMemo(
    () =>
      routeCoordinates && routeCoordinates.length > 1
        ? routeCoordinates
        : [pickup, drop],
    [routeCoordinates, pickup, drop],
  );

  // Recentre (the full-screen button): re-frame the journey — both ends and the
  // lorry — after the operator has panned away.
  const recenter = useCallback(() => {
    const pts = [pickup, drop, current].filter(
      (p): p is LatLng => Boolean(p),
    );
    if (pts.length === 0) {
      return;
    }
    mapRef.current?.fitToCoordinates(pts, {
      edgePadding: { top: s(80), right: s(60), bottom: s(80), left: s(60) },
      animated: true,
    });
  }, [pickup, drop, current]);

  return (
    <View style={[styles.wrap, { height }, style]}>
      <MapView
        ref={mapRef}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialRegion={region}
        mapType={mapType}
        onMapReady={() => setMapReady(true)}
        onPress={() => setPickedHalt(null)}
        toolbarEnabled={false}
        loadingEnabled
        loadingBackgroundColor={palette.screenBg}
        loadingIndicatorColor={palette.gold}
        showsCompass={interactive}
        // North-up: the truck is turned against the screen (see `TruckMarker`).
        rotateEnabled={false}
      >
        {/* Route — the planned road in two colours (completed / to complete)
            when it is known; else the pickup → drop road as still to complete. */}
        {twoTone ? (
          <TwoToneRoute route={twoTone} />
        ) : (
          <LineSticker coordinates={path} tone="toComplete" />
        )}

        {/* Pickup — green pin; drop — red flag. */}
        <EndPin coordinate={pickup} kind="pickup" mapReady={mapReady} />
        <EndPin coordinate={drop} kind="drop" mapReady={mapReady} />

        {/* Halts — where the lorry sat still too long: a numbered orange pin
            for a stop it has since left, red while it is still parked there.
            A tap names the place. Drawn under the truck and driver so those
            stay on top. */}
        {halts?.map((halt, index) => {
          // A halt with no usable fix is skipped (a marker without a
          // coordinate crashes the native map); the rest keep their numbers.
          if (!Number.isFinite(halt.lat) || !Number.isFinite(halt.lng)) {
            return null;
          }
          const key = `${halt.lat},${halt.lng},${halt.startedAt}`;
          return (
            <StopPin
              key={key}
              coordinate={{ latitude: halt.lat, longitude: halt.lng }}
              text={String(haltNumbers[index])}
              ongoing={halt.ongoing}
              label={pickedHalt === key ? stopLabel(halt) : null}
              mapReady={mapReady}
              zIndex={halt.ongoing ? 9 : 5}
              onPress={() => setPickedHalt(currentKey => (currentKey === key ? null : key))}
              accessibilityLabel={`Halt ${haltNumbers[index]}, ${stopLabel(halt)}`}
            />
          );
        })}

        {/* Live vehicle */}
        {current ? (
          <TruckMarker
            coordinate={current}
            colour={truckColourOfTone(tone ?? 'no_signal', source)}
            heading={resolveHeading(heading)}
            source={source}
            mapReady={mapReady}
            zIndex={20}
            accessibilityLabel="The lorry"
          />
        ) : null}

        {/* Driver — the person at the wheel, beside the lorry. They share the
            live fix, so the avatar sits a fixed distance clear of the truck
            (zoom-independent) rather than stacked on top of it. */}
        {current && driver ? (
          <DriverBeside
            coordinate={current}
            name={driver.name}
            onTrip={Boolean(driver.onTrip)}
            mapReady={mapReady}
          />
        ) : null}
      </MapView>

      {/* Covered / remaining / total, over the two-colour road it keys. */}
      {twoTone && distance ? (
        <RouteLegend
          distance={distance}
          style={[styles.routeLegend, interactive ? styles.routeLegendBesidePill : null]}
        />
      ) : null}

      {/* Full-screen controls: recentre top-right, Map | Satellite bottom-right. */}
      {interactive ? (
        <MapTypeToggle
          value={mapType === 'standard' ? 'standard' : 'hybrid'}
          onChange={setMapType}
          style={styles.mapType}
        />
      ) : null}
      {interactive ? (
        <View style={styles.controls}>
          <Pressable
            onPress={recenter}
            accessibilityRole="button"
            accessibilityLabel="Recentre the map"
            style={({ pressed }) => [
              styles.ctrlBtn,
              pressed && styles.ctrlPressed,
            ]}
          >
            <Icon name="locate-fixed" size={18} color={palette.navy} />
          </Pressable>
        </View>
      ) : null}

      {children}
    </View>
  );
};

/**
 * The driver at the wheel, beside the lorry. They share the live fix, so the
 * avatar sits at the right-hand end of a box centred on it — a fixed distance
 * clear of the truck at any zoom, inside the bitmap Android draws.
 */
const DriverBeside: React.FC<{
  coordinate: LatLng;
  name: string;
  onTrip: boolean;
  mapReady: boolean;
}> = ({ coordinate, name, onTrip, mapReady }) => {
  const tracks = useMarkerSnapshot(mapReady, `${name}|${onTrip ? 't' : ''}`);
  return (
    <Marker
      coordinate={coordinate}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
      zIndex={25}
      accessibilityLabel={`Driver ${name}`}
    >
      <View style={styles.driverBox}>
        <View style={[styles.avatar, { borderColor: onTrip ? palette.navy : palette.gold }]}>
          <Text style={styles.avatarText}>{initialsOf(name)}</Text>
        </View>
      </View>
    </Marker>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden' },
  // The avatar at the right-hand end, clear of the truck's 44pt square.
  driverBox: {
    width: s(34) * 2 + 44,
    height: s(38),
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  avatar: {
    width: s(34),
    height: s(34),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s(2.5),
    backgroundColor: palette.navy,
    ...shadows.mapMarker,
  },
  avatarText: font(11, '800', { color: palette.white }),

  controls: {
    position: 'absolute',
    top: s(12),
    right: s(12),
  },
  mapType: { position: 'absolute', right: s(10), bottom: s(8) },
  // Clear of the Map | Satellite switch in the bottom-right.
  routeLegendBesidePill: { maxWidth: '55%' },
  routeLegend: {
    position: 'absolute',
    left: s(8),
    bottom: s(8),
    maxWidth: '85%',
  },
  ctrlBtn: {
    width: s(38),
    height: s(38),
    borderRadius: radius.md,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapMarker,
  },
  ctrlPressed: { opacity: 0.7 },
});

export const TripMap = memo(TripMapComponent);
TripMap.displayName = 'TripMap';
