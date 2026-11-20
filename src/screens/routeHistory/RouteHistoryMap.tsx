import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PixelRatio, Platform, StyleSheet, View } from 'react-native';
import MapView, {
  PROVIDER_DEFAULT,
  PROVIDER_GOOGLE,
  type MapPressEvent,
  type Region,
} from 'react-native-maps';

import { LineSticker, PathLines, StopPin, TruckMarker } from '@components/map';
import { SignalLayer, useSignalDots } from '@components/map/SignalLayer';
import { palette } from '@theme/colors';
import { stopLabel, type MapSize, type PathPoint } from '@utils/mapGraphics';
import type { MapSignalPoint, MapSignals } from '@utils/gpsSignals';
import type { LatLng } from '@utils/polyline';
import {
  STOP_ZOOM_DELTA,
  centreBelowCard,
  spanLabel,
  type RouteHistoryStop,
} from '@utils/routeHistory';

/**
 * The route history's map, in the two SMT line colours and nothing else on
 * the line: the road driven as one unbroken "Completed" blue line on a white
 * casing (`PathLines` — guessed road and GPS silences are simply part of it),
 * and, for a trip still running, its planned road from the lorry to the drop
 * in the "To complete" slate; a numbered pin at every stop (orange, red while
 * the lorry is still standing there — the list's numbers), and, while the
 * history is live, the truck at the latest point — where the colours meet.
 * Tapping a pin picks that stop. With the optional "Show GPS points"
 * diagnostic on (off by default), every fix behind the line is a small dot
 * (`SignalLayer`); tapping near a dot picks it.
 *
 * Its own `MapView`: the camera only moves when asked — framed once per
 * history, flown to a stop when one is picked — so a live re-read never
 * yanks it back. North-up, because the truck is turned against the screen
 * (see `TruckMarker`); custom markers take their picture once the map is up
 * (`useMarkerSnapshot`).
 */

export type RouteHistoryMapHandle = {
  /** Frame the whole route, leaving `topRoom` points free at the top for a card. */
  fit: (topRoom?: number) => void;
  /** Fly to a stop, settling it half a card (`room`) below the middle. */
  flyTo: (position: LatLng, room: number) => void;
  /**
   * Keep a point clear of a card `room` points tall over the map's top: if
   * it lies under the card, pan (never zoom) so it sits half a card below
   * the middle. A tapped GPS dot, whose card must not hide it.
   */
  reveal: (position: LatLng, room: number) => void;
};

export type HistoryTruck = {
  position: LatLng;
  heading: number;
  colour: string;
  plate: string | null;
};

type Props = {
  path: PathPoint[];
  stops: RouteHistoryStop[];
  /** The picked stop's number — its pin spells out where. */
  picked: number | null;
  truck: HistoryTruck | null;
  mapType: 'standard' | 'hybrid';
  /** Framed again whenever this changes (a new trip or day), not on a re-read. */
  fitKey: string;
  onStopPress: (stop: RouteHistoryStop) => void;
  /**
   * A running trip's planned road from the lorry on to the drop — the "To
   * complete" line (`twoToneLine`). Not framed.
   */
  toComplete?: LatLng[] | null;
  /** The driver's reason for a stop — it leads the picked pin's label. */
  noteFor?: (stop: RouteHistoryStop) => string | null;
  /**
   * The GPS points to draw — the history's `signals` while "Show GPS points"
   * is on, null while it is off (or from a server that sends none).
   */
  signals?: MapSignals | null;
  /** The dot whose card is open — ringed. */
  pickedSignal?: MapSignalPoint | null;
  /** A tap on the map: the dot it landed on, or null when it hit none. */
  onSignalPress?: (point: MapSignalPoint | null) => void;
};

/** A margin round a fit. */
const FIT_MARGIN = 36;
/** Fit padding is points on iOS but raw pixels on Android. */
const toNative = (points: number) =>
  Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(points) : points;

const DEFAULT_REGION: Region = {
  latitude: 17.385,
  longitude: 78.4867,
  latitudeDelta: 3,
  longitudeDelta: 3,
};

/** One stop's pin; skipped on re-render while it holds. */
const HistoryStopPin: React.FC<{
  stop: RouteHistoryStop;
  picked: boolean;
  note: string | null;
  mapReady: boolean;
  onPress: (stop: RouteHistoryStop) => void;
}> = memo(({ stop, picked, note, mapReady, onPress }) => {
  const press = useCallback(() => onPress(stop), [onPress, stop]);
  return (
    <StopPin
      coordinate={{ latitude: stop.lat, longitude: stop.lng }}
      text={String(stop.number)}
      ongoing={stop.ongoing}
      label={picked ? stopLabel({ ...stop, reason: note }) : null}
      highlighted={picked}
      mapReady={mapReady}
      zIndex={picked ? 8 : 5}
      onPress={press}
      accessibilityLabel={`Stop ${stop.number}, ${spanLabel(stop.minutes)}${
        stop.place ? ` at ${stop.place}` : ''
      }`}
    />
  );
});
HistoryStopPin.displayName = 'HistoryStopPin';

