import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { PixelRatio, Platform, StyleSheet, View } from 'react-native';
import MapView, {
  PROVIDER_DEFAULT,
  PROVIDER_GOOGLE,
  type Region,
} from 'react-native-maps';

import { EndPin, PathLines, StopPin, TruckMarker } from '@components/map';
import { palette } from '@theme/colors';
import { stopLabel, truckColour, type PathPoint } from '@utils/mapGraphics';
import {
  formatMinutes,
  type LatLng,
  type ReplayHalt,
  type ReplayStop,
} from '@utils/replay';

/**
 * The replay's map: the road driven as one unbroken "Completed" blue line on
 * a white casing — the whole run replayed was driven, so it is all one
 * colour, guessed road and GPS silences included, nothing else on the line —
 * the pickup pin and drop flag, a
 * numbered pin at every stop (the stop list's numbers), an H at every halt,
 * and the lorry: the top-down truck moving by the clock, turned the way it
 * drives, faded and saying "no GPS" while it crosses a stretch with no
 * readings. The web replay's picture — which, like this, no longer draws the
 * planned road.
 *
 * Its own `MapView` rather than the fleet map, because the replay redraws a
 * dozen times a second: the line and the pins are memoised and drawn once per
 * track, so a tick moves only the lorry.
 *
 * On this New Architecture build:
 *   - `mapPadding` is handed to the Google map only after `onMapReady`
 *     (before it, Android dereferences a null map);
 *   - custom markers take their bitmap with `tracksViewChanges` on for a
 *     moment after mount (once the map is up) or a change of look, then off
 *     (`useMarkerSnapshot`);
 *   - the truck turns natively on Android (`rotation`; the bitmap never
 *     changes) and by a view transform on iOS, whose Apple map ignores
 *     `rotation` — both against the screen, so the map is kept north-up.
 */

export type ReplayMapHandle = {
  /** Frame the whole trip in the visible part of the map. */
  fit: () => void;
  /** Keep the lorry centred (at the current zoom). */
  follow: (position: LatLng) => void;
  /** Bring a point into view, zooming in when asked. */
  focus: (position: LatLng, zoom?: boolean) => void;
};

export type ReplayMapInsets = { top: number; right: number; bottom: number; left: number };

export type ReplayLorry = {
  position: LatLng;
  heading: number;
  moving: boolean;
  /** On a stretch with no GPS readings — guessed road or none. */
  quiet: boolean;
  /** The registration under the truck. */
  plate: string | null;
};

type Props = {
  /** The whole track, timed, its guessed stretches marked `est`. */
  path: PathPoint[];
  lorry: ReplayLorry | null;
  pickup: LatLng | null;
  drop: LatLng | null;
  stops: ReplayStop[];
  halts: ReplayHalt[];
  /** The stop the replay is sitting in — the one pin that spells out where. */
  activeStop?: ReplayStop | null;
  insets: ReplayMapInsets;
  mapType: 'standard' | 'hybrid';
  /** What "fit" frames — the corners of the road driven, pickup and drop. */
  fitCoordinates: LatLng[];
  onUserGesture?: () => void;
  onStopPress?: (stop: ReplayStop) => void;
};

/** A margin round a fit, inside the visible part of the map. */
const FIT_MARGIN = 40;
/** Fit padding is points on iOS but raw pixels on Android. */
const toNative = (points: number) =>
  Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(points) : points;

const DEFAULT_REGION: Region = {
  latitude: 17.385,
  longitude: 78.4867,
  latitudeDelta: 3,
  longitudeDelta: 3,
};

/* ---------------------------------------------------------------- layers */

