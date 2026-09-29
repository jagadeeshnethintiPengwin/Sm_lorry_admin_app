import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { FleetMap, Screen } from '@components/index';
import type { FleetMapHandle } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { palette } from '@theme/colors';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';

import { BottomSheet, SHEET_HANDLE, type SheetSnap } from './tracking/BottomSheet';
import { trackingLayout } from './tracking/helpers';
import { useLocationAllowed } from './tracking/hooks';
import { LEGENDS, MapControls, type MapControl } from './tracking/MapControls';
import { useReplayView } from './tracking/ReplayView';
import { TopBar, type SegmentOption } from './tracking/TopBar';
import { useTripsView } from './tracking/TripsView';
import type { TrackingView } from './tracking/types';
import { useUnitsView } from './tracking/UnitsView';

/**
 * Screen 22 — Live Tracking, full screen.
 *
 *   the map edge to edge under a translucent status bar · a floating top bar
 *   (back, title with its LIVE state and counts, the three views) · search and
 *   filter chips under it · round map controls down the right · a draggable
 *   sheet (peek / half / full) holding the list · a card for the picked
 *   vehicle, or the replay's player, floated above the sheet
 *
 * The three views are the web panel's Live Tracking tabs — trips on the road,
 * GPS units, replay — each in its own file under `./tracking`, each owning its
 * data and filling in the map, the chrome and the sheet through one contract
 * (`TrackingViewModel`). This file owns the one map and lays the chrome out so
 * nothing floating ever sits on anything else.
 */

const SEGMENTS: SegmentOption<TrackingView>[] = [
  { key: 'trips', label: 'On the road' },
  { key: 'units', label: 'GPS units' },
  { key: 'replay', label: 'Replay' },
];

/** The space between floating things, and the least map worth leaving. */
const SPACING = s(10);
const MIN_MAP = s(140);
/** The controls column's footprint on the right edge, kept clear of fits. */
const CONTROLS_WIDTH = s(12) + s(40) + s(8);

