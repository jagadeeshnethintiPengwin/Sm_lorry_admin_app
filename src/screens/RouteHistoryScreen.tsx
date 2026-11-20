import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { AppHeader, Button, Content, DateField, Icon, Screen } from '@components/index';
import type { IconName } from '@components/common/Icon';
import { MapTypeToggle, type MapKind } from '@components/map';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useShowGpsPoints } from '@hooks/useShowGpsPoints';
import { useRouteSplit } from '@hooks/useTripRoute';
import type { MapSignalPoint } from '@utils/gpsSignals';
import { lastBearing, truckColour } from '@utils/mapGraphics';
import { twoToneLine } from '@utils/routeSplit';
import { sameDot } from '@utils/signalMap';
import {
  ROUTE_HISTORY_REFRESH_MS,
  emptyHistoryText,
  haltNoteFor,
  stopNeighbours,
  type RouteHistoryStop,
} from '@utils/routeHistory';

import { RouteHistoryMap, type HistoryTruck, type RouteHistoryMapHandle } from './routeHistory/RouteHistoryMap';
import { RouteHistoryPanel } from './routeHistory/RouteHistoryPanel';
import { SignalPointCard } from './routeHistory/SignalPointCard';
import { StopDetailCard } from './routeHistory/StopDetailCard';
import { subjectKey, useRouteHistory, type RouteHistorySubject } from './routeHistory/useRouteHistory';
import { dayLabel, istToday, shiftDay } from './tracking/helpers';
import { useTripTracking } from './tracking/hooks';
import { RoundButton } from './tracking/ui';

/**
 * Route History — WheelsEye-style, for a trip, one GPS unit's day or one
 * driver's day.
 *
 *   the map on top: the road driven as one unbroken "Completed" blue line on
 *   a white casing (guessed road and GPS silences included — nothing else on
 *   the line), a numbered pin at every stop, the truck at the latest point
 *   while live · tap a stop
 *   (pin or row) and the map flies to it with its card over the map — how
 *   long it stood, where, arrived / left, Open in Maps, ‹ Prev · Next › ·
 *   below: the totals, Play route, and the Timeline | Stops lists
 *
 * "Show GPS points" — an optional diagnostic, off by default, remembered per
 * signed-in user — draws every fix behind the line as a small dot — navy
 * from the driver's phone, teal from the GPS unit; a dot tapped opens its
 * card in the stop card's place. Gaps are never drawn on the map (the GPS
 * signals panel lists them). A server that sends no `signals` draws no dots
 * and shows no switch.
 *
 * A GPS unit's or a driver's history has a day picker (today by default,
 * never a future day). A live history is re-read once a minute, keeping the picked stop and
 * the scroll. A running trip's history also draws its planned road from the
 * lorry on to the drop in the "To complete" slate, and carries the driver's reason on any stop that overlaps a halt they
 * logged ("Lunch", "Tyre puncture"). An older server without route history answers 404, which reads
 * as "coming soon" — not as an error. The web panel's `RouteHistoryPanel`.
 */

type Rt = RouteProp<RootStackParamList, 'RouteHistory'>;

/** Where the card sits until it has been measured — about its height. */
const CARD_ROOM_GUESS = s(196);
/** The GPS point's card, until measured. */
const POINT_CARD_GUESS = s(140);
const MAP_EDGE = s(10);
const EMPTY_STOPS: RouteHistoryStop[] = [];