/** Every pin that does not move — skipped by the tick while its inputs hold. */
const StaticPins: React.FC<{
  pickup: LatLng | null;
  drop: LatLng | null;
  stops: ReplayStop[];
  halts: ReplayHalt[];
  activeStop: ReplayStop | null;
  mapReady: boolean;
  onStopPress?: (stop: ReplayStop) => void;
}> = memo(({ pickup, drop, stops, halts, activeStop, mapReady, onStopPress }) => (
  <>
    {/* Numbered 1, 2, 3… in time order — the same numbers as the stops list. */}
    {stops.map((stop, index) => (
      <ReplayStopPin
        key={`stop:${stop.from}`}
        stop={stop}
        n={index + 1}
        active={stop === activeStop}
        mapReady={mapReady}
        onPress={onStopPress}
      />
    ))}
    {halts.map(halt => (
      <StopPin
        key={`halt:${halt.startedAt}`}
        coordinate={{ latitude: halt.lat, longitude: halt.lng }}
        // A letter, not a number: halts are not in the stops list.
        text="H"
        ongoing={halt.ongoing}
        mapReady={mapReady}
        zIndex={6}
        accessibilityLabel={`Halt, ${formatMinutes(halt.minutes)}${
          halt.place ? ` at ${halt.place}` : ''
        }`}
      />
    ))}
    {pickup ? <EndPin coordinate={pickup} kind="pickup" mapReady={mapReady} /> : null}
    {drop ? <EndPin coordinate={drop} kind="drop" mapReady={mapReady} /> : null}
  </>
));

/** One stop's pin; tapping it jumps the replay there. */
const ReplayStopPin: React.FC<{
  stop: ReplayStop;
  n: number;
  active: boolean;
  mapReady: boolean;
  onPress?: (stop: ReplayStop) => void;
}> = memo(({ stop, n, active, mapReady, onPress }) => {
  const press = useCallback(() => onPress?.(stop), [onPress, stop]);
  return (
    <StopPin
      coordinate={{ latitude: stop.lat, longitude: stop.lng }}
      text={String(n)}
      label={active ? stopLabel(stop) : null}
      mapReady={mapReady}
      zIndex={5}
      onPress={onPress ? press : undefined}
      accessibilityLabel={`Stop ${n}, ${formatMinutes(stop.minutes)}${
        stop.place ? ` at ${stop.place}` : ''
      }`}
    />
  );
});

/**
 * The lorry: the top-down truck, green while it drives and red while it
 * stands, turned the way it goes — faded, its plate saying "no GPS", while
 * the replay crosses a stretch with no readings.
 */
const LorryMarker: React.FC<{ lorry: ReplayLorry; mapReady: boolean }> = ({
  lorry,
  mapReady,
}) => {
  const plate = lorry.quiet ? `${lorry.plate ?? 'Lorry'} · no GPS` : lorry.plate;
  return (
    <TruckMarker
      coordinate={lorry.position}
      colour={truckColour({ stopped: !lorry.moving })}
      heading={lorry.heading}
      plate={plate}
      faded={lorry.quiet}
      mapReady={mapReady}
      zIndex={30}
      accessibilityLabel={`The lorry, ${lorry.moving ? 'driving' : 'stopped'}${
        lorry.quiet ? ', no GPS here' : ''
      }`}
    />
  );
};

/* ---------------------------------------------------------------- the map */

