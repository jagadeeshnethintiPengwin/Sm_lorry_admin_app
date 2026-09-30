import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { PixelRatio, Platform, StyleSheet, Text, View } from 'react-native';
import MapView, {
  Marker,
  Polyline,
  PROVIDER_DEFAULT,
  PROVIDER_GOOGLE,
  type Region,
} from 'react-native-maps';

import { Icon } from '@components/common/Icon';
import { ReplayRoute } from '@components/common/TwoToneRoute';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import {
  formatMinutes,
  type LatLng,
  type ReplayHalt,
  type ReplayStop,
} from '@utils/replay';

/**
 * The replay's map: the planned road faint underneath, the driven line in the
 * app's two colours cut at the replay position, P / D pins, an amber pin at
 * every stop (with how long), an H at every halt, and the lorry — moving by
 * the clock, turned to the way it drives.
 *
 * Its own `MapView` rather than the fleet map, because the replay redraws a
 * dozen times a second: every static layer here is a memoised component that
 * the tick skips, so only the lorry and the short played head change.
 *
 * On this New Architecture build:
 *   - `mapPadding` is handed to the Google map only after `onMapReady`
 *     (before it, Android dereferences a null map);
 *   - custom markers take their bitmap with `tracksViewChanges` on for a
 *     moment after mount (once the map is up) or a change of look, then off —
 *     the `SplitDot` pattern in TwoToneRoute;
 *   - the lorry turns natively on Android (`rotation` + `flat`; the bitmap
 *     never changes) and by a view transform on iOS, whose Apple map ignores
 *     `rotation` — so the map itself is kept north-up.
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

type Props = {
  planned: LatLng[];
  path: LatLng[];
  played: LatLng[];
  head: LatLng[];
  remaining: LatLng[];
  lorry: { position: LatLng; heading: number; moving: boolean } | null;
  pickup: LatLng | null;
  drop: LatLng | null;
  stops: ReplayStop[];
  halts: ReplayHalt[];
  insets: ReplayMapInsets;
  mapType: 'standard' | 'hybrid';
  /** What "fit" frames — the corners of the trip. */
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

/** The planned road, faint: thin light grey under everything. */
const PLANNED_COLOR = 'rgba(100,116,139,0.45)';

/**
 * Whether a custom marker should be taking its picture: from mount until a
 * moment after the map is up, and again for a moment after its look changes.
 */
function useTracksViewChanges(mapReady: boolean, look: string): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!mapReady) {
      return;
    }
    const timer = setTimeout(() => setSettled(look), 900);
    return () => clearTimeout(timer);
  }, [mapReady, look]);
  return !mapReady || settled !== look;
}

/* ---------------------------------------------------------------- layers */

const PlannedLine: React.FC<{ coordinates: LatLng[] }> = memo(({ coordinates }) =>
  coordinates.length > 1 ? (
    <Polyline
      coordinates={coordinates}
      strokeColor={PLANNED_COLOR}
      strokeWidth={3}
      lineCap="round"
      lineJoin="round"
      zIndex={0}
    />
  ) : null,
);

/* A stop pin: the amber dot on its point, its "45 min" tag hanging below. */
const STOP_DOT = 20;
const STOP_TAG = 14;
const STOP_WIDTH = 72;
const STOP_HEIGHT_PT = s(STOP_DOT) + s(3) + s(STOP_TAG) + s(3);
/** The dot's centre, as a fraction of the marker — Google's `anchor`. */
const STOP_ANCHOR = { x: 0.5, y: s(STOP_DOT) / 2 / STOP_HEIGHT_PT };
/** The same for Apple Maps, which centres the view and reads only `centerOffset`. */
const STOP_OFFSET = { x: 0, y: STOP_HEIGHT_PT / 2 - s(STOP_DOT) / 2 };

const StopPin: React.FC<{
  stop: ReplayStop;
  mapReady: boolean;
  onPress?: (stop: ReplayStop) => void;
}> = memo(({ stop, mapReady, onPress }) => {
  const tracking = useTracksViewChanges(mapReady, 'stop');
  const label = formatMinutes(stop.minutes);
  return (
    <Marker
      coordinate={{ latitude: stop.lat, longitude: stop.lng }}
      anchor={STOP_ANCHOR}
      centerOffset={STOP_OFFSET}
      tracksViewChanges={tracking}
      zIndex={5}
      onPress={onPress ? () => onPress(stop) : undefined}
      accessibilityLabel={`Stopped ${label}${stop.place ? ` at ${stop.place}` : ''}`}
    >
      <View style={styles.stopBox}>
        <View style={styles.stopDot}>
          <Icon name="pause" size={10} color={palette.white} strokeWidth={3} />
        </View>
        <View style={styles.stopTag}>
          <Text style={styles.stopTagText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      </View>
    </Marker>
  );
});

const LetterPin: React.FC<{
  position: LatLng;
  letter: string;
  tone: 'pickup' | 'drop' | 'halt';
  mapReady: boolean;
  label: string;
  zIndex: number;
}> = memo(({ position, letter, tone, mapReady, label, zIndex }) => {
  const tracking = useTracksViewChanges(mapReady, `${tone}${letter}`);
  return (
    <Marker
      coordinate={position}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracking}
      tappable={false}
      zIndex={zIndex}
      accessibilityLabel={label}
    >
      <View style={styles.letterBox}>
        <View
          style={[
            styles.letterPin,
            tone === 'pickup'
              ? styles.pickupPin
              : tone === 'drop'
                ? styles.dropPin
                : styles.haltPin,
          ]}
        >
          <Text style={[styles.letter, tone === 'halt' ? styles.letterHalt : null]}>
            {letter}
          </Text>
        </View>
      </View>
    </Marker>
  );
});

