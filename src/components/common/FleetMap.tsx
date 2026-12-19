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
import {
  PixelRatio,
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import MapView, {
  Marker,
  PROVIDER_GOOGLE,
  PROVIDER_DEFAULT,
  Region,
  type MapPressEvent,
} from 'react-native-maps';

import {
  ClusterMarker,
  EndPin,
  LineSticker,
  PathLines,
  StopPin,
  TrailDot,
  TruckMarker,
  useMarkerSnapshot,
} from '@components/map';
import { SignalLayer, useSignalDots } from '@components/map/SignalLayer';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { MapSignalPoint, MapSignals } from '@utils/gpsSignals';
import { FLEET_TONE, type FleetTone } from '@utils/liveFleet';
import {
  clusterMarkers,
  clusterZoomRegion,
  movementBearing,
  resolveHeading,
  truckColourOfTone,
  zoomRegion,
  type MapSize,
  type MarkerCluster,
  type PathPoint,
} from '@utils/mapGraphics';
import type { TwoToneLine } from '@utils/routeSplit';

import { TwoToneLines } from './TwoToneRoute';

/**
 * The tracking map — Live Fleet (22) and Live Trip Track (21).
 *
 * A real Google map (Apple's on iOS, so no extra SDK or pod is needed) with the
 * web panel's furniture (the SMT map spec, `components/map`): a truck seen
 * from above per vehicle, turned the way it faces and coloured by what it is
 * doing, a badge on its corner for the feed that placed it and the plate
 * beneath. A trip's or a unit's line in the two SMT colours — completed
 * (driven) and to complete (the planned road still ahead), each on a white
 * casing, nothing else on it — a replay's trails, and pins (pickup, drop,
 * numbered stops, the ends of a trail, the driver) are drawn under the trucks.
 *
 * Built to sit full screen under floating chrome: `insets` says how much of
 * each edge the chrome covers, and every fit and every "centre on this lorry"
 * lands in the part of the map that is actually visible.
 */
import type { LatLng } from './TripMap';

export type FleetVehicle = {
  id: string;
  registration: string;
  position: LatLng;
  /**
   * What the lorry is doing — decides the truck's fill.
   *
   * Worked out by `toneOf` from the GPS unit's own motion verdict, not from
   * the trip's status: a lorry on an `IN_TRANSIT` trip that has been parked
   * for an hour is drawn parked. The legend reads the same `FLEET_TONE`
   * table, so the key always matches the trucks. Pass `mapTone` for a
   * delivered lorry — the truck shows motion, not the trip's state.
   */
  tone: FleetTone;
  /**
   * Degrees clockwise from north, when the vehicle's own tracker reports it.
   *
   * Turns the truck. Absent for a position from the driver's phone, which
   * reports where a lorry is but not which way it faces — the truck then faces
   * the way it was last seen moving on this map, or north (`resolveHeading`).
   */
  heading?: number | null;
  /** Which feed placed it — the badge on the truck's corner. */
  source?: 'tracker' | 'app' | 'last-known' | 'sim' | null;
  /** The replay colours each lorry's plate to match its trail. */
  plateColor?: string;
  /**
   * A line under the truck, always shown — a quiet lorry's
   * `No signal · last seen 20:09` (`noSignalNote`). Pass `tone: 'no_signal'`
   * and `heading: 0` with it: grey, and facing nowhere it is known to go.
   */
  note?: string | null;
};

/**
 * A planned road on the map — the directions line for a trip with no stored
 * road: drawn as road still to complete, on the white casing.
 */
export type MapLine = {
  id: string;
  coordinates: LatLng[];
  /** The to-complete slate unless given. */
  color?: string;
};

/**
 * A recorded path — a replay's trail — as one unbroken line on the white
 * casing (`PathLines`): no dots, dashes or arrows.
 */
export type MapPath = {
  id: string;
  points: PathPoint[];
  /** The completed blue unless a replay gives each lorry its own colour. */
  color?: string;
};

export type MapPinKind =
  | 'pickup'
  | 'drop'
  | 'trailStart'
  | 'trailEnd'
  | 'stop'
  | 'stopLive'
  | 'driver';

export type MapPin = {
  id: string;
  position: LatLng;
  kind: MapPinKind;
  /** Trail ends take the trail's colour. */
  color?: string;
  /**
   * A stop's place (or how long it stood) — spelled out only once the stop is
   * tapped — or the driver's initials.
   */
  label?: string;
  /** A stop's number, matching the stop list on the same screen. */
  number?: number;
};

/** How much of each edge the floating chrome covers, in points. */
export type MapInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type FleetMapHandle = {
  /** Frame these points in the visible part of the map. */
  fitTo: (coordinates: LatLng[]) => void;
  /**
   * Bring a point to the middle of the visible part, optionally zooming in —
   * to a `delta`-degree span when given (a stop is looked at closer than a
   * lorry).
   */
  focusOn: (position: LatLng, zoom?: boolean, delta?: number) => void;
  /** Zoom in (`+1`) or out (`-1`) a level, about the middle. */
  zoomBy: (steps: number) => void;
};

export type FleetMapProps = {
  vehicles: FleetVehicle[];
  lines?: MapLine[];
  /** Recorded paths — a replay's trails — drawn under the pins. */
  paths?: MapPath[];
  /**
   * The trip's or unit's line in its two colours: completed (driven) and to
   * complete (the planned road still ahead) — `twoToneLine`. Drawn over
   * `lines`.
   */
  twoTone?: TwoToneLine | null;
  pins?: MapPin[];
  /** Fixed height; omit to fill the parent (full screen). */
  height?: number;
  insets?: MapInsets;
  /** The vehicle picked out: drawn on top, gold halo, gold plate. */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /**
   * Fold lorries that crowd one spot into numbered bubbles when zoomed out
   * (the web's MarkerClusterer); a tap on one zooms in. The picked lorry is
   * never folded in.
   */
  cluster?: boolean;
  /**
   * Whose plate shows under the truck: only the picked lorry's (the web live
   * map), every lorry's always (the web replay — the plates key the trails),
   * or every lorry's once zoomed in to a district (the default).
   */
  plates?: 'selected' | 'all' | 'zoomed';
  /**
   * A stop or halt pin was tapped — the screen opens its card. Without it a
   * tap only spells out the pin's place beneath it.
   */
  onPinPress?: (pin: MapPin) => void;
  /** The pin whose card is open: ringed, so it stands out. */
  highlightedPinId?: string | null;
  /**
   * A route history's GPS points — a dot per fix, the optional "Show GPS
   * points" diagnostic (`SignalLayer`). Null draws none.
   */
  signals?: MapSignals | null;
  /** The dot whose card is open — ringed. */
  pickedSignal?: MapSignalPoint | null;
  /**
   * A tap on the map while `signals` are drawn: the dot it landed on, or
   * null when it hit none.
   */
  onSignalPress?: (point: MapSignalPoint | null) => void;
  mapType?: 'standard' | 'hybrid';
  showsTraffic?: boolean;
  /** Only when location permission is already granted — never prompts here. */
  showsUserLocation?: boolean;
  onUserLocation?: (position: LatLng) => void;
  /**
   * Re-frames the map when this changes. The caller decides what counts as a
   * new picture (a new set of lorries, a new trail) — not every ping, or the
   * camera would be yanked back each time the office panned away.
   */
  fitKey?: string | null;
  /** What to frame; the vehicles when omitted. */
  fitCoordinates?: LatLng[];
  onMapPress?: () => void;
  /** The user dragged or pinched the map — the cue to stop following. */
  onUserGesture?: () => void;
  /** Overlaid chrome that belongs to the map itself. */
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

/*
 * The driver's avatar sits beside the lorry rather than on it — they share one
 * fix. The box is centred on the coordinate with the avatar at its right-hand
 * end, far enough out to clear the truck and its source badge; a translate
 * would move it outside the bitmap Android draws and clip it.
 */
const AVATAR = 28;
const AVATAR_BOX = (AVATAR + 22) * 2;

/** A margin round a fit, inside the visible part of the map. */
const FIT_MARGIN = 48;

const NO_LINES: MapLine[] = [];
const NO_PATHS: MapPath[] = [];
const NO_PINS: MapPin[] = [];
const NO_INSETS: MapInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Fit padding is points on iOS but raw pixels on Android. */
const toNative = (points: number) =>
  Platform.OS === 'android'
    ? PixelRatio.getPixelSizeForLayoutSize(points)
    : points;

/**
 * The way each lorry was last seen moving on this map, by id.
 *
 * Only a GPS unit reports which way the cab points; a lorry placed by the
 * driver's phone faces the way it last moved here instead — the web panel's
 * fallback. A step too short to have a direction is not taken as the new
 * anchor, so a slow crawl still adds up to one. Updated once per poll; a
 * lorry with its own heading is left to it.
 */
function useMovementHeadings(vehicles: FleetVehicle[]): Record<string, number> {
  const anchors = useRef(new Map<string, LatLng>());
  const [headings, setHeadings] = useState<Record<string, number>>({});
  useEffect(() => {
    const seen = anchors.current;
    let moved: Record<string, number> | null = null;
    for (const vehicle of vehicles) {
      const prev = seen.get(vehicle.id);
      if (typeof vehicle.heading === 'number' || !prev) {
        seen.set(vehicle.id, vehicle.position);
        continue;
      }
      const bearing = movementBearing(prev, vehicle.position);
      if (bearing !== null) {
        moved = moved ?? {};
        moved[vehicle.id] = bearing;
        seen.set(vehicle.id, vehicle.position);
      }
    }
    if (moved) {
      const update = moved;
      setHeadings(current => ({ ...current, ...update }));
    }
  }, [vehicles]);
  return headings;
}

/** Plates appear below this span of latitude — roughly a district's view. */
const PLATE_ZOOM_DELTA = 2.5;

/**
 * A muted Google base map: pale land, soft water, roads without shouting,
 * and no business pins. The lorries, routes and pins drawn on top are then the
 * strongest thing on screen — the look of a tracking console rather than a
 * sightseeing map.
 */
const QUIET_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#f3f5f8' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#5b6b82' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#f5f7fa' }] },
  {
    featureType: 'administrative',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#c9d3e0' }],
  },
  {
    featureType: 'administrative.country',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#3b4a61' }],
  },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'landscape.natural',
    elementType: 'geometry',
    stylers: [{ color: '#eef1f5' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ color: '#ffffff' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ color: '#fde7b0' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#f2c96b' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.icon',
    stylers: [{ visibility: 'off' }],
  },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#cfe0f3' }],
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#6b87a8' }],
  },
];

const DEFAULT_REGION: Region = {
  latitude: 17.385,
  longitude: 78.4867,
  latitudeDelta: 3,
  longitudeDelta: 3,
};

const NO_CLUSTERS: MarkerCluster[] = [];

/** The fleet's spread, padded — or Hyderabad before any lorry is known. */
function initialRegionOf(vehicles: FleetVehicle[]): Region {
  if (!vehicles.length) {
    return DEFAULT_REGION;
  }
  const lats = vehicles.map(v => v.position.latitude);
  const lngs = vehicles.map(v => v.position.longitude);
  return {
    latitude: (Math.min(...lats) + Math.max(...lats)) / 2,
    longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2,
    latitudeDelta: Math.max((Math.max(...lats) - Math.min(...lats)) * 1.5, 0.4),
    longitudeDelta: Math.max((Math.max(...lngs) - Math.min(...lngs)) * 1.5, 0.4),
  };
}

const FleetMapComponent = forwardRef<FleetMapHandle, FleetMapProps>(
  (
    {
      vehicles,
      lines = NO_LINES,
      paths = NO_PATHS,
      twoTone = null,
      pins = NO_PINS,
      height,
      insets = NO_INSETS,
      selectedId = null,
      onSelect,
      cluster = false,
      plates = 'zoomed',
      onPinPress,
      highlightedPinId = null,
      signals = null,
      pickedSignal = null,
      onSignalPress,
      mapType = 'standard',
      showsTraffic = false,
      showsUserLocation = false,
      onUserLocation,
      fitKey,
      fitCoordinates,
      onMapPress,
      onUserGesture,
      children,
      style,
    },
    ref,
  ) => {
    const mapRef = useRef<MapView | null>(null);
    /*
     * Whether the Google map underneath exists yet.
     *
     * react-native-maps (1.29, Android) applies `mapPadding` and `showsTraffic`
     * straight to its GoogleMap — `view.map.setPadding(...)`,
     * `view.map.setTrafficEnabled(...)` — with no null check, and that object
     * only exists once the map has loaded. Handed either on the first render,
     * the screen died with "Attempt to invoke virtual method 'void
     * com.google.android.gms.maps.GoogleMap.setPadding(...)' on a null object
     * reference". So both are held back until `onMapReady`, and applied from
     * then on.
     */
    const [mapReady, setMapReady] = useState(false);
    /*
     * The stop the office tapped — the one pin that spells out its place. The
     * rest show only their number, so a day of stops does not bury the map.
     */
    const [pickedPin, setPickedPin] = useState<string | null>(null);
    const togglePin = useCallback(
      (id: string) => setPickedPin(current => (current === id ? null : id)),
      [],
    );
    const headings = useMovementHeadings(vehicles);
    const size = useRef({ width: 0, height: 0 });
    // Read at call time, so a fit or a focus uses the chrome as it is now.
    const insetsRef = useRef(insets);
    insetsRef.current = insets;

    /*
     * Where the map opens: the fleet if it is already known, else Hyderabad.
     * Only the first render's value is ever used, so it is state, not a memo.
     */
    const [initialRegion] = useState<Region>(() => initialRegionOf(vehicles));
    /*
     * What the map shows now, from each settled camera move, and its size —
     * what the bubbles, the GPS dots' size and the plates are worked out
     * from. Once per gesture, not per frame.
     */
    const [region, setRegion] = useState<Region>(initialRegion);
    const regionRef = useRef(region);
    regionRef.current = region;
    const [mapSize, setMapSize] = useState<MapSize | null>(null);
    /*
     * Plates only once the office has zoomed in (or on the picked lorry). At
     * country scale a dozen plates pile on top of each other and read as
     * noise; the truck alone says where each lorry is.
     */
    const zoomedIn = region.latitudeDelta < PLATE_ZOOM_DELTA;
    const { dots, scale, hit } = useSignalDots(signals, region, mapSize);
    const grouped = useMemo(
      () =>
        cluster
          ? clusterMarkers(vehicles, region, mapSize, { keep: selectedId })
          : { singles: vehicles, clusters: NO_CLUSTERS },
      [cluster, vehicles, region, mapSize, selectedId],
    );

    /* A bubble tapped: zoom in on its lorries until they come apart. */
    const openCluster = useCallback((group: MarkerCluster) => {
      mapRef.current?.animateToRegion(clusterZoomRegion(group.members, regionRef.current), 450);
    }, []);

    /*
     * Centre a point in the part of the map that is not under the chrome.
     *
     * Android's Google map already treats `mapPadding` as the frame, so its own
     * centring lands in the right place. Apple's map centres on the whole view
     * whatever the padding, which put a selected lorry behind its own card —
     * so on iOS the point's screen position is read back and the camera nudged
     * by exactly the difference.
     */
    const focus = useCallback((position: LatLng, zoom = false, delta = 0.03) => {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      if (Platform.OS === 'android') {
        if (zoom) {
          map.animateToRegion(
            { ...position, latitudeDelta: delta, longitudeDelta: delta },
            500,
          );
        } else {
          map.animateCamera({ center: position }, { duration: 450 });
        }
        return;
      }

      const nudge = async () => {
        const { width, height: h } = size.current;
        const chrome = insetsRef.current;
        if (!width || !h) {
          map.animateCamera({ center: position }, { duration: 400 });
          return;
        }
        try {
          const point = await map.pointForCoordinate(position);
          const targetX = (chrome.left + width - chrome.right) / 2;
          const targetY = (chrome.top + h - chrome.bottom) / 2;
          const centre = await map.coordinateForPoint({
            x: width / 2 + point.x - targetX,
            y: h / 2 + point.y - targetY,
          });
          map.animateCamera({ center: centre }, { duration: 400 });
        } catch {
          map.animateCamera({ center: position }, { duration: 400 });
        }
      };

      if (zoom) {
        map.animateToRegion(
          { ...position, latitudeDelta: delta, longitudeDelta: delta },
          400,
        );
        // Measured against the new zoom, once the camera has arrived.
        setTimeout(() => {
          nudge();
        }, 450);
      } else {
        nudge();
      }
    }, []);

    const fitTo = useCallback(
      (coordinates: LatLng[]) => {
        const map = mapRef.current;
        if (!map || !coordinates.length) {
          return;
        }
        if (coordinates.length === 1) {
          // One point has no extent to fit; `fitToCoordinates` would zoom to its
          // tightest level and show a rooftop.
          focus(coordinates[0], true);
          return;
        }
        /*
         * On Android the chrome is already the map's own padding (`mapPadding`
         * below), and a fit adds its padding on top of it; on iOS the padding
         * is not applied to fits, so the chrome goes in here.
         */
        const chrome =
          Platform.OS === 'android' ? NO_INSETS : insetsRef.current;
        map.fitToCoordinates(coordinates, {
          edgePadding: {
            top: toNative(chrome.top + FIT_MARGIN),
            right: toNative(chrome.right + FIT_MARGIN),
            bottom: toNative(chrome.bottom + FIT_MARGIN),
            left: toNative(chrome.left + FIT_MARGIN),
          },
          animated: true,
        });
      },
      [focus],
    );

    /*
     * The + / − buttons: one zoom level about the middle. Google's camera
     * takes a zoom level, Apple's an altitude (halved per level in); either
     * failing, the span is halved or doubled instead.
     */
    const zoomBy = useCallback(async (steps: number) => {
      const map = mapRef.current;
      if (!map || !steps) {
        return;
      }
      try {
        const camera = await map.getCamera();
        if (Platform.OS === 'android' && typeof camera.zoom === 'number') {
          map.animateCamera({ zoom: camera.zoom + steps }, { duration: 300 });
          return;
        }
        if (Platform.OS !== 'android' && typeof camera.altitude === 'number') {
          map.animateCamera({ altitude: camera.altitude / 2 ** steps }, { duration: 300 });
          return;
        }
      } catch {
        // Fall through to the span.
      }
      map.animateToRegion(zoomRegion(regionRef.current, 1 / 2 ** steps), 300);
    }, []);

    useImperativeHandle(ref, () => ({ fitTo, focusOn: focus, zoomBy }), [fitTo, focus, zoomBy]);

    /*
     * Re-frame when the caller says the picture changed.
     *
     * A beat after layout: fitting before the map has measured itself is a
     * no-op on Android. The coordinates are read from a ref so a new array for
     * the same picture does not re-fit.
     */
    const fitSource = useRef<LatLng[]>([]);
    fitSource.current = fitCoordinates ?? vehicles.map(v => v.position);
    useEffect(() => {
      if (!fitKey) {
        return;
      }
      // Not before the map exists: a fit asked of a map that is still loading
      // is dropped, and the screen opened on the default region instead of
      // the fleet.
      if (!mapReady) {
        return;
      }
      const timer = setTimeout(() => fitTo(fitSource.current), 350);
      return () => clearTimeout(timer);
    }, [fitKey, fitTo, mapReady]);

    return (
      <View
        style={[
          styles.wrap,
          height !== undefined ? { height } : styles.fill,
          style,
        ]}
        onLayout={event => {
          const { width, height: h } = event.nativeEvent.layout;
          size.current = { width, height: h };
          setMapSize(current =>
            current && current.width === width && current.height === h
              ? current
              : { width, height: h },
          );
        }}
        // Any drag or pinch on the map: the office has taken the camera.
        onTouchMove={onUserGesture}
      >
        <MapView
          ref={mapRef}
          provider={
            Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT
          }
          style={StyleSheet.absoluteFill}
          initialRegion={initialRegion}
          mapType={mapType}
          /*
           * North-up: each truck is turned against the screen (a view
           * transform on Apple's map; on Google's, `flat` never reaches this
           * build's Fabric marker), so a rotated map would leave every truck
           * pointing the wrong way.
           */
          rotateEnabled={false}
          showsTraffic={mapReady ? showsTraffic : undefined}
          showsUserLocation={showsUserLocation}
          // The native button would sit under the floating chrome; the screen
          // draws its own.
          showsMyLocationButton={false}
          showsCompass={false}
          toolbarEnabled={false}
          // Google moves the camera to a tapped marker on its own; the screen
          // does that itself, so both platforms behave the same.
          moveOnMarkerPress={false}
          mapPadding={mapReady ? insets : undefined}
          onMapReady={() => setMapReady(true)}
          onRegionChangeComplete={setRegion}
          // A quiet, muted base map so the lorries are what the eye finds
          // (Google on Android; Apple Maps ignores it and is already quiet).
          customMapStyle={mapType === 'standard' ? QUIET_MAP_STYLE : undefined}
          loadingEnabled
          loadingBackgroundColor={palette.screenBg}
          loadingIndicatorColor={palette.gold}
          onPress={(event: MapPressEvent) => {
            setPickedPin(null);
            /*
             * Circles cannot be tapped, so a tap is matched to the nearest GPS
             * dot drawn. Android reports a marker's tap here too
             * (`marker-press`) — that one belongs to the marker.
             */
            if (onSignalPress && signals && event.nativeEvent.action !== 'marker-press') {
              onSignalPress(hit(event.nativeEvent.coordinate));
            }
            onMapPress?.();
          }}
          onUserLocationChange={
            onUserLocation
              ? event => {
                  const at = event.nativeEvent.coordinate;
                  if (at) {
                    onUserLocation({
                      latitude: at.latitude,
                      longitude: at.longitude,
                    });
                  }
                }
              : undefined
          }
        >
          {lines.map(line => (
            <LineSticker
              key={line.id}
              coordinates={line.coordinates}
              tone="toComplete"
              color={line.color}
            />
          ))}

          {/* The two-colour line: to complete under, completed over. */}
          <TwoToneLines line={twoTone} />

          {/* A replay's recorded trails — one clean line each. */}
          {paths.map(path => (
            <PathLines key={path.id} points={path.points} color={path.color} />
          ))}

          {/* A route history's GPS points, over its line and under the pins. */}
          {signals ? (
            <SignalLayer
              dots={dots}
              signals={signals}
              scale={scale}
              picked={pickedSignal}
              mapReady={mapReady}
            />
          ) : null}

          {pins.map(pin => (
            <PinMarker
              key={`${pin.id}|${pin.kind}`}
              pin={pin}
              mapReady={mapReady}
              picked={!onPinPress && pin.id === pickedPin}
              highlighted={pin.id === highlightedPinId}
              onPick={togglePin}
              onPinPress={onPinPress}
            />
          ))}

          {grouped.singles.map(vehicle => {
            const selected = vehicle.id === selectedId;
            return (
              <VehicleTruck
                key={vehicle.id}
                vehicle={vehicle}
                heading={resolveHeading(vehicle.heading, headings[vehicle.id])}
                selected={selected}
                mapReady={mapReady}
                showPlate={selected || plates === 'all' || (plates === 'zoomed' && zoomedIn)}
                onSelect={onSelect}
              />
            );
          })}

          {grouped.clusters.map(group => (
            <ClusterMarker
              key={group.id}
              cluster={group}
              mapReady={mapReady}
              onPress={openCluster}
            />
          ))}
        </MapView>

        {children}
      </View>
    );
  },
);

/** One lorry: the shared truck, with its tap and its key to the legend. */
const VehicleTruck: React.FC<{
  vehicle: FleetVehicle;
  heading: number;
  selected: boolean;
  mapReady: boolean;
  showPlate: boolean;
  onSelect?: (id: string) => void;
}> = memo(({ vehicle, heading, selected, mapReady, showPlate, onSelect }) => {
  const { id } = vehicle;
  const onPress = useCallback(() => onSelect?.(id), [onSelect, id]);
  return (
    <TruckMarker
      coordinate={vehicle.position}
      colour={truckColourOfTone(vehicle.tone, vehicle.source)}
      heading={heading}
      source={vehicle.source}
      plate={vehicle.registration}
      showPlate={showPlate}
      plateColor={vehicle.plateColor}
      note={vehicle.note}
      selected={selected}
      mapReady={mapReady}
      /*
       * The selected lorry is always on top, then moving ones, then the rest.
       * Without an order the platform picks arbitrarily where markers overlap —
       * a depot yard stacks them exactly — so the one the office just tapped
       * could end up drawn underneath its neighbours.
       */
      zIndex={selected ? 30 : vehicle.tone === 'moving' ? 20 : 10}
      onPress={onSelect ? onPress : undefined}
      /*
       * No `title`: it popped the platform's own callout bubble over the truck
       * on every tap, repeating the plate the selected card already spells out.
       */
      accessibilityLabel={`${vehicle.registration}, ${vehicle.note ?? FLEET_TONE[vehicle.tone].label}`}
    />
  );
});

/** Pickup, drop, numbered stops, the ends of a trail and the driver. */
const PinMarker: React.FC<{
  pin: MapPin;
  mapReady: boolean;
  picked: boolean;
  highlighted: boolean;
  onPick: (id: string) => void;
  onPinPress?: (pin: MapPin) => void;
}> = memo(({ pin, mapReady, picked, highlighted, onPick, onPinPress }) => {
  const { id } = pin;
  const onPress = useCallback(
    () => (onPinPress ? onPinPress(pin) : onPick(id)),
    [onPinPress, onPick, pin, id],
  );
  if (pin.kind === 'stop' || pin.kind === 'stopLive') {
    const ongoing = pin.kind === 'stopLive';
    return (
      <StopPin
        coordinate={pin.position}
        text={pin.number ? String(pin.number) : '•'}
        ongoing={ongoing}
        label={picked ? pin.label : null}
        highlighted={highlighted}
        mapReady={mapReady}
        zIndex={highlighted ? 10 : ongoing ? 9 : 5}
        onPress={onPress}
        accessibilityLabel={[
          `Stop${pin.number ? ` ${pin.number}` : ''}`,
          ongoing ? 'still there' : null,
          pin.label,
        ]
          .filter(Boolean)
          .join(', ')}
      />
    );
  }

  if (pin.kind === 'driver') {
    return <DriverPin pin={pin} mapReady={mapReady} />;
  }

  if (pin.kind === 'trailStart' || pin.kind === 'trailEnd') {
    return (
      <TrailDot
        coordinate={pin.position}
        kind={pin.kind === 'trailStart' ? 'start' : 'end'}
        color={pin.color}
        mapReady={mapReady}
      />
    );
  }

  return <EndPin coordinate={pin.position} kind={pin.kind} mapReady={mapReady} />;
});

/** The driver at the wheel, beside the lorry they share a fix with. */
const DriverPin: React.FC<{ pin: MapPin; mapReady: boolean }> = ({ pin, mapReady }) => {
  const tracks = useMarkerSnapshot(mapReady, pin.label ?? '');
  return (
    <Marker
      coordinate={pin.position}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
      zIndex={25}
      accessibilityLabel="Driver"
    >
      <View style={styles.driverBox}>
        <View style={styles.driverAvatar}>
          <Text style={styles.driverText}>{pin.label ?? '—'}</Text>
        </View>
      </View>
    </Marker>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden' },
  fill: { flex: 1 },

  /* ------------------------------------------------------------ pins */
  driverBox: {
    width: s(AVATAR_BOX),
    height: s(AVATAR + 4),
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  driverAvatar: {
    width: s(AVATAR),
    height: s(AVATAR),
    borderRadius: radius.full,
    borderWidth: s(2.5),
    borderColor: palette.gold,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverText: font(9, '800', { color: palette.white }),
});

export const FleetMap = memo(FleetMapComponent);
FleetMap.displayName = 'FleetMap';
