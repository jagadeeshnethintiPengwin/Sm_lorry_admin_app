import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import MapView, {
  type MapType,
  Marker,
  Polyline,
  PROVIDER_GOOGLE,
  PROVIDER_DEFAULT,
  Region,
} from 'react-native-maps';

import { Icon } from './Icon';
import { PulseGlow } from './Animations';
import { palette } from '@theme/colors';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { font } from '@theme/fonts';
import type { Halt } from '@services/fleet.service';
import type { TripDistance } from '@utils/distance';
import type { RouteSplit } from '@utils/routeSplit';

import { RouteLegend, TwoToneRoute } from './TwoToneRoute';

/**
 * Real Google map for the Route Overview screen.
 *
 * The mock draws a fake grid with an SVG bezier; this renders the actual route
 * while keeping the design's map furniture — the green pickup pin, red drop
 * flag and the white truck puck with its pulsing halo. With `route` the
 * planned road is drawn in two colours (dark blue driven, yellow still to go) under a
 * covered / remaining / total legend.
 *
 * Android uses PROVIDER_GOOGLE (key injected via AndroidManifest). iOS falls
 * back to the default provider (Apple Maps) so no extra SDK/pod is required.
 */
export type LatLng = { latitude: number; longitude: number };

export type TripMapProps = {
  pickup: LatLng;
  drop: LatLng;
  /** Vehicle's live position — draws the truck puck. */
  current?: LatLng;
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
   * Places the lorry sat still too long — drawn as amber pause pins (red while
   * it is still stopped), each tagged with the place (its reason leading it
   * when logged), or the minutes stopped when there is no place. Absent or
   * empty draws nothing.
   */
  halts?: Halt[];
  height: number;
  /**
   * The driver behind the wheel — drawn as their own avatar beside the lorry's
   * live puck (they share the fix, so it is nudged clear rather than stacked),
   * so a live-track map shows both the vehicle and the driver location.
   */
  driver?: { name: string; onTrip?: boolean } | null;
  /** Full-screen: adds a satellite/road toggle and a recentre button on top of
   *  the always-on gestures. */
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

  const path = useMemo(
    () => routeCoordinates ?? [pickup, drop],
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
        toolbarEnabled={false}
        loadingEnabled
        loadingBackgroundColor={palette.screenBg}
        loadingIndicatorColor={palette.gold}
        showsCompass={interactive}
      >
        {/* Route — the planned road in two colours when it is known; else
            navy casing under a gold line, as in the mock's two paths. */}
        {twoTone ? (
          <TwoToneRoute route={twoTone} mapReady={mapReady} />
        ) : (
          <>
            <Polyline
              coordinates={path}
              strokeColor="rgba(13,38,71,0.35)"
              strokeWidth={s(6)}
              lineCap="round"
            />
            <Polyline
              coordinates={path}
              strokeColor={palette.gold}
              strokeWidth={s(3)}
              lineCap="round"
            />
          </>
        )}

        {/* Pickup */}
        <Marker coordinate={pickup} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <View style={[styles.marker, styles.markerPickup]}>
            <Icon name="map-pin" size={16} color={palette.white} />
          </View>
        </Marker>

        {/* Drop */}
        <Marker coordinate={drop} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <View style={[styles.marker, styles.markerDrop]}>
            <Icon name="flag" size={16} color={palette.white} />
          </View>
        </Marker>

        {/* Halts — where the lorry sat still too long. An amber pause pin for a
            stop it has since left, red with a ticking clock while it is still
            parked there; each hangs a tag with the place (reason leading it when
            logged), or the minutes when there is no place. Drawn under the
            moving puck and driver so those stay on top. Absent or empty draws
            nothing. */}
        {halts?.map(halt => {
          // The stop's place (with its reason leading it when the driver logged
          // one), falling back to the minutes stopped for an auto-detected halt
          // that carries no place — matching the web admin's halt pins.
          const label = halt.place
            ? halt.reason
              ? `${halt.reason} · ${halt.place}`
              : halt.place
            : `${halt.minutes} min${halt.ongoing ? ' · now' : ''}`;
          return (
            <Marker
              key={`${halt.lat},${halt.lng},${halt.startedAt}`}
              coordinate={{ latitude: halt.lat, longitude: halt.lng }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
            >
              <View style={styles.haltWrap}>
                <View
                  style={[
                    styles.marker,
                    halt.ongoing ? styles.markerHaltLive : styles.markerHalt,
                  ]}
                >
                  <Icon
                    name={halt.ongoing ? 'clock' : 'pause'}
                    size={15}
                    color={palette.white}
                  />
                </View>
                <View
                  style={[
                    styles.haltTag,
                    {
                      backgroundColor: halt.ongoing ? palette.red : palette.gold,
                    },
                  ]}
                >
                  <Text style={styles.haltTagText} numberOfLines={1}>
                    {label}
                  </Text>
                </View>
              </View>
            </Marker>
          );
        })}

        {/* Live vehicle */}
        {current ? (
          <Marker coordinate={current} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.puckWrap}>
              <View style={styles.puckHalo}>
                <PulseGlow color={palette.gold} opacity={0.28} duration={2000} />
              </View>
              <View style={styles.puck}>
                <Icon name="truck" size={24} color={palette.navy} />
              </View>
            </View>
          </Marker>
        ) : null}

        {/* Driver — the person at the wheel, beside the lorry. They share the
            live fix, so the avatar is translated a fixed distance clear of the
            puck (zoom-independent) rather than stacked on top of it. */}
        {current && driver ? (
          <Marker coordinate={current} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={styles.driverShift}>
              <View
                style={[
                  styles.avatar,
                  { borderColor: driver.onTrip ? palette.navy : palette.gold },
                ]}
              >
                <Text style={styles.avatarText}>{initialsOf(driver.name)}</Text>
              </View>
            </View>
          </Marker>
        ) : null}
      </MapView>

      {/* Covered / remaining / total, over the two-colour road it keys. */}
      {twoTone && distance ? (
        <RouteLegend distance={distance} style={styles.routeLegend} />
      ) : null}

      {/* Full-screen controls: satellite/road toggle and recentre. */}
      {interactive ? (
        <View style={styles.controls}>
          <Pressable
            onPress={() =>
              setMapType(t => (t === 'standard' ? 'hybrid' : 'standard'))
            }
            accessibilityRole="button"
            accessibilityLabel={
              mapType === 'standard'
                ? 'Switch to satellite view'
                : 'Switch to map view'
            }
            style={({ pressed }) => [
              styles.ctrlBtn,
              styles.ctrlGap,
              mapType !== 'standard' && styles.ctrlBtnOn,
              pressed && styles.ctrlPressed,
            ]}
          >
            <Icon
              name="layers"
              size={18}
              color={mapType === 'standard' ? palette.navy : palette.gold}
            />
          </Pressable>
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

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden' },
  marker: {
    width: s(32),
    height: s(32),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s(2),
    borderColor: palette.white,
    ...shadows.mapMarker,
  },
  markerPickup: { backgroundColor: palette.green },
  markerDrop: { backgroundColor: palette.red },
  // Halt pins: amber for a stop already left, red while still parked. The
  // circle sits on the coordinate; the "N min" tag hangs below, out of flow,
  // so the label never shoves the pin off the point.
  markerHalt: { backgroundColor: palette.gold },
  markerHaltLive: { backgroundColor: palette.red },
  haltWrap: { alignItems: 'center', justifyContent: 'center' },
  haltTag: {
    position: 'absolute',
    top: '100%',
    marginTop: s(2),
    maxWidth: s(150),
    paddingVertical: s(1),
    paddingHorizontal: s(5),
    borderRadius: radius.sm,
    ...shadows.subtle,
  },
  haltTagText: font(8, '800', { color: palette.white }),

  puckWrap: {
    width: s(60),
    height: s(60),
    alignItems: 'center',
    justifyContent: 'center',
  },
  puckHalo: {
    position: 'absolute',
    top: s(8),
    left: s(8),
    right: s(8),
    bottom: s(8),
  },
  puck: {
    width: s(44),
    height: s(44),
    backgroundColor: palette.white,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s(2),
    borderColor: palette.navy,
    ...shadows.mapPuck,
  },

  // Shifts the driver avatar clear of the lorry puck — a fixed pixel offset, so
  // they stay side by side at any zoom.
  driverShift: { transform: [{ translateX: s(34) }] },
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
  ctrlGap: { marginBottom: s(8) },
  ctrlBtnOn: { backgroundColor: palette.navy },
  ctrlPressed: { opacity: 0.7 },
});

export const TripMap = memo(TripMapComponent);
TripMap.displayName = 'TripMap';