export const RouteHistoryScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const { height: windowHeight } = useWindowDimensions();

  const tripId = 'tripId' in params ? params.tripId : null;
  const registration = 'registration' in params ? params.registration : null;
  const driverId = 'driverId' in params ? params.driverId : null;
  const driverName = 'name' in params ? params.name : undefined;
  const today = useMemo(() => istToday(), []);
  const [day, setDay] = useState(() => {
    const asked = 'day' in params ? params.day : undefined;
    return asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  });
  // Never a future day, however it was picked.
  const pickDay = useCallback((next: string) => setDay(next > today ? today : next), [today]);

  const subject = useMemo<RouteHistorySubject>(
    () =>
      tripId !== null
        ? { kind: 'trip', tripId }
        : driverId !== null
          ? { kind: 'driver', driverId, day }
          : { kind: 'unit', registration: registration ?? '', day },
    [tripId, driverId, registration, day],
  );
  const key = subjectKey(subject);
  const { history, loading, error, missing, refreshing, refresh, retry } = useRouteHistory(subject);

  /* ------------------------------------------------------------ the pick */
  const stops = history?.stops ?? EMPTY_STOPS;
  /** Every pick is a new object — picking the same stop again flies back to it. */
  const [pick, setPick] = useState<{ key: string; number: number } | null>(null);
  /** The tapped GPS point whose card is open instead — remembered with its subject. */
  const [pointPick, setPointPick] = useState<{ key: string; point: MapSignalPoint } | null>(null);
  const picked = pick && pick.key === key ? pick.number : null;
  const { stop: pickedStop, prev, next } = stopNeighbours(stops, picked);

  const mapRef = useRef<RouteHistoryMapHandle | null>(null);
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const cardRoom = useRef(CARD_ROOM_GUESS);

  const flyToPick = useCallback(() => {
    if (!pick) {
      return;
    }
    const stop = stopsRef.current.find(st => st.number === pick.number);
    if (stop) {
      mapRef.current?.flyTo({ latitude: stop.lat, longitude: stop.lng }, cardRoom.current + MAP_EDGE);
    }
  }, [pick]);
  useEffect(() => {
    if (pick && pick.key === key) {
      flyToPick();
    }
  }, [pick, key, flyToPick]);

  /* The list scrolls to a stop picked on the map. */
  const scrollRef = useRef<ScrollViewInstance>(null);
  const panelY = useRef(0);
  const listY = useRef(0);
  const rowY = useRef(new Map<number, number>());
  const scrollToStop = useCallback((number: number) => {
    const y = rowY.current.get(number);
    if (y !== undefined) {
      scrollRef.current?.scrollTo({
        y: Math.max(0, panelY.current + listY.current + y - s(8)),
        animated: true,
      });
    }
  }, []);

  const pickStop = useCallback(
    (stop: RouteHistoryStop, fromMap = false) => {
      setPick({ key, number: stop.number });
      // One card at a time: a stop closes a GPS point's.
      setPointPick(null);
      if (fromMap) {
        scrollToStop(stop.number);
      }
    },
    [key, scrollToStop],
  );
  const pickFromMap = useCallback((stop: RouteHistoryStop) => pickStop(stop, true), [pickStop]);
  const pickFromList = useCallback((stop: RouteHistoryStop) => pickStop(stop), [pickStop]);
  const closeCard = useCallback(() => setPick(null), []);

  /* Once measured, the card's own height places the stop — re-aimed if the guess was off. */
  const onCardLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = Math.round(event.nativeEvent.layout.height);
      const off = Math.abs(height - cardRoom.current) > s(12);
      cardRoom.current = height;
      if (off) {
        flyToPick();
      }
    },
    [flyToPick],
  );

  /*
   * A trip's planned road cut at its progress, and its halts — whose reasons
   * the stops carry. Read once (the road) and once a minute (the progress and
   * the halts), only for a trip. While the trip runs, the road from the lorry
   * on to the drop is the "To complete" line beside the driven one.
   */
  const { progress: tripProgress, distance: tripDistance, halts } = useTripTracking(
    tripId,
    ROUTE_HISTORY_REFRESH_MS,
  );
  const { split: tripSplit } = useRouteSplit(tripId, tripProgress);
  const historyPath = history?.path ?? null;
  const tripRunning = Boolean(history?.live) && tripDistance?.stage !== 'delivered';
  const toComplete = useMemo(
    () =>
      twoToneLine({ driven: historyPath, route: tripSplit ?? null, running: tripRunning })
        .toComplete,
    [historyPath, tripSplit, tripRunning],
  );
  const noteFor = useCallback(
    (stop: RouteHistoryStop) => haltNoteFor(stop, halts, Date.now()),
    [halts],
  );

  /* ------------------------------------------------------------ GPS points */
  const [showPoints, setShowPoints] = useShowGpsPoints();
  const allSignals = history?.signals ?? null;
  const drawnSignals = showPoints ? allSignals : null;
  const pickedPoint =
    pointPick &&
    pointPick.key === key &&
    drawnSignals?.points.some(p => sameDot(p, pointPick.point))
      ? pointPick.point
      : null;
  /* The point's card must not hide the dot: the map pans (never zooms) when it would. */
  const pointRoom = useRef(POINT_CARD_GUESS);
  const pointRef = useRef<MapSignalPoint | null>(null);
  const revealPoint = useCallback(() => {
    const point = pointRef.current;
    if (point) {
      mapRef.current?.reveal(
        { latitude: point.lat, longitude: point.lng },
        pointRoom.current + MAP_EDGE,
      );
    }
  }, []);
  const pickPoint = useCallback(
    (point: MapSignalPoint | null) => {
      pointRef.current = point;
      if (point) {
        // One card at a time: a GPS point closes a stop's.
        setPick(null);
        setPointPick({ key, point });
        revealPoint();
      } else {
        setPointPick(null);
      }
    },
    [key, revealPoint],
  );
  const closePoint = useCallback(() => {
    pointRef.current = null;
    setPointPick(null);
  }, []);
  const onPointCardLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = Math.round(event.nativeEvent.layout.height);
      const off = Math.abs(height - pointRoom.current) > s(12);
      pointRoom.current = height;
      if (off) {
        revealPoint();
      }
    },
    [revealPoint],
  );

  /* ------------------------------------------------------------ the map */
  const [mapType, setMapType] = useState<MapKind>('standard');
  const path = history?.path;
  const truck = useMemo<HistoryTruck | null>(() => {
    if (!history?.live || !path?.length) {
      return null;
    }
    const at = path[path.length - 1];
    return {
      position: { latitude: at.latitude, longitude: at.longitude },
      heading: lastBearing(path) ?? 0,
      // Green while the latest stretch is driving, red while it stands.
      colour: truckColour({ stopped: history.segments[0]?.kind === 'stop' }),
      plate: history.registration ?? registration,
    };
  }, [history, path, registration]);

  const hasHistory = Boolean(history && history.segments.length > 0);
  const mapHeight = Math.round(Math.max(s(230), windowHeight * 0.44));

  /* ------------------------------------------------------------ play */
  const plate = history?.registration ?? registration;
  const onPlay = useMemo(() => {
    if (driverId !== null) {
      // A driver's day is their phone's road, not one lorry's replay.
      return null;
    }
    if (tripId !== null) {
      return () =>
        navigation.navigate('TripReplay', {
          tripId,
          reference: history?.reference ?? ('reference' in params ? params.reference : undefined),
        });
    }
    if (!plate) {
      return null;
    }
    // The fleet replay on this lorry alone, for this day — pushed, so a replay
    // already open behind this screen keeps its own window.
    return () => navigation.push('LiveFleetMap', { view: 'replay', plate, day });
  }, [driverId, tripId, plate, day, history?.reference, navigation, params]);

  /* ------------------------------------------------------------ words */
  const reference = history?.reference ?? ('reference' in params ? params.reference : undefined);
  const subtitle =
    tripId !== null
      ? [reference ? `#${reference}` : null, history?.registration].filter(Boolean).join(' · ') ||
        'Trip'
      : driverId !== null
        ? `${driverName ?? 'Driver'} · ${dayLabel(day, today)}`
        : `${plate ?? ''} · ${dayLabel(day, today)}`;

  let state: { icon: IconName; title: string; text: string; action?: { label: string; icon: IconName; onPress: () => void } } | null = null;
  if (!history && missing) {
    state = {
      icon: 'clock',
      title: 'Route history is coming soon',
      text: 'This server does not offer route history yet — it appears here once the server is updated. The replay already shows the road driven.',
      action: onPlay ? { label: 'Play route', icon: 'play', onPress: onPlay } : undefined,
    };
  } else if (!history && error) {
    state = {
      icon: 'alert-circle',
      title: 'Could not load the route history',
      text: error,
      action: { label: 'Try again', icon: 'refresh-cw', onPress: retry },
    };
  } else if (history && !hasHistory) {
    state = {
      icon: 'route',
      title: 'Nothing to show yet',
      text: emptyHistoryText(tripId !== null ? 'trip' : driverId !== null ? 'driver' : 'unit'),
    };
  }

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader title="Route History" subtitle={subtitle} showBack onBackPress={navigation.goBack} />

      {tripId === null ? (
        <View style={styles.dayRow}>
          <Pressable
            onPress={() => pickDay(shiftDay(day, -1))}
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            style={({ pressed }) => [styles.step, pressed && styles.pressed]}
          >
            <Icon name="chevron-left" size={16} color={palette.navy} />
          </Pressable>
          <View style={styles.dayField}>
            <DateField value={day} onChange={pickDay} maximumDate={new Date()} marginBottom={0} />
          </View>
          <Pressable
            onPress={() => pickDay(shiftDay(day, 1))}
            disabled={day >= today}
            accessibilityRole="button"
            accessibilityLabel="Next day"
            accessibilityState={{ disabled: day >= today }}
            style={({ pressed }) => [styles.step, day >= today && styles.stepOff, pressed && styles.pressed]}
          >
            <Icon name="chevron-right" size={16} color={palette.navy} />
          </Pressable>
        </View>
      ) : null}

      {history && hasHistory ? (
        <View style={[styles.mapWrap, { height: mapHeight }]}>
          <RouteHistoryMap
            ref={mapRef}
            path={history.path}
            stops={stops}
            picked={picked}
            truck={truck}
            mapType={mapType}
            fitKey={key}
            onStopPress={pickFromMap}
            toComplete={toComplete}
            noteFor={noteFor}
            signals={drawnSignals}
            pickedSignal={pickedPoint}
            onSignalPress={pickPoint}
          />
          {pickedStop ? (
            <View style={styles.cardWrap} onLayout={onCardLayout} pointerEvents="box-none">
              <StopDetailCard
                stop={pickedStop}
                total={stops.length}
                note={noteFor(pickedStop)}
                onPrev={prev ? () => pickStop(prev, true) : null}
                onNext={next ? () => pickStop(next, true) : null}
                onClose={closeCard}
              />
            </View>
          ) : pickedPoint ? (
            <View style={styles.cardWrap} onLayout={onPointCardLayout} pointerEvents="box-none">
              <SignalPointCard point={pickedPoint} onClose={closePoint} />
            </View>
          ) : null}
          <View style={styles.mapTools} pointerEvents="box-none">
            <RoundButton
              icon="maximize-2"
              label="Show the whole route"
              size={32}
              onPress={() => mapRef.current?.fit(pickedStop ? cardRoom.current + MAP_EDGE : 0)}
              style={styles.fit}
            />
            <MapTypeToggle value={mapType} onChange={setMapType} />
          </View>
        </View>
      ) : null}

      <Content
        ref={scrollRef}
        padding={12}
        safeBottom
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={palette.navy} />
        }
      >
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="small" color={palette.navy} />
            <Text style={styles.loadingText}>Reading the route…</Text>
          </View>
        ) : state ? (
          <View style={styles.state}>
            <View style={styles.stateIcon}>
              <Icon name={state.icon} size={20} color={palette.navy} />
            </View>
            <Text style={styles.stateTitle}>{state.title}</Text>
            <Text style={styles.stateText}>{state.text}</Text>
            {state.action ? (
              <Button
                label={state.action.label}
                variant="outline"
                icon={state.action.icon}
                iconSize={13}
                padding={8}
                fontSize={11}
                gap={6}
                borderColor={palette.gray200}
                onPress={state.action.onPress}
                style={styles.stateAction}
              />
            ) : null}
          </View>
        ) : history ? (
          <View onLayout={event => (panelY.current = event.nativeEvent.layout.y)}>
            {error ? (
              <Text style={styles.stale}>{`Could not refresh — showing the last read. ${error}`}</Text>
            ) : null}
            <RouteHistoryPanel
              history={history}
              picked={picked}
              onPickStop={pickFromList}
              onPlay={onPlay}
              noteFor={noteFor}
              hasRoad={toComplete.length > 1}
              signals={allSignals}
              showPoints={showPoints}
              onShowPoints={setShowPoints}
              onListLayout={y => (listY.current = y)}
              onRowLayout={(number, y) => rowY.current.set(number, y)}
            />
          </View>
        ) : null}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },

  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(12),
    paddingTop: s(8),
    paddingBottom: s(8),
  },
  step: {
    width: s(34),
    height: s(34),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: { opacity: 0.35 },
  dayField: { flex: 1, marginHorizontal: s(8) },

  mapWrap: {
    overflow: 'hidden',
    backgroundColor: palette.mapBg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  cardWrap: { position: 'absolute', top: MAP_EDGE, left: MAP_EDGE, right: MAP_EDGE },
  mapTools: {
    position: 'absolute',
    right: MAP_EDGE,
    bottom: MAP_EDGE,
    flexDirection: 'row',
    alignItems: 'center',
  },
  fit: { marginRight: s(8) },

  loading: { alignItems: 'center', paddingVertical: s(28) },
  loadingText: { ...font(10.5, '700', { color: palette.slate500 }), marginTop: s(8) },

  state: {
    alignItems: 'center',
    paddingVertical: s(22),
    paddingHorizontal: s(16),
    marginTop: s(8),
    borderRadius: radius.xl,
    backgroundColor: palette.screenBg,
  },
  stateIcon: {
    width: s(42),
    height: s(42),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: { ...font(12, '800', { color: palette.navy }), marginTop: s(10), textAlign: 'center' },
  stateText: {
    ...font(9.5, '600', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(4),
    textAlign: 'center',
  },
  stateAction: { marginTop: s(12), alignSelf: 'stretch' },
  stale: {
    ...font(8.5, '700', { color: palette.goldText, lineHeight: 1.35 }),
    marginBottom: s(8),
  },
});
