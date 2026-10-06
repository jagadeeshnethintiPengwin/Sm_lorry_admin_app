import React, { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Marker, Polyline } from 'react-native-maps';

import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { TripDistance } from '@utils/distance';
import { ROUTE_LINE_COLOURS } from '@utils/mapGraphics';
import { routeLegendOf, type LatLng, type RouteSplit } from '@utils/routeSplit';

/**
 * A trip's planned road in two colours, and the legend that reads it out.
 *
 * The same look on every SMT app: the part already driven solid dark blue,
 * the part still to go yellow, both over a soft dark outline so the yellow
 * reads on a pale street map as well as on satellite, and a white dot ringed
 * in dark blue where the two meet. The lorry's own marker stays at its real
 * GPS fix; the dot is where that fix lands on the planned road.
 *
 * `TwoToneRoute` is a fragment of map children — render it inside a `MapView`,
 * before the markers.
 */

export const ROUTE_COLORS = {
  /** Dark blue — the road already driven. */
  completed: ROUTE_LINE_COLOURS.completed,
  /** Yellow — the road still to go. */
  remaining: ROUTE_LINE_COLOURS.remaining,
  /** A soft dark outline under both, so yellow holds up on light tiles. */
  casing: ROUTE_LINE_COLOURS.casing,
} as const;

/*
 * Widths in points (react-native-maps scales them to pixels on Android), fixed
 * by the shared spec rather than run through `s()`, so the road is the same
 * weight in every app. The driven line is the wider, and drawn on top.
 */
const WIDTH = { casing: 9, remaining: 5, completed: 6 } as const;
const Z = { casing: 1, remaining: 2, completed: 3 } as const;
/** The faded road under a route history — the web panel's muted width. */
const MUTED_WIDTH = 4;

/** The same widths and stacking, for maps that draw the road their own way. */
export const ROUTE_WIDTHS = WIDTH;
export const ROUTE_Z = Z;

export const TwoToneRoute: React.FC<{
  route: RouteSplit;
  /** From the map's `onMapReady` — the split dot's bitmap is taken after it. */
  mapReady: boolean;
  /**
   * Stepped back under a route history: the whole road as one thin, faded
   * yellow line beneath the driven one — a reference for how far the lorry
   * strayed, not the line to read. No split, no dot.
   */
  muted?: boolean;
}> = ({ route, mapReady, muted = false }) => {
  if (muted) {
    return route.path.length > 1 ? (
      <Polyline
        coordinates={route.path}
        strokeColor={ROUTE_LINE_COLOURS.muted}
        strokeWidth={MUTED_WIDTH}
        lineCap="round"
        lineJoin="round"
        zIndex={Z.casing}
      />
    ) : null;
  }
  return (
    <>
      <Polyline
        coordinates={route.path}
        strokeColor={ROUTE_COLORS.casing}
        strokeWidth={WIDTH.casing}
        lineCap="round"
        lineJoin="round"
        zIndex={Z.casing}
      />
      {route.remaining.length > 1 ? (
        <Polyline
          coordinates={route.remaining}
          strokeColor={ROUTE_COLORS.remaining}
          strokeWidth={WIDTH.remaining}
          lineCap="round"
          lineJoin="round"
          zIndex={Z.remaining}
        />
      ) : null}
      {route.completed.length > 1 ? (
        <Polyline
          coordinates={route.completed}
          strokeColor={ROUTE_COLORS.completed}
          strokeWidth={WIDTH.completed}
          lineCap="round"
          lineJoin="round"
          zIndex={Z.completed}
        />
      ) : null}
      {route.split ? <SplitDot position={route.split} mapReady={mapReady} /> : null}
    </>
  );
};

/**
 * Where the colours meet: a small green dot, white-ringed.
 *
 * Its look never changes — only its coordinate, which the native marker moves
 * on its own — so it tracks view changes just long enough for Android to take
 * its bitmap once the map is up (one taken before then is blank), then stops.
 * Moved in place on every poll, never remounted.
 */
const SplitDot: React.FC<{ position: LatLng; mapReady: boolean }> = memo(
  ({ position, mapReady }) => {
    const [settled, setSettled] = useState(false);
    useEffect(() => {
      if (!mapReady) {
        return;
      }
      const timer = setTimeout(() => setSettled(true), 900);
      return () => clearTimeout(timer);
    }, [mapReady]);
    return (
      <Marker
        coordinate={position}
        anchor={{ x: 0.5, y: 0.5 }}
        tracksViewChanges={!settled}
        tappable={false}
        // Over the road, under the pickup/drop pins, halts and the lorry.
        zIndex={3}
        accessibilityLabel="Progress along the route"
      >
        <View style={styles.splitBox}>
          <View style={styles.splitDot} />
        </View>
      </Marker>
    );
  },
);

/**
 * `● Covered 128 km   ● Remaining 492 km   Total 620 km` — a compact white card
 * floated over the map. `On the way to pickup · Total 620 km` before the load
 * is on board, `Delivered · 620 km` once handed over (see `routeLegendOf`).
 */
export const RouteLegend: React.FC<{
  distance: TripDistance;
  style?: StyleProp<ViewStyle>;
}> = memo(({ distance, style }) => {
  const items = routeLegendOf(distance);
  return (
    <View
      style={[styles.legend, style]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={items.map(item => item.text).join(', ')}
      pointerEvents="none"
    >
      {items.map((item, index) => (
        <View
          key={item.tone ?? 'plain'}
          style={[styles.item, index < items.length - 1 ? styles.itemSpacer : null]}
        >
          {item.tone ? (
            <View
              style={[
                styles.dot,
                item.tone === 'covered'
                  ? { backgroundColor: ROUTE_COLORS.completed }
                  : { backgroundColor: ROUTE_COLORS.remaining, ...styles.dotOutlined },
              ]}
            />
          ) : null}
          <Text
            style={item.tone || items.length === 1 ? styles.text : styles.textTotal}
            numberOfLines={1}
          >
            {item.text}
          </Text>
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  // Room round the dot for its shadow — Android clips a marker to its view.
  splitBox: {
    width: s(20),
    height: s(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitDot: {
    width: s(12),
    height: s(12),
    borderRadius: radius.full,
    borderWidth: 3,
    borderColor: ROUTE_COLORS.completed,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },

  // Yellow on a white card needs an edge to be seen.
  dotOutlined: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: ROUTE_COLORS.completed,
  },

  legend: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.lg,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: s(1),
  },
  itemSpacer: { marginRight: s(10) },
  dot: {
    width: s(8),
    height: s(8),
    borderRadius: radius.full,
    marginRight: s(4),
  },
  text: font(9, '800', { color: palette.navy }),
  textTotal: font(9, '700', { color: palette.slate700 }),
});
