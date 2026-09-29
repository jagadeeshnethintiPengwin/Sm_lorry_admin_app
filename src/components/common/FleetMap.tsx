import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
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
  Polyline,
  PROVIDER_GOOGLE,
  PROVIDER_DEFAULT,
  Region,
} from 'react-native-maps';

import { Icon, type IconName } from './Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { FLEET_TONE, SOURCE_META, type FleetTone } from '@utils/liveFleet';
import type { RouteSplit } from '@utils/routeSplit';

import { TwoToneRoute } from './TwoToneRoute';

/**
 * The tracking map — Live Fleet (22) and Live Trip Track (21).
 *
 * A real Google map (Apple's on iOS, so no extra SDK or pod is needed) with the
 * web panel's furniture: a rounded-square truck puck per vehicle, navy on the
 * road and red at a stop, a badge on its corner for the feed that placed it,
 * a chevron for the way the cab faces and the plate beneath. Lines (a unit's
 * day, a replay trail), a trip's planned road in two colours (driven / to go)
 * and pins (pickup, drop, stops, the ends of a trail, the driver) are drawn
 * under the pucks.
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
   * What the lorry is doing — decides the puck's fill.
   *
   * Worked out by `toneOf` from the GPS unit's own motion verdict, not from
   * the trip's status: a lorry on an `IN_TRANSIT` trip that has been parked
   * for an hour is drawn at a stop. The legend reads the same `FLEET_TONE`
   * table, so the key always matches the pucks.
   */
  tone: FleetTone;
  /**
   * Degrees clockwise from north, when the vehicle's own tracker reports it.
   *
   * Drawn as a chevron orbiting the puck. Absent for a position that came from
   * the driver's phone, which reports where a lorry is but not which way it is
   * facing — so nothing is drawn, rather than a chevron pointing north and
   * lying.
   */
  heading?: number | null;
  /** Which feed placed it — the badge on the puck's corner. */
  source?: 'tracker' | 'app' | 'last-known' | null;
  /** The replay colours each lorry's plate to match its trail. */
  plateColor?: string;
};

/** A line on the map: a planned road, a day's trail, a replay path. */
export type MapLine = {
  id: string;
  coordinates: LatLng[];
  color: string;
  width?: number;
  /** A navy casing under the line, as the trip map draws its road. */
  casing?: boolean;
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
  /** A stop's "40 min", or the driver's initials. */
  label?: string;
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
  /** Bring a point to the middle of the visible part, optionally zooming in. */
  focusOn: (position: LatLng, zoom?: boolean) => void;
};

