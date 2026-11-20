import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  LegendTruck,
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
 * Driver-and-lorry map for the detail screens — the phone twin of the web
 * panel's driver/vehicle map.
 *
 * A driver is drawn as their own avatar (initials, ringed gold when online and
 * navy on a trip); the lorry is the top-down truck every SMT map draws,
 * coloured by what it is doing and turned to its heading. When both report the very
 * same spot — which is the norm on a trip, since the driver's phone in the cab
 * is the lorry's only tracker — the two would stack, so the map nudges them a
 * touch apart to sit side by side, like two markers meeting at an intersection.
 * When neither reports, it shows an honest "not reported" panel rather than a
 * map centred on nowhere.
 *
 * Android uses PROVIDER_GOOGLE (key in the manifest); iOS falls back to the
 * default (Apple Maps) so no extra pod is needed — the same choice TripMap makes.
 */
export type GeoPoint = { latitude: number; longitude: number };

export type DriverGeoMapProps = {
  /** The driver's own live fix + who they are. */
  driver?: { position: GeoPoint; name: string; onTrip?: boolean } | null;
  /**
   * The lorry's fix + its plate, and — where the screen has the live board's
   * row — what it is doing (`toneOf`), which way it faces and which feed
   * placed it. Without a tone the truck is grey: a fix with nothing said
   * about it is only a last known position.
   */
  vehicle?: {
    position: GeoPoint;
    reg: string;
    tone?: FleetTone | null;
    heading?: number | null;
    source?: TrackSource | null;
    /** A quiet lorry's label — `No signal · last seen 20:09`, under its plate. */
    note?: string | null;
  } | null;
  /**
   * The consignment's endpoints. When both are given the map draws the journey
   * over the live fix — a green pin at the pickup, a red flag at the drop, and
   * the road between them — so a detail screen shows the whole trip, not just
   * where the lorry is right now. Omitted on the driver/vehicle detail screens,
   * which only care about the live position.
   */
  pickup?: GeoPoint | null;
  drop?: GeoPoint | null;
  /** The real road pickup→drop, decoded from the directions polyline. Falls
   *  back to a straight line between the two ends when absent. */
  routeCoordinates?: GeoPoint[];
  /**
   * The trip's planned road cut at its progress — drawn in two colours (blue
   * completed, slate to complete) in place of `routeCoordinates`. Null or
   * absent draws the pickup → drop road as still to complete.
   */
  route?: RouteSplit | null;
  /** With `route`: the covered / remaining / total legend over the map. */
  distance?: TripDistance | null;
  /** Where the lorry sat still too long — a numbered orange pin at each (red
   *  while it is still stopped), the numbers of the halt list beside the map;
   *  tapping one on the full-screen map spells out its place. */
  halts?: Halt[];
  /** Fixed height for the card preview; omit to fill the parent (full screen). */
  height?: number;
  /**
   * The full-screen version: gestures on, plus a satellite toggle and a
   * recentre button — everything a Google map has. The card on a detail screen
   * stays a static preview (this off) so it does not fight the page's scroll.
   */
  interactive?: boolean;
  /** Tapping the (static) preview opens the full-screen map. Ignored when
   *  `interactive`, since there the gestures are the point. */
  onPress?: () => void;
  /**
   * Full screen: the status bar / notch height, so the satellite and recentre
   * buttons sit below it rather than under it.
   */
  topInset?: number;
  style?: StyleProp<ViewStyle>;
};

/** Two fixes within ~11m read as the same place on a phone-sized map. */
function samePlace(a: GeoPoint, b: GeoPoint): boolean {
  return (
    Math.abs(a.latitude - b.latitude) < 1e-4 &&
    Math.abs(a.longitude - b.longitude) < 1e-4
  );
}

/*
 * A fix the map can draw: both numbers real. A position that came through as
 * null or NaN would reach the native map as a marker with no coordinate — a
 * crash on Android — and drag the frame to 0°,0°; it is treated as absent.
 */
function drawable(point: GeoPoint | null | undefined): GeoPoint | null {
  return point &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude)
    ? point
    : null;
}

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