const ReplayMapComponent = forwardRef<ReplayMapHandle, Props>(
  (
    {
      path,
      lorry,
      pickup,
      drop,
      stops,
      halts,
      activeStop = null,
      insets,
      mapType,
      fitCoordinates,
      onUserGesture,
      onStopPress,
    },
    ref,
  ) => {
    const mapRef = useRef<MapView | null>(null);
    const [mapReady, setMapReady] = useState(false);
    const size = useRef({ width: 0, height: 0 });
    const region = useRef<Region | null>(null);
    // Read at call time, so a fit or a follow uses the chrome as it is now.
    const insetsRef = useRef(insets);
    insetsRef.current = insets;
    const fitRef = useRef(fitCoordinates);
    fitRef.current = fitCoordinates;

    const fit = useCallback(() => {
      const map = mapRef.current;
      const coordinates = fitRef.current;
      if (!map || !coordinates.length) {
        return;
      }
      if (coordinates.length === 1) {
        map.animateToRegion(
          { ...coordinates[0], latitudeDelta: 0.05, longitudeDelta: 0.05 },
          400,
        );
        return;
      }
      // Android already treats the chrome as the map's padding; iOS does not.
      const chrome =
        Platform.OS === 'android'
          ? { top: 0, right: 0, bottom: 0, left: 0 }
          : insetsRef.current;
      map.fitToCoordinates(coordinates, {
        edgePadding: {
          top: toNative(chrome.top + FIT_MARGIN),
          right: toNative(chrome.right + FIT_MARGIN),
          bottom: toNative(chrome.bottom + FIT_MARGIN),
          left: toNative(chrome.left + FIT_MARGIN),
        },
        animated: true,
      });
    }, []);

    /*
     * Where the camera must centre for `position` to sit in the middle of the
     * part of the map not under the chrome. Android's Google map does that
     * itself with `mapPadding`; Apple's centres on the whole view, so there
     * the point is shifted by the chrome's imbalance, read against the
     * current span (fine at street-to-district zoom).
     */
    const centreFor = useCallback((position: LatLng): LatLng => {
      if (Platform.OS === 'android') {
        return position;
      }
      const span = region.current;
      const { width, height } = size.current;
      if (!span || !width || !height) {
        return position;
      }
      const chrome = insetsRef.current;
      const dy = (chrome.bottom - chrome.top) / 2;
      const dx = (chrome.right - chrome.left) / 2;
      return {
        latitude: position.latitude - dy * (span.latitudeDelta / height),
        longitude: position.longitude + dx * (span.longitudeDelta / width),
      };
    }, []);

    const follow = useCallback(
      (position: LatLng) => {
        mapRef.current?.animateCamera({ center: centreFor(position) }, { duration: 500 });
      },
      [centreFor],
    );

    const focus = useCallback(
      (position: LatLng, zoom = false) => {
        const map = mapRef.current;
        if (!map) {
          return;
        }
        if (!zoom) {
          map.animateCamera({ center: centreFor(position) }, { duration: 450 });
          return;
        }
        const delta = 0.06;
        const { width, height } = size.current;
        const chrome = insetsRef.current;
        // The shift for the chrome, worked out at the span being zoomed to.
        const shifted =
          Platform.OS === 'android' || !width || !height
            ? position
            : {
                latitude:
                  position.latitude - ((chrome.bottom - chrome.top) / 2) * (delta / height),
                longitude:
                  position.longitude + ((chrome.right - chrome.left) / 2) * (delta / width),
              };
        map.animateToRegion({ ...shifted, latitudeDelta: delta, longitudeDelta: delta }, 450);
      },
      [centreFor],
    );

    useImperativeHandle(ref, () => ({ fit, follow, focus }), [fit, follow, focus]);

    const onMapReady = useCallback(() => setMapReady(true), []);
    const onRegionChangeComplete = useCallback((next: Region) => {
      region.current = next;
    }, []);
    const onLayout = useCallback(
      (event: { nativeEvent: { layout: { width: number; height: number } } }) => {
        size.current = {
          width: event.nativeEvent.layout.width,
          height: event.nativeEvent.layout.height,
        };
      },
      [],
    );

    // The whole trip, once the map exists — a fit asked of a loading map is dropped.
    const hasFit = fitCoordinates.length > 0;
    useEffect(() => {
      if (!mapReady || !hasFit) {
        return;
      }
      const timer = setTimeout(fit, 350);
      return () => clearTimeout(timer);
    }, [mapReady, hasFit, fit]);

    return (
      <View
        style={styles.wrap}
        onLayout={onLayout}
        // A drag or pinch: the office has taken the camera.
        onTouchMove={onUserGesture}
      >
        <MapView
          ref={mapRef}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
          style={styles.map}
          initialRegion={DEFAULT_REGION}
          mapType={mapType}
          mapPadding={mapReady ? insets : undefined}
          onMapReady={onMapReady}
          onRegionChangeComplete={onRegionChangeComplete}
          // North-up: the truck is turned against the screen (see
          // `TruckMarker`), which a rotated map would leave pointing wrong.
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
          <PathLines points={path} />
          <StaticPins
            pickup={pickup}
            drop={drop}
            stops={stops}
            halts={halts}
            activeStop={activeStop}
            mapReady={mapReady}
            onStopPress={onStopPress}
          />
          {lorry ? <LorryMarker lorry={lorry} mapReady={mapReady} /> : null}
        </MapView>
      </View>
    );
  },
);

export const ReplayMap = memo(ReplayMapComponent);
ReplayMap.displayName = 'ReplayMap';

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  map: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
});