/** Every pin that does not move — skipped by the tick while its inputs hold. */
const StaticPins: React.FC<{
  pickup: LatLng | null;
  drop: LatLng | null;
  stops: ReplayStop[];
  halts: ReplayHalt[];
  mapReady: boolean;
  onStopPress?: (stop: ReplayStop) => void;
}> = memo(({ pickup, drop, stops, halts, mapReady, onStopPress }) => (
  <>
    {stops.map(stop => (
      <StopPin
        key={`stop:${stop.from}`}
        stop={stop}
        mapReady={mapReady}
        onPress={onStopPress}
      />
    ))}
    {halts.map(halt => (
      <LetterPin
        key={`halt:${halt.startedAt}`}
        position={{ latitude: halt.lat, longitude: halt.lng }}
        letter="H"
        tone="halt"
        mapReady={mapReady}
        zIndex={6}
        label={`Halt, ${formatMinutes(halt.minutes)}${halt.place ? ` at ${halt.place}` : ''}`}
      />
    ))}
    {pickup ? (
      <LetterPin
        position={pickup}
        letter="P"
        tone="pickup"
        mapReady={mapReady}
        zIndex={7}
        label="Pickup"
      />
    ) : null}
    {drop ? (
      <LetterPin
        position={drop}
        letter="D"
        tone="drop"
        mapReady={mapReady}
        zIndex={7}
        label="Drop"
      />
    ) : null}
  </>
));

/**
 * The lorry: a navy puck while it drives, amber while it stands, with an
 * arrow pointing the way it goes.
 */
const LorryMarker: React.FC<{
  position: LatLng;
  heading: number;
  moving: boolean;
  mapReady: boolean;
}> = ({ position, heading, moving, mapReady }) => {
  const tracking = useTracksViewChanges(mapReady, moving ? 'moving' : 'still');
  const android = Platform.OS === 'android';
  // Whole degrees natively; 3° steps for the iOS view, which re-lays out on change.
  const bearing = android ? Math.round(heading) : Math.round(heading / 3) * 3;
  return (
    <Marker
      coordinate={position}
      anchor={{ x: 0.5, y: 0.5 }}
      flat={android}
      rotation={android ? bearing : undefined}
      tracksViewChanges={tracking}
      tappable={false}
      zIndex={30}
      accessibilityLabel={moving ? 'The lorry, driving' : 'The lorry, stopped'}
    >
      <View style={styles.lorryBox}>
        <View style={[styles.lorryPuck, moving ? null : styles.lorryPuckStill]}>
          <View style={android ? null : { transform: [{ rotate: `${bearing}deg` }] }}>
            <Icon name="navigation-2" size={13} color={palette.white} fill={palette.white} />
          </View>
        </View>
      </View>
    </Marker>
  );
};

/* ---------------------------------------------------------------- the map */

const ReplayMapComponent = forwardRef<ReplayMapHandle, Props>(
  (
    {
      planned,
      path,
      played,
      head,
      remaining,
      lorry,
      pickup,
      drop,
      stops,
      halts,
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
          // North-up: iOS turns the lorry by a view transform, which a
          // rotated map would leave pointing the wrong way.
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
          <PlannedLine coordinates={planned} />
          <ReplayRoute path={path} played={played} head={head} remaining={remaining} />
          <StaticPins
            pickup={pickup}
            drop={drop}
            stops={stops}
            halts={halts}
            mapReady={mapReady}
            onStopPress={onStopPress}
          />
          {lorry ? (
            <LorryMarker
              position={lorry.position}
              heading={lorry.heading}
              moving={lorry.moving}
              mapReady={mapReady}
            />
          ) : null}
        </MapView>
      </View>
    );
  },
);

export const ReplayMap = memo(ReplayMapComponent);
ReplayMap.displayName = 'ReplayMap';

const LORRY = 30;

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  map: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },

  /* The lorry — room round the puck for its shadow (Android clips to the view). */
  lorryBox: {
    width: s(LORRY + 12),
    height: s(LORRY + 12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  lorryPuck: {
    width: s(LORRY),
    height: s(LORRY),
    borderRadius: radius.full,
    borderWidth: s(2.5),
    borderColor: palette.white,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapPuck,
  },
  lorryPuckStill: { backgroundColor: '#f59e0b' },

  /* Stops — amber, the scrubber's colour for stopped time. */
  stopBox: { width: s(STOP_WIDTH), height: STOP_HEIGHT_PT, alignItems: 'center' },
  stopDot: {
    width: s(STOP_DOT),
    height: s(STOP_DOT),
    borderRadius: radius.full,
    borderWidth: s(2),
    borderColor: palette.white,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  stopTag: {
    marginTop: s(3),
    height: s(STOP_TAG),
    maxWidth: s(STOP_WIDTH),
    justifyContent: 'center',
    paddingHorizontal: s(5),
    borderRadius: radius.xs,
    backgroundColor: palette.goldDark,
  },
  stopTagText: font(7.5, '800', { color: palette.white }),

  /* P · D · H */
  letterBox: {
    width: s(32),
    height: s(32),
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterPin: {
    width: s(24),
    height: s(24),
    borderRadius: radius.full,
    borderWidth: s(2),
    borderColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapMarker,
  },
  // Green where the load goes on, red where it comes off — every SMT map.
  pickupPin: { backgroundColor: palette.green },
  dropPin: { backgroundColor: palette.red },
  haltPin: { backgroundColor: palette.navy, borderColor: palette.gold },
  letter: font(10, '800', { color: palette.white }),
  letterHalt: { color: palette.gold },
});