const DriverGeoMapComponent: React.FC<DriverGeoMapProps> = ({
  driver,
  vehicle,
  pickup,
  drop,
  routeCoordinates,
  route,
  distance,
  halts,
  height,
  interactive = false,
  onPress,
  topInset = 0,
  style,
}) => {
  const driverPos = drawable(driver?.position);
  const vehiclePos = drawable(vehicle?.position);
  const pickupPos = drawable(pickup);
  const dropPos = drawable(drop);
  // The journey is drawn only when both ends are known; otherwise the map is
  // just the live driver/vehicle, exactly as before.
  const hasRoute = pickupPos != null && dropPos != null;
  // The stored planned road, two-tone, wins; otherwise the old single line.
  const twoTone = route && route.path.length > 1 ? route : null;
  const path: GeoPoint[] | null =
    hasRoute && !twoTone
      ? routeCoordinates && routeCoordinates.length > 1
        ? routeCoordinates
        : [pickupPos!, dropPos!]
      : null;

  const mapRef = useRef<MapView | null>(null);
  const [mapType, setMapType] = useState<MapType>('standard');
  // The split dot's bitmap is only worth taking once the map is up.
  const [mapReady, setMapReady] = useState(false);
  // The halt tapped on the full-screen map — the one pin that names its place.
  const [pickedHalt, setPickedHalt] = useState<string | null>(null);
  const haltNumbers = useMemo(
    () => stopNumbers(halts ?? [], halt => halt.startedAt),
    [halts],
  );

  // Everything the map should frame — the live fixes and the trip's endpoints.
  // A trip whose booking carries no coordinates (typed in over the phone) but
  // has a stored road still frames that road's two ends, so a finished trip
  // with nothing live shows its route rather than "not reported".
  const roadStart = twoTone ? twoTone.path[0] : null;
  const roadEnd = twoTone ? twoTone.path[twoTone.path.length - 1] : null;
  const framePoints = useMemo<GeoPoint[]>(() => {
    const known = [driverPos, vehiclePos, pickupPos, dropPos].filter(
      (p): p is GeoPoint => Boolean(p),
    );
    if (pickupPos || dropPos || !roadStart || !roadEnd) {
      return known;
    }
    return [...known, roadStart, roadEnd];
  }, [driverPos, vehiclePos, pickupPos, dropPos, roadStart, roadEnd]);

  const region = useMemo<Region>(() => {
    const pts = framePoints;
    if (pts.length === 0) {
      // Nothing to show — a neutral region behind the "not reported" panel.
      return {
        latitude: 17.385,
        longitude: 78.4867,
        latitudeDelta: 3,
        longitudeDelta: 3,
      };
    }
    const lats = pts.map(p => p.latitude);
    const lngs = pts.map(p => p.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: Math.max((maxLat - minLat) * 1.8, 0.02),
      longitudeDelta: Math.max((maxLng - minLng) * 1.8, 0.02),
    };
  }, [framePoints]);

  // When the driver and lorry share a point, nudge them a slice of the view
  // apart so neither hides the other. Purely to un-stack two markers that are
  // genuinely at the same place.
  const spread =
    driverPos && vehiclePos && samePlace(driverPos, vehiclePos)
      ? region.longitudeDelta * 0.07
      : 0;

  const driverCoord = driverPos
    ? { latitude: driverPos.latitude, longitude: driverPos.longitude + spread }
    : null;
  const vehicleCoord = vehiclePos
    ? { latitude: vehiclePos.latitude, longitude: vehiclePos.longitude - spread }
    : null;

  // Recentre (the full-screen map's button): frame the whole picture again —
  // the live fixes and the trip's endpoints — after the operator has panned away.
  const recenter = useCallback(() => {
    const pts = framePoints;
    if (pts.length === 0) {
      return;
    }
    if (pts.length === 1) {
      mapRef.current?.animateToRegion(
        {
          latitude: pts[0].latitude,
          longitude: pts[0].longitude,
          latitudeDelta: 0.02,
          longitudeDelta: 0.02,
        },
        350,
      );
      return;
    }
    mapRef.current?.fitToCoordinates(pts, {
      edgePadding: { top: s(80), right: s(70), bottom: s(80), left: s(70) },
      animated: true,
    });
  }, [framePoints]);

  /*
   * The card preview follows its data.
   *
   * Its gestures are off (it sits in a scrolling page) and `initialRegion` is
   * read once, at mount — so a lorry that drove on, or a fix that arrived
   * after the map did (the driver's and the lorry's come from separate reads),
   * ended up outside a view nobody could pan back to. The preview re-frames
   * whenever what it has to show changes; the full-screen map is left alone,
   * since there the operator owns the camera and has Recentre.
   */
  const frameKey = [
    region.latitude,
    region.longitude,
    region.latitudeDelta,
    region.longitudeDelta,
  ]
    .map(value => value.toFixed(4))
    .join(',');
  const regionRef = useRef(region);
  regionRef.current = region;
  // What the map was opened on — `initialRegion` — so the first ready does not
  // animate to where it already is.
  const framedKey = useRef(frameKey);
  useEffect(() => {
    if (interactive || !mapReady || framedKey.current === frameKey) {
      return;
    }
    framedKey.current = frameKey;
    mapRef.current?.animateToRegion(regionRef.current, 300);
  }, [frameKey, interactive, mapReady]);

  /*
   * Behind the "not reported" panel the map is unmounted. The next one opens
   * on its own `initialRegion` and starts un-ready, so its pins wait for it
   * (`mapReady`) as the first one's did.
   */
  const hasMap = framePoints.length > 0;
  useEffect(() => {
    if (!hasMap) {
      setMapReady(false);
    }
  }, [hasMap]);

  const sizeStyle = height != null ? { height } : styles.fill;

  // Nothing to draw — no live fix and no route — so an honest panel. When the
  // trip has endpoints the map still draws, even before the lorry reports.
  if (framePoints.length === 0) {
    return (
      <View style={[styles.wrap, styles.empty, sizeStyle, style]}>
        <Icon name="map-pin" size={20} color={palette.slate500} />
        <Text style={styles.emptyText}>Location not reported</Text>
        <Text style={styles.emptySub}>
          A lorry has no tracker of its own — the driver&apos;s phone reports its
          position while a trip is running.
        </Text>
      </View>
    );
  }

  const driverRing = driver?.onTrip ? palette.navy : palette.gold;
  const truckColour = truckColourOfTone(
    vehicle?.tone ?? 'no_signal',
    vehicle?.source,
  );

  return (
    <View style={[styles.wrap, sizeStyle, style]}>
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
        onPress={() => setPickedHalt(null)}
        /* Full-screen: pinch, pan and tilt like any Google map. The card
           preview keeps them off so it never swallows the page's scroll on a
           detail screen that lives inside a ScrollView. North-up always: the
           truck is turned against the screen (see `TruckMarker`), which a
           rotated map would leave pointing the wrong way. */
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        rotateEnabled={false}
        pitchEnabled={interactive}
      >
        {/* The planned road in two colours — completed where the lorry has
            been, to complete where it still has to go — under everything else. */}
        {twoTone ? <TwoToneRoute route={twoTone} /> : null}

        {/* No stored road: pickup → drop as still to complete, under the markers. */}
        {path ? <LineSticker coordinates={path} tone="toComplete" /> : null}

        {/* Pickup — green pin; drop — red flag. */}
        {pickupPos ? <EndPin coordinate={pickupPos} kind="pickup" mapReady={mapReady} /> : null}
        {dropPos ? <EndPin coordinate={dropPos} kind="drop" mapReady={mapReady} /> : null}

        {/* Halts — a numbered orange pin for a stop already left, red while
            the lorry is still parked there; the numbers of the halt list. On
            the full-screen map a tap names the place (its reason leading it
            when the driver logged one), or the minutes when there is no
            place. Drawn under the live truck so that stays on top. */}
        {halts?.map((halt, index) => {
          // Skipped, not filtered out, so the numbers still match the list.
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
              onPress={
                interactive
                  ? () => setPickedHalt(current => (current === key ? null : key))
                  : undefined
              }
              accessibilityLabel={`Halt ${haltNumbers[index]}, ${stopLabel(halt)}`}
            />
          );
        })}

        {vehicleCoord && vehicle ? (
          <TruckMarker
            coordinate={vehicleCoord}
            colour={truckColour}
            heading={resolveHeading(vehicle.heading)}
            source={vehicle.source}
            plate={vehicle.reg}
            note={vehicle.note}
            mapReady={mapReady}
            zIndex={20}
            accessibilityLabel={`Lorry ${vehicle.reg}${vehicle.note ? `, ${vehicle.note}` : ''}`}
          />
        ) : null}

        {driverCoord && driver ? (
          <DriverMarker
            coordinate={driverCoord}
            name={driver.name}
            onTrip={Boolean(driver.onTrip)}
            mapReady={mapReady}
          />
        ) : null}
      </MapView>

      <View
        style={[styles.legendStack, interactive ? styles.legendStackBesidePill : null]}
        pointerEvents="none"
      >
        {/* Covered / remaining / total, over the two-colour road it keys. */}
        {twoTone && distance ? (
          <RouteLegend distance={distance} style={styles.routeLegend} />
        ) : null}

        {/* Which symbol is which — the driver is the ringed avatar, the lorry
            the truck, both on the one map. */}
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { borderColor: driverRing }]} />
            <Text style={styles.legendText}>Driver</Text>
          </View>
          {vehicle ? (
            <View style={[styles.legendItem, styles.legendItemGap]}>
              <LegendTruck colour={truckColour} scale={0.32} />
              <Text style={styles.legendText}>{vehicle.reg}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Full-screen controls, laid out as the web panel's: recentre at the
          top right, and the Map | Satellite switch at the bottom right. */}
      {interactive ? (
        <MapTypeToggle
          value={mapType === 'standard' ? 'standard' : 'hybrid'}
          onChange={setMapType}
          style={styles.mapType}
        />
      ) : null}
      {interactive ? (
        <View style={[styles.controls, { top: s(12) + topInset }]}>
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

      {/* Static preview: the whole card is a button that opens the full-screen
          map. The map's own gestures are off, so this overlay gets the tap —
          and a labelled "Full screen" button in the corner says so, rather
          than a bare icon that reads as decoration. */}
      {onPress && !interactive ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel="Open full-screen map"
        >
          <View style={styles.expandHint}>
            <Icon name="maximize-2" size={13} color={palette.navy} strokeWidth={2.4} />
            <Text style={styles.expandText}>Full screen</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
};

/** The driver: their initials, ringed gold when online and navy on a trip. */
const DriverMarker: React.FC<{
  coordinate: GeoPoint;
  name: string;
  onTrip: boolean;
  mapReady: boolean;
}> = ({ coordinate, name, onTrip, mapReady }) => {
  const ring = onTrip ? palette.navy : palette.gold;
  const tracks = useMarkerSnapshot(mapReady, `${name}|${onTrip ? 't' : ''}`);
  return (
    <Marker
      coordinate={coordinate}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={tracks}
      zIndex={25}
      accessibilityLabel={`Driver ${name}`}
    >
      <View style={styles.markerCol}>
        <View style={[styles.avatar, { borderColor: ring }]}>
          <Text style={styles.avatarText}>{initialsOf(name)}</Text>
        </View>
        <View style={[styles.tag, { backgroundColor: ring }]}>
          {/* One line: a long name wrapped into a tall tag under the avatar. */}
          <Text
            style={[styles.tagText, { color: onTrip ? palette.white : palette.navy }]}
            numberOfLines={1}
          >
            {name}
          </Text>
        </View>
      </View>
    </Marker>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'relative', overflow: 'hidden', borderRadius: radius.lg },
  fill: { flex: 1 },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: s(24),
    backgroundColor: palette.screenBg,
  },
  emptyText: { ...font(12, '800', { color: palette.navy }), marginTop: s(6) },
  emptySub: {
    ...font(9, '400', { color: palette.slate500 }),
    textAlign: 'center' as const,
    marginTop: s(6),
  },

  markerCol: { alignItems: 'center' },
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
  tag: {
    marginTop: s(3),
    maxWidth: s(120),
    backgroundColor: palette.navy,
    paddingHorizontal: s(6),
    paddingVertical: s(2),
    borderRadius: radius.sm,
  },
  tagText: font(8, '800', { color: palette.white }),

  // Bottom-left, clear of the expand hint and the full-screen controls (top
  // right) and the full-screen close button (top left).
  legendStack: {
    position: 'absolute',
    left: s(8),
    right: s(8),
    bottom: s(8),
    alignItems: 'flex-start',
  },
  // Full screen: clear of the Map | Satellite switch in the bottom-right.
  legendStackBesidePill: { right: s(140) },
  mapType: { position: 'absolute', right: s(10), bottom: s(8) },
  routeLegend: { marginBottom: s(6) },
  legend: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: s(8),
    paddingVertical: s(4),
    borderRadius: radius.sm,
    ...shadows.mapMarker,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center' },
  legendItemGap: { marginLeft: s(10) },
  legendDot: {
    width: s(10),
    height: s(10),
    borderRadius: radius.full,
    borderWidth: s(2),
    backgroundColor: palette.white,
  },
  legendText: { ...font(8, '700', { color: palette.navy }), marginLeft: s(4) },

  controls: {
    position: 'absolute',
    top: s(12),
    right: s(12),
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

  expandHint: {
    position: 'absolute',
    top: s(8),
    right: s(8),
    flexDirection: 'row',
    alignItems: 'center',
    height: s(30),
    paddingHorizontal: s(10),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    ...shadows.mapMarker,
  },
  expandText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(5) },
});

export const DriverGeoMap = memo(DriverGeoMapComponent);
DriverGeoMap.displayName = 'DriverGeoMap';