const RouteHistoryMapComponent = forwardRef<RouteHistoryMapHandle, Props>(
  (
    {
      path,
      stops,
      picked,
      truck,
      mapType,
      fitKey,
      onStopPress,
      toComplete,
      noteFor,
      signals = null,
      pickedSignal = null,
      onSignalPress,
    },
    ref,
  ) => {
    const mapRef = useRef<MapView | null>(null);
    const [mapReady, setMapReady] = useState(false);
    const size = useRef({ width: 0, height: 0 });
    /* The zoom, from each settled camera move — the GPS dots keep their size. */
    const [region, setRegion] = useState<Region>(DEFAULT_REGION);
    const regionRef = useRef(region);
    regionRef.current = region;
    const [mapSize, setMapSize] = useState<MapSize | null>(null);
    const { dots, scale, hit } = useSignalDots(signals, region, mapSize);

    /* What a fit frames: the line and every stop. */
    const coordinates = useMemo<LatLng[]>(
      () => [
        ...path.map(p => ({ latitude: p.latitude, longitude: p.longitude })),
        ...stops.map(s => ({ latitude: s.lat, longitude: s.lng })),
      ],
      [path, stops],
    );
    const coordinatesRef = useRef(coordinates);
    coordinatesRef.current = coordinates;

    const fit = useCallback((topRoom = 0) => {
      const map = mapRef.current;
      const points = coordinatesRef.current;
      if (!map || !points.length) {
        return;
      }
      if (points.length === 1) {
        map.animateToRegion(
          { ...points[0], latitudeDelta: STOP_ZOOM_DELTA, longitudeDelta: STOP_ZOOM_DELTA },
          400,
        );
        return;
      }
      map.fitToCoordinates(points, {
        edgePadding: {
          top: toNative(FIT_MARGIN + topRoom),
          right: toNative(FIT_MARGIN),
          bottom: toNative(FIT_MARGIN + 28),
          left: toNative(FIT_MARGIN),
        },
        animated: true,
      });
    }, []);

    const flyTo = useCallback((position: LatLng, room: number) => {
      const centre = centreBelowCard(position, size.current, STOP_ZOOM_DELTA, room);
      mapRef.current?.animateToRegion(
        { ...centre, latitudeDelta: STOP_ZOOM_DELTA, longitudeDelta: STOP_ZOOM_DELTA },
        450,
      );
    }, []);

    const reveal = useCallback((position: LatLng, room: number) => {
      const { height } = size.current;
      const now = regionRef.current;
      if (!height || now.latitudeDelta <= 0) {
        return;
      }
      const latPerPoint = now.latitudeDelta / height;
      const top = now.latitude + now.latitudeDelta / 2;
      const y = (top - position.latitude) / latPerPoint;
      if (y > room + 12 && y < height - 12) {
        return;
      }
      mapRef.current?.animateToRegion(
        {
          latitude: position.latitude + (room / 2) * latPerPoint,
          longitude: position.longitude,
          latitudeDelta: now.latitudeDelta,
          longitudeDelta: now.longitudeDelta,
        },
        350,
      );
    }, []);

    useImperativeHandle(ref, () => ({ fit, flyTo, reveal }), [fit, flyTo, reveal]);

    // The whole route once the map exists — and again for a new trip or day.
    const hasPoints = coordinates.length > 0;
    useEffect(() => {
      if (!mapReady || !hasPoints) {
        return;
      }
      const timer = setTimeout(() => fit(), 350);
      return () => clearTimeout(timer);
    }, [mapReady, hasPoints, fitKey, fit]);

    const onMapReady = useCallback(() => setMapReady(true), []);
    /*
     * Circles cannot be tapped, so a tap on the map is matched to the nearest
     * dot drawn. Android also reports a marker's tap here (`marker-press`) —
     * that one belongs to the pin.
     */
    const onPress = useCallback(
      (event: MapPressEvent) => {
        if (!onSignalPress || event.nativeEvent.action === 'marker-press') {
          return;
        }
        onSignalPress(signals ? hit(event.nativeEvent.coordinate) : null);
      },
      [onSignalPress, signals, hit],
    );
    const onLayout = useCallback(
      (event: { nativeEvent: { layout: { width: number; height: number } } }) => {
        const { width, height } = event.nativeEvent.layout;
        size.current = { width, height };
        setMapSize(current =>
          current && current.width === width && current.height === height
            ? current
            : { width, height },
        );
      },
      [],
    );

    return (
      <View style={styles.wrap} onLayout={onLayout}>
        <MapView
          ref={mapRef}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
          style={styles.map}
          initialRegion={DEFAULT_REGION}
          mapType={mapType}
          onMapReady={onMapReady}
          onRegionChangeComplete={setRegion}
          onPress={onPress}
          // North-up: the truck is turned against the screen (see `TruckMarker`).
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
          {toComplete && toComplete.length > 1 ? (
            <LineSticker coordinates={toComplete} tone="toComplete" />
          ) : null}
          <PathLines points={path} />
          {signals ? (
            <SignalLayer
              dots={dots}
              signals={signals}
              scale={scale}
              picked={pickedSignal}
              mapReady={mapReady}
            />
          ) : null}
          {stops.map(stop => (
            <HistoryStopPin
              key={`stop:${stop.number}:${stop.startedAt}`}
              stop={stop}
              picked={stop.number === picked}
              note={noteFor && stop.number === picked ? noteFor(stop) : null}
              mapReady={mapReady}
              onPress={onStopPress}
            />
          ))}
          {truck ? (
            <TruckMarker
              coordinate={truck.position}
              colour={truck.colour}
              heading={truck.heading}
              plate={truck.plate}
              mapReady={mapReady}
              zIndex={30}
              accessibilityLabel="The lorry now"
            />
          ) : null}
        </MapView>
      </View>
    );
  },
);

export const RouteHistoryMap = memo(RouteHistoryMapComponent);
RouteHistoryMap.displayName = 'RouteHistoryMap';

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  map: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
});