export type FleetMapProps = {
  vehicles: FleetVehicle[];
  lines?: MapLine[];
  /**
   * A trip's planned road cut at its progress — dark blue where the lorry has
   * been, navy where it still has to go. Drawn over `lines`.
   */
  route?: RouteSplit | null;
  pins?: MapPin[];
  /** Fixed height; omit to fill the parent (full screen). */
  height?: number;
  insets?: MapInsets;
  /** The vehicle picked out: drawn on top, gold-ringed, gold plate. */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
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
 * The truck marker's own measurements.
 *
 * Named because the anchor is derived from them. A marker view on Android is
 * rendered into a bitmap the size of the view, and anything drawn outside
 * those bounds is clipped — which is what cut the registration plates in half
 * when they were absolutely positioned below the puck. So the view contains
 * everything it draws, and the *anchor* is moved instead: the fraction down
 * the view where the puck's centre sits, so the truck lands exactly on the
 * coordinate.
 */
const PUCK = 26;
/**
 * The box the puck sits in, and the heading chevron orbits within.
 *
 * Larger than the puck on purpose: the chevron sweeps a full circle and the
 * source badge hangs off the corner, so both need room reserved here — the
 * bitmap is clipped to the view.
 */
const HALO = 42;
const SELECT_RING = 34;
const BADGE = 13;
const PLATE_GAP = 3;
const PLATE_HEIGHT = 15;
/** Room under the plate for its own shadow, which the bitmap would clip. */
const PLATE_SHADOW = 4;
/**
 * Wide enough for the longest plate in the fleet, with room to spare.
 *
 * The marker is rasterised to the size of its view, so this is a hard ceiling
 * on the registration rather than a suggestion: a plate that needs more is
 * ellipsised, and half a registration on a fleet map is worse than none.
 */
const MARKER_WIDTH = 118;

/*
 * The geometry in device points, from the same numbers the styles use — each
 * dimension through `s()` once, and the anchor computed from the results, so
 * pixel rounding cannot leave the puck a point off its coordinate.
 */
const HALO_PT = s(HALO);
const MARKER_HEIGHT_PT =
  HALO_PT + s(PLATE_GAP) + s(PLATE_HEIGHT) + s(PLATE_SHADOW);
/** Puck centre, as a fraction of the whole marker — Google's `anchor`. */
const PUCK_ANCHOR = { x: 0.5, y: HALO_PT / 2 / MARKER_HEIGHT_PT };
/**
 * The same correction for Apple Maps, which ignores `anchor`.
 *
 * iOS draws with the default provider, and Apple Maps centres a custom marker
 * view on its coordinate and positions it only by `centerOffset` — so on
 * iPhone every truck sat half a plate *above* where the lorry actually is.
 * Moving the view down by the distance between its centre and the puck's
 * centre puts the truck back on the spot.
 */
const PUCK_OFFSET = { x: 0, y: MARKER_HEIGHT_PT / 2 - HALO_PT / 2 };

/* A stop pin: the badge on its point, its "40 min" tag hanging below it. */
const STOP_DOT = 22;
const STOP_TAG = 14;
const STOP_WIDTH = 96;
const STOP_HEIGHT_PT = s(STOP_DOT) + s(3) + s(STOP_TAG) + s(3);
const STOP_ANCHOR = { x: 0.5, y: s(STOP_DOT) / 2 / STOP_HEIGHT_PT };
const STOP_OFFSET = { x: 0, y: STOP_HEIGHT_PT / 2 - s(STOP_DOT) / 2 };

/*
 * The driver's avatar sits beside the lorry rather than on it — they share one
 * fix. The box is centred on the coordinate with the avatar at its right-hand
 * end, far enough out to clear the puck and its source badge; a translate
 * would move it outside the bitmap Android draws and clip it.
 */
const AVATAR = 28;
const AVATAR_BOX = (AVATAR + 22) * 2;

/** A margin round a fit, inside the visible part of the map. */
const FIT_MARGIN = 48;

const NO_LINES: MapLine[] = [];
const NO_PINS: MapPin[] = [];
const NO_INSETS: MapInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Fit padding is points on iOS but raw pixels on Android. */
const toNative = (points: number) =>
  Platform.OS === 'android'
    ? PixelRatio.getPixelSizeForLayoutSize(points)
    : points;

/**
 * A signature that changes whenever a marker must be redrawn.
 *
 * The markers do not track view changes (`tracksViewChanges={false}` keeps a
 * fleet of them from re-rasterising every frame), and on Android that means a
 * marker's bitmap is taken once and never again — so a lorry that stopped kept
 * its moving colour, and a tapped one never showed as selected. Keying on
 * everything the bitmap depends on remounts exactly the markers that changed.
 * The heading is bucketed to 15° so a lorry does not redraw for a 1° wobble.
 */
function vehicleKey(vehicle: FleetVehicle, selected: boolean): string {
  const heading =
    typeof vehicle.heading === 'number' && vehicle.tone === 'moving'
      ? Math.round(vehicle.heading / 15) * 15
      : 'x';
  return [
    vehicle.id,
    vehicle.tone,
    vehicle.source ?? '',
    vehicle.plateColor ?? '',
    selected ? 's' : '',
    heading,
  ].join('|');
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

const FleetMapComponent = forwardRef<FleetMapHandle, FleetMapProps>(
  (
    {
      vehicles,
      lines = NO_LINES,
      route = null,
      pins = NO_PINS,
      height,
      insets = NO_INSETS,
      selectedId = null,
      onSelect,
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
     * Plates only once the office has zoomed in (or on the picked lorry). At
     * country scale a dozen plates pile on top of each other and read as
     * noise; the puck alone says where each lorry is.
     */
    const [zoomedIn, setZoomedIn] = useState(false);
    const size = useRef({ width: 0, height: 0 });
    // Read at call time, so a fit or a focus uses the chrome as it is now.
    const insetsRef = useRef(insets);
    insetsRef.current = insets;

    /*
     * Where the map opens: the fleet if it is already known, else Hyderabad.
     * Only the first render's value is ever used, so it is state, not a memo.
     */
    const [initialRegion] = useState<Region>(() => {
      if (!vehicles.length) {
        return DEFAULT_REGION;
      }
      const lats = vehicles.map(v => v.position.latitude);
      const lngs = vehicles.map(v => v.position.longitude);
      return {
        latitude: (Math.min(...lats) + Math.max(...lats)) / 2,
        longitude: (Math.min(...lngs) + Math.max(...lngs)) / 2,
        latitudeDelta: Math.max(
          (Math.max(...lats) - Math.min(...lats)) * 1.5,
          0.4,
        ),
        longitudeDelta: Math.max(
          (Math.max(...lngs) - Math.min(...lngs)) * 1.5,
          0.4,
        ),
      };
    });

    /*
     * Centre a point in the part of the map that is not under the chrome.
     *
     * Android's Google map already treats `mapPadding` as the frame, so its own
     * centring lands in the right place. Apple's map centres on the whole view
     * whatever the padding, which put a selected lorry behind its own card —
     * so on iOS the point's screen position is read back and the camera nudged
     * by exactly the difference.
     */
    const focus = useCallback((position: LatLng, zoom = false) => {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      const delta = 0.03;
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

    useImperativeHandle(ref, () => ({ fitTo, focusOn: focus }), [fitTo, focus]);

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
          size.current = {
            width: event.nativeEvent.layout.width,
            height: event.nativeEvent.layout.height,
          };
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
          onRegionChangeComplete={region =>
            setZoomedIn(region.latitudeDelta < PLATE_ZOOM_DELTA)
          }
          // A quiet, muted base map so the lorries are what the eye finds
          // (Google on Android; Apple Maps ignores it and is already quiet).
          customMapStyle={mapType === 'standard' ? QUIET_MAP_STYLE : undefined}
          loadingEnabled
          loadingBackgroundColor={palette.screenBg}
          loadingIndicatorColor={palette.gold}
          onPress={onMapPress}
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
          {lines.map(line =>
            line.coordinates.length > 1 ? (
              <React.Fragment key={line.id}>
                {line.casing ? (
                  <Polyline
                    coordinates={line.coordinates}
                    strokeColor="rgba(13,38,71,0.35)"
                    strokeWidth={s((line.width ?? 3) + 3)}
                    lineCap="round"
                    lineJoin="round"
                  />
                ) : null}
                <Polyline
                  coordinates={line.coordinates}
                  strokeColor={line.color}
                  strokeWidth={s(line.width ?? 3)}
                  lineCap="round"
                  lineJoin="round"
                />
              </React.Fragment>
            ) : null,
          )}

          {route ? <TwoToneRoute route={route} mapReady={mapReady} /> : null}

          {pins.map(pin => (
            <PinMarker
              key={`${pin.id}|${pin.kind}|${pin.label ?? ''}`}
              pin={pin}
            />
          ))}

          {vehicles.map(vehicle => {
            const selected = vehicle.id === selectedId;
            return (
              <TruckMarker
                key={vehicle.id}
                vehicle={vehicle}
                selected={selected}
                mapReady={mapReady}
                showPlate={selected || zoomedIn}
                onSelect={onSelect}
              />
            );
          })}
        </MapView>

        {children}
      </View>
    );
  },
);

/** One lorry: the puck, its chevron and badge, and the plate beneath. */
const TruckMarker: React.FC<{
  vehicle: FleetVehicle;
  selected: boolean;
  mapReady: boolean;
  showPlate: boolean;
  onSelect?: (id: string) => void;
}> = ({ vehicle, selected, mapReady, showPlate, onSelect }) => {
  /*
   * Redrawn in place, not remounted.
   *
   * `tracksViewChanges={false}` keeps a fleet of markers from re-rasterising
   * every frame, but on Android it also freezes each bitmap, so a lorry that
   * stopped kept its moving colour. Remounting the marker whenever its look
   * changed fixed that, and on this New Architecture build tearing native
   * markers down and up under a 3-second poll crashed the app inside Fabric.
   * Instead the marker tracks view changes for a moment after its look
   * changes — long enough for the new bitmap to be taken — and then stops.
   */
  const look = `${vehicleKey(vehicle, selected)}|${showPlate ? 'p' : ''}`;
  const [settledLook, setSettledLook] = useState<string | null>(null);
  useEffect(() => {
    // The first picture is only worth keeping once the map is up: a bitmap
    // taken before it has laid the marker out is blank, which is why the
    // fleet was invisible until the camera first moved.
    if (!mapReady) {
      return;
    }
    const timer = setTimeout(() => setSettledLook(look), 900);
    return () => clearTimeout(timer);
  }, [look, mapReady]);
  const redrawing = !mapReady || settledLook !== look;
  const tone = FLEET_TONE[vehicle.tone];
  const source = vehicle.source ? SOURCE_META[vehicle.source] : null;
  const heading =
    typeof vehicle.heading === 'number' && vehicle.tone === 'moving'
      ? vehicle.heading
      : null;
  return (
    <Marker
      coordinate={vehicle.position}
      anchor={PUCK_ANCHOR}
      centerOffset={PUCK_OFFSET}
      tracksViewChanges={redrawing}
      /*
       * No `title`: it popped the platform's own callout bubble over the puck
       * on every tap, repeating the plate the selected card already spells out.
       */
      accessibilityLabel={`${vehicle.registration}, ${tone.label}`}
      /*
       * The selected lorry is always on top, then moving ones, then the rest.
       * Without an order the platform picks arbitrarily where markers overlap —
       * a depot yard stacks them exactly — so the one the office just tapped
       * could end up drawn underneath its neighbours.
       */
      zIndex={selected ? 30 : vehicle.tone === 'moving' ? 20 : 10}
      onPress={onSelect ? () => onSelect(vehicle.id) : undefined}
    >
      <View style={styles.truckBox}>
        {/*
          Everything round the puck is concentric in the halo, so the truck's
          centre stays exactly on the coordinate whichever of them are drawn.
        */}
        <View style={styles.halo}>
          {heading !== null ? (
            <View
              style={[
                styles.headingRing,
                { transform: [{ rotate: `${heading}deg` }] },
              ]}
              pointerEvents="none"
            >
              <View
                style={[styles.chevron, { borderBottomColor: tone.color }]}
              />
            </View>
          ) : null}

          {/*
            The picked-out lorry gets a gold ring *around* its puck, so the fill
            still says whether it is moving — on exactly the lorry the office is
            looking at. The marker's box is unchanged, so the anchor holds.
          */}
          {selected ? (
            <View style={styles.selectRing} pointerEvents="none" />
          ) : null}

          {/*
            A rounded square, not a circle: a lorry and a driver's round avatar
            never read alike, even at a glance — the web panel's reasoning.
          */}
          <View style={[styles.puck, { backgroundColor: tone.color }]}>
            <Icon
              name={vehicle.tone === 'delivered' ? 'package-check' : 'truck'}
              size={13}
              color={palette.white}
            />
            {source ? (
              <View style={[styles.badge, { backgroundColor: source.color }]}>
                <Icon
                  name={source.icon}
                  size={7}
                  color={palette.white}
                  strokeWidth={3}
                />
              </View>
            ) : null}
          </View>
        </View>

        <View
          style={[
            styles.plate,
            vehicle.plateColor ? { backgroundColor: vehicle.plateColor } : null,
            selected ? styles.plateSelected : null,
            // Hidden, not removed: the marker keeps its size, so the anchor
            // that sits the puck on its coordinate does not move.
            showPlate ? null : styles.plateHidden,
          ]}
          pointerEvents="none"
        >
          <Text
            style={selected ? styles.plateTextSelected : styles.plateText}
            numberOfLines={1}
          >
            {vehicle.registration}
          </Text>
        </View>
      </View>
    </Marker>
  );
};

const PIN_ICON: Partial<Record<MapPinKind, IconName>> = {
  pickup: 'map-pin',
  drop: 'flag',
  stop: 'pause',
  stopLive: 'clock',
};

/** Pickup, drop, stops, the ends of a trail and the driver. */
const PinMarker: React.FC<{ pin: MapPin }> = ({ pin }) => {
  if (pin.kind === 'stop' || pin.kind === 'stopLive') {
    const live = pin.kind === 'stopLive';
    return (
      <Marker
        coordinate={pin.position}
        anchor={STOP_ANCHOR}
        centerOffset={STOP_OFFSET}
        tracksViewChanges={false}
        zIndex={live ? 9 : 5}
        accessibilityLabel={`Stop${pin.label ? `, ${pin.label}` : ''}`}
      >
        <View style={styles.stopBox}>
          <View style={[styles.stopDot, live ? styles.stopDotLive : null]}>
            <Icon
              name={PIN_ICON[pin.kind] ?? 'pause'}
              size={11}
              color={palette.white}
            />
          </View>
          {pin.label ? (
            <View style={[styles.stopTag, live ? styles.stopTagLive : null]}>
              <Text style={styles.stopTagText} numberOfLines={1}>
                {pin.label}
              </Text>
            </View>
          ) : null}
        </View>
      </Marker>
    );
  }

  if (pin.kind === 'driver') {
    return (
      <Marker
        coordinate={pin.position}
        anchor={{ x: 0.5, y: 0.5 }}
        tracksViewChanges={false}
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
  }

  if (pin.kind === 'trailStart' || pin.kind === 'trailEnd') {
    const color = pin.color ?? palette.navy;
    return (
      <Marker
        coordinate={pin.position}
        anchor={{ x: 0.5, y: 0.5 }}
        tracksViewChanges={false}
        zIndex={4}
        accessibilityLabel={
          pin.kind === 'trailStart' ? 'Start of the trail' : 'End of the trail'
        }
      >
        <View
          style={[
            styles.trailDot,
            pin.kind === 'trailStart'
              ? { borderColor: color, backgroundColor: palette.white }
              : { borderColor: palette.white, backgroundColor: color },
          ]}
        />
      </Marker>
    );
  }

  return (
    <Marker
      coordinate={pin.position}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={false}
      zIndex={6}
      accessibilityLabel={pin.kind === 'pickup' ? 'Pickup' : 'Drop'}
    >
      <View
        style={[
          styles.endPin,
          pin.kind === 'pickup' ? styles.pickupPin : styles.dropPin,
        ]}
      >
        <Icon
          name={PIN_ICON[pin.kind] ?? 'map-pin'}
          size={13}
          color={palette.white}
        />
      </View>
    </Marker>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden' },
  fill: { flex: 1 },

  /* ------------------------------------------------------------ truck */
  plateHidden: { opacity: 0 },
  truckBox: {
    width: s(MARKER_WIDTH),
    height: MARKER_HEIGHT_PT,
    alignItems: 'center',
  },
  halo: {
    width: HALO_PT,
    height: HALO_PT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /*
   * The rotating frame the chevron lives on. Rotating this rather than the
   * chevron keeps the chevron's own geometry upright and its place on the rim
   * exact at any bearing.
   */
  headingRing: {
    position: 'absolute',
    width: HALO_PT,
    height: HALO_PT,
    alignItems: 'center',
  },
  /* A triangle from borders — React Native has no polygon. */
  chevron: {
    width: 0,
    height: 0,
    borderLeftWidth: s(4.5),
    borderRightWidth: s(4.5),
    borderBottomWidth: s(6),
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  selectRing: {
    position: 'absolute',
    width: s(SELECT_RING),
    height: s(SELECT_RING),
    borderRadius: s(11),
    borderWidth: s(2.5),
    borderColor: palette.gold,
  },
  puck: {
    width: s(PUCK),
    height: s(PUCK),
    borderRadius: s(8),
    borderWidth: s(2),
    borderColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapPuck,
  },
  badge: {
    position: 'absolute',
    right: -s(6),
    bottom: -s(6),
    width: s(BADGE),
    height: s(BADGE),
    borderRadius: radius.full,
    borderWidth: s(1.5),
    borderColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /*
   * The registration, on a plate rather than bare text: on a near-white map,
   * unbordered dark text at 7px reads as a smudge, and the hairline of gold
   * is what gives it an edge to resolve against.
   */
  plate: {
    marginTop: s(PLATE_GAP),
    height: s(PLATE_HEIGHT),
    maxWidth: s(MARKER_WIDTH),
    justifyContent: 'center',
    paddingHorizontal: s(6),
    backgroundColor: palette.navy,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245,166,35,0.55)',
    ...shadows.subtle,
  },
  plateSelected: {
    backgroundColor: palette.gold,
    borderColor: palette.goldDark,
  },
  plateText: font(7.5, '800', { color: palette.white, letterSpacing: 0.3 }),
  plateTextSelected: font(7.5, '800', {
    color: palette.navy,
    letterSpacing: 0.3,
  }),

  /* ------------------------------------------------------------ pins */
  endPin: {
    width: s(26),
    height: s(26),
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
  trailDot: {
    width: s(12),
    height: s(12),
    borderRadius: radius.full,
    borderWidth: s(3),
    ...shadows.subtle,
  },
  stopBox: {
    width: s(STOP_WIDTH),
    height: STOP_HEIGHT_PT,
    alignItems: 'center',
  },
  stopDot: {
    width: s(STOP_DOT),
    height: s(STOP_DOT),
    borderRadius: radius.full,
    borderWidth: s(2),
    borderColor: palette.white,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  stopDotLive: { backgroundColor: palette.red },
  stopTag: {
    marginTop: s(3),
    height: s(STOP_TAG),
    maxWidth: s(STOP_WIDTH),
    justifyContent: 'center',
    paddingHorizontal: s(5),
    borderRadius: radius.xs,
    backgroundColor: palette.goldDark,
  },
  stopTagLive: { backgroundColor: palette.red },
  stopTagText: font(7.5, '800', { color: palette.white }),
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