export const LiveFleetMapScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const mapRef = useRef<FleetMapHandle | null>(null);

  const [view, setView] = useState<TrackingView>('trips');
  const [snap, setSnap] = useState<SheetSnap>('peek');

  /*
   * All three views stay mounted so each keeps its filters and selection;
   * only the one on show (on a focused screen) polls. "On the road" is the
   * only one on the three-second board.
   */
  const trips = useTripsView({ active: isFocused && view === 'trips', mapRef, setSnap, navigation });
  const units = useUnitsView({ active: isFocused && view === 'units', mapRef, setSnap, navigation });
  const replay = useReplayView({ active: isFocused && view === 'replay', mapRef, setSnap, navigation });
  const vm = view === 'trips' ? trips : view === 'units' ? units : replay;

  /* ---------------------------------------------------------- map options */
  const [mapType, setMapType] = useState<'standard' | 'hybrid'>('standard');
  const [traffic, setTraffic] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const locationAllowed = useLocationAllowed();
  const userLocation = useRef<LatLng | null>(null);

  /* ---------------------------------------------------------- layout */
  /*
   * Measured, not assumed: the top stack's height changes with the view (the
   * replay floats two chip rows, a picked vehicle hides the search), and the
   * card's with what it has to say. Until measured, fair estimates.
   */
  const [topBottom, setTopBottom] = useState(insets.top + s(190));
  const [headerHeight, setHeaderHeight] = useState(s(64));
  const [cardHeight, setCardHeight] = useState(0);

  const hasCard = Boolean(vm.card);
  const layout = useMemo(
    () =>
      trackingLayout({
        windowHeight,
        topChromeBottom: topBottom,
        headerHeight,
        handleHeight: SHEET_HANDLE,
        bottomInset: insets.bottom,
        cardHeight: hasCard ? cardHeight : 0,
        spacing: SPACING,
        minMap: MIN_MAP,
      }),
    [windowHeight, topBottom, headerHeight, insets.bottom, hasCard, cardHeight],
  );
  // The card floats over a resting sheet; an expanded sheet covers its place.
  const showCard = hasCard && snap === 'peek';

  // A new card starts unmeasured, so a stale height never places it.
  useEffect(() => {
    if (!hasCard) {
      setCardHeight(0);
    }
  }, [hasCard]);

  const sheetTop = windowHeight - layout[snap];
  const controlsTop = topBottom + SPACING;
  const controlsBottom =
    (showCard ? windowHeight - layout.cardBottom - cardHeight : sheetTop) - SPACING;

  /*
   * What the map must keep its pictures clear of: the top stack, the controls
   * column, and the resting sheet with its card. Fits and "centre on this
   * lorry" land in what is left.
   */
  const mapInsets = useMemo(
    () => ({
      top: Math.round(topBottom + s(4)),
      right: CONTROLS_WIDTH,
      bottom: Math.round((showCard ? layout.bottomCover : layout.peek) + s(4)),
      left: s(4),
    }),
    [topBottom, showCard, layout.bottomCover, layout.peek],
  );

  /* ---------------------------------------------------------- controls */
  const controls = useMemo<MapControl[]>(() => {
    const list: MapControl[] = [
      {
        key: 'fit',
        icon: 'maximize-2',
        label: 'Fit all vehicles',
        onPress: () => mapRef.current?.fitTo(vm.allCoordinates),
      },
    ];
    // Only where permission is already granted — this screen never asks.
    if (locationAllowed) {
      list.push({
        key: 'me',
        icon: 'locate-fixed',
        label: 'My location',
        onPress: () => {
          if (userLocation.current) {
            mapRef.current?.focusOn(userLocation.current, true);
          }
        },
      });
    }
    list.push(
      {
        key: 'type',
        icon: 'layers',
        label: mapType === 'standard' ? 'Switch to satellite view' : 'Switch to map view',
        active: mapType !== 'standard',
        onPress: () => setMapType(t => (t === 'standard' ? 'hybrid' : 'standard')),
      },
      {
        key: 'legend',
        icon: 'scroll-text',
        label: legendOpen ? 'Hide the legend' : 'Show the legend',
        active: legendOpen,
        onPress: () => setLegendOpen(open => !open),
      },
      {
        key: 'traffic',
        icon: 'activity',
        label: traffic ? 'Hide traffic' : 'Show traffic',
        active: traffic,
        onPress: () => setTraffic(on => !on),
      },
    );
    return list;
  }, [vm.allCoordinates, locationAllowed, mapType, legendOpen, traffic]);

  /* ---------------------------------------------------------- back */
  /*
   * Android back undoes the screen's own state before it leaves: the legend,
   * then the view's selection (or the replay's focus), then an expanded sheet.
   * Held in a ref so the listener is registered once per focus, not per render.
   */
  const onBack = useRef<() => boolean>(() => false);
  onBack.current = () => {
    if (legendOpen) {
      setLegendOpen(false);
      return true;
    }
    if (vm.onBack()) {
      return true;
    }
    if (snap !== 'peek') {
      setSnap('peek');
      return true;
    }
    return false;
  };
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () =>
        onBack.current(),
      );
      return () => subscription.remove();
    }, []),
  );

  const changeView = useCallback((next: TrackingView) => {
    Keyboard.dismiss();
    setLegendOpen(false);
    setSnap('peek');
    setView(next);
  }, []);

  return (
    <Screen backgroundColor={palette.screenBg} statusBarStyle="dark-content">
      <FleetMap
        ref={mapRef}
        vehicles={vm.markers}
        lines={vm.lines}
        route={vm.route ?? null}
        pins={vm.pins}
        selectedId={vm.selectedId}
        onSelect={vm.onSelectMarker}
        insets={mapInsets}
        mapType={mapType}
        showsTraffic={traffic}
        showsUserLocation={locationAllowed}
        onUserLocation={position => {
          userLocation.current = position;
        }}
        fitKey={vm.fitKey}
        fitCoordinates={vm.fitCoordinates}
        onMapPress={() => {
          Keyboard.dismiss();
          setLegendOpen(false);
        }}
        onUserGesture={vm.onUserGesture}
        style={StyleSheet.absoluteFill}
      />

      <MapControls
        top={controlsTop}
        available={controlsBottom - controlsTop}
        controls={controls}
        legendOpen={legendOpen}
        legend={LEGENDS[view]}
      />

      {showCard ? (
        <View
          style={[
            styles.card,
            { bottom: layout.cardBottom },
            // Unmeasured, it cannot be placed yet; one frame unseen beats a jump.
            cardHeight ? null : styles.unmeasured,
          ]}
          onLayout={event => setCardHeight(Math.round(event.nativeEvent.layout.height))}
          pointerEvents="box-none"
        >
          {vm.card}
        </View>
      ) : null}

      <BottomSheet
        snap={snap}
        onSnapChange={setSnap}
        heights={layout}
        header={vm.sheetHeader}
        onHeaderLayout={height => setHeaderHeight(Math.round(height))}
        bottomInset={insets.bottom}
        refreshing={vm.refreshing}
        onRefresh={vm.onRefresh}
        accessibilityLabel={
          view === 'units' ? 'GPS unit list' : view === 'replay' ? 'Replay lorries' : 'Vehicle list'
        }
      >
        {vm.sheetBody}
      </BottomSheet>

      <TopBar
        top={insets.top + s(8)}
        title="Live Tracking"
        subtitle={vm.subtitle}
        live={vm.live}
        segments={SEGMENTS}
        segment={view}
        onSegment={changeView}
        onBack={navigation.goBack}
        onBottom={bottom => setTopBottom(Math.round(bottom))}
      >
        {vm.topExtras}
      </TopBar>
    </Screen>
  );
};

const styles = StyleSheet.create({
  card: { position: 'absolute', left: s(12), right: s(12) },
  unmeasured: { opacity: 0 },
});
