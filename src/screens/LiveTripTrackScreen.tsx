import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  Card,
  FleetMap,
  HaltUpdates,
  Icon,
  IconWell,
  ListState,
  Screen,
} from '@components/index';
import type { FleetMapHandle, FleetVehicle, MapPin } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { RouteLegend } from '@components/common/TwoToneRoute';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { tripService, type Halt, type LiveTrip } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { useRouteSplit } from '@hooks/useTripRoute';
import { RouteWatchCard } from '@components/trips/TripWatch';
import { LiveSignalLine } from '@components/fleet/LiveSignalLine';
import { tripOpsService } from '@services/tripOps.service';
import { deviationOf, deviationState } from '@utils/tripAlerts';
import {
  GREEN_TEXT,
  PILL_STYLE,
  SOURCE_META,
  clockTime,
  describeAge,
  feedName,
  fixAgeSeconds,
  lastSeenOf,
  mapTone,
  noSignalNote,
  noSignalSince,
  pillOf,
  quietFeedLine,
  signalOf,
  toneOf,
  trackingFixOf,
} from '@utils/liveFleet';
import { LINE_COLOURS, stopLabel, stopNumbers } from '@utils/mapGraphics';
import { twoToneLine } from '@utils/routeSplit';
import {
  arrivalLabel,
  distanceOf,
  formatEta,
  formatKm,
  formatPlanned,
  formatRemaining,
  kmProgress,
} from '@utils/distance';

import { BottomSheet, SHEET_HANDLE, type SheetSnap } from './tracking/BottomSheet';
import { trackingLayout } from './tracking/helpers';
import { readHalts, useAreaName, useRoadPath } from './tracking/hooks';
import { MapControls, TRIP_LEGEND, type MapControl } from './tracking/MapControls';
import { TopBar, type LiveState } from './tracking/TopBar';
import {
  CardAction,
  ProgressTrack,
  QuietNotice,
  SeparationBanner,
  StatusPill,
} from './tracking/ui';

/**
 * Screen 21 — Live Trip Track, full screen.
 *
 *   the trip's map edge to edge — the lorry, its driver beside it, the
 *   planned road from pickup to drop (blue "Completed" where it has been, slate
 *   "To complete" still to go) and a pin at every halt · a floating top bar
 *   (back, "Track Live", the trip's state, reference and plate) with the completed / to complete / total
 *   legend under it · round
 *   map controls · a draggable sheet whose peek is the live strip (state, last
 *   fix, km done / total / left, the ETA) and whose body is the trip: location,
 *   progress, driver and vehicle, halts, share and timeline
 *
 * The same shell as Live Tracking, so the two read as one tool.
 */

/** The rate the driver app reports at — while the trip is still running. */
const POLL_MS = 3_000;
/** The trip record itself changes rarely; re-read it to catch a delivery. */
const RECORD_POLL_MS = 30_000;
const SPACING = s(10);
const CONTROLS_WIDTH = s(12) + s(40) + s(8);

const LIVE_STATUSES = new Set(['SCHEDULED', 'IN_TRANSIT']);

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() ?? '')
    .join('') || '—';

export const LiveTripTrackScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'LiveTripTrack'>>();
  const { tripId } = route.params;
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const mapRef = useRef<FleetMapHandle | null>(null);

  /*
   * Three reads.
   *
   * The trip for who and what; `tracking` for the live position, distance
   * covered, halts and the timeline; and the fleet board's row for this trip,
   * which is the only place that carries what the lorry's own unit says (motion,
   * speed, ignition), whether the driver's phone has wandered from the lorry,
   * and the moment the load was handed over.
   */
  const trip = useApi(() => tripService.get(tripId), [tripId]);
  const live = useApi(() => tripService.tracking(tripId), [tripId]);
  const board = useApi(() => tripService.live(), []);

  const record = (trip.data ?? null) as Record<string, any> | null;
  const tracking = (live.data ?? null) as Record<string, any> | null;
  const boardRow = useMemo<LiveTrip | null>(
    () =>
      (board.data ?? []).find(
        row => row.tripId === tripId || (record?.id && row.tripId === record.id),
      ) ?? null,
    [board.data, tripId, record?.id],
  );

  const reference: string = record?.reference ?? tracking?.reference ?? '—';
  const registration: string = record?.vehicle?.registration ?? boardRow?.registration ?? '—';
  const vehicleId: string | null = record?.vehicle?.id ?? record?.vehicleId ?? boardRow?.vehicleId ?? null;
  const driverName: string = record?.driver?.user?.name ?? '—';
  const driverMobile: string = record?.driver?.user?.mobile ?? '';
  /* Whose GPS signals the strip reports: the driver's today, else the trip's. */
  const signalDriverId: string | null = record?.driver?.id ?? record?.driverId ?? null;
  const booking = record?.booking;
  const status: string = record?.status ?? tracking?.status ?? '';
  const deliveredAt: string | null = boardRow?.deliveredAt ?? record?.deliveredAt ?? null;
  /** Running and not yet handed over — the only state worth polling for. */
  const running = LIVE_STATUSES.has(status) && !deliveredAt;

  /*
   * Re-read while the trip runs and the screen is on show. A delivery stops
   * the trail on the server, so it stops the polling here too.
   */
  const refetchLive = live.refetch;
  const refetchBoard = board.refetch;
  const refetchTrip = trip.refetch;
  useEffect(() => {
    if (!isFocused || !running) {
      return;
    }
    const fast = setInterval(() => {
      refetchLive();
      refetchBoard();
    }, POLL_MS);
    const slow = setInterval(refetchTrip, RECORD_POLL_MS);
    return () => {
      clearInterval(fast);
      clearInterval(slow);
    };
  }, [isFocused, running, refetchLive, refetchBoard, refetchTrip]);

  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(() => {
    setRefreshing(true);
    refetchTrip();
    refetchLive();
    refetchBoard();
    // `useApi` re-reads quietly; the spinner only needs to acknowledge the pull.
    setTimeout(() => setRefreshing(false), 700);
  }, [refetchTrip, refetchLive, refetchBoard]);

  /*
   * Kilometres, percent and ETA from one summary the server worked out — the
   * tracking read first (re-read every few seconds, its ETA at the lorry's
   * recent pace), then the trip record, then the board's row. They used to be
   * mixed: the percent from the server, the kilometres from whichever read had
   * them, each rounded separately, so "KM LEFT" could disagree with "% done".
   */
  const dist = useMemo(
    () => distanceOf(tracking, record, boardRow),
    [tracking, record, boardRow],
  );

  /*
   * Where the lorry is, if it has reported — from the tracking read (the newer
   * of the phone and the lorry's unit), else the board. `null` until the first
   * fix: the map draws no puck rather than one on a guess.
   */
  /*
   * A stale fix is kept: the lorry is drawn grey at its last known spot and
   * the card says since when (a server before the contract moved it to
   * `lastSeen`; `trackingFixOf` reads both shapes).
   */
  const feed = trackingFixOf(tracking);
  const fix = feed.fix;
  const lat = fix ? Number(fix.lat) : boardRow?.location?.lat;
  const lng = fix ? Number(fix.lng) : boardRow?.location?.lng;
  /*
   * Finite, not merely numbers: the board's row is not vetted like the
   * tracking fix, and a NaN that passed `typeof` drew the lorry at "NaN, NaN"
   * in the location card and handed the native map a coordinate it cannot place.
   */
  const current = useMemo<LatLng | null>(
    () =>
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng)
        ? { latitude: lat, longitude: lng }
        : null,
    [lat, lng],
  );
  const fixAt: string | null =
    feed.at ?? fix?.recordedAt ?? (boardRow ? lastSeenOf(boardRow) : null) ?? null;
  const source = (fix?.source ?? boardRow?.source ?? null) as LiveTrip['source'] | null;
  /* Live, gone quiet, or never placed — the tracking read's verdict, else the board's. */
  const signal = tracking ? feed.signal : boardRow ? signalOf(boardRow) : 'none';
  const quiet = running && signal !== 'live';

  /*
   * The two ends of the leg, from the booking. Nullable — a booking taken over
   * the phone has no coordinates behind its typed address — and then there is
   * no planned road to draw, rather than one to (0, 0).
   */
  const pickupLat = booking?.pickupLat;
  const pickupLng = booking?.pickupLng;
  const dropLat = booking?.dropLat;
  const dropLng = booking?.dropLng;
  const pickup = useMemo<LatLng | null>(
    () =>
      pickupLat != null && pickupLng != null
        ? { latitude: Number(pickupLat), longitude: Number(pickupLng) }
        : null,
    [pickupLat, pickupLng],
  );
  const drop = useMemo<LatLng | null>(
    () =>
      dropLat != null && dropLng != null
        ? { latitude: Number(dropLat), longitude: Number(dropLng) }
        : null,
    [dropLat, dropLng],
  );
  /*
   * The planned road, read once per trip, cut where the lorry is along it —
   * `routeProgress` rides on every 3-second tracking read (the trip record's
   * is the fallback until the first one lands). A trip with no stored road
   * (`null`) keeps the old single-colour line from the directions lookup,
   * which is only asked for then.
   */
  const { split: routeSplit } = useRouteSplit(
    tripId,
    tracking?.routeProgress,
    record?.routeProgress,
  );
  const road = useRoadPath(
    routeSplit === null ? (record?.id ?? tripId) : null,
    pickup,
    drop,
  );

  /*
   * Through `readHalts`, as the fleet map reads them: a halt row without a
   * plottable spot or a start is dropped rather than pinned at (NaN, NaN) —
   * which the native map cannot place — and the rest come oldest first.
   */
  const rawHalts = tracking?.halts;
  const halts = useMemo<Halt[]>(() => readHalts(rawHalts), [rawHalts]);

  /*
   * The lorry's state, by the same rules as the fleet map — the unit's own
   * motion when there is one, the phone's status and ping age when not.
   */
  const asBoardRow: LiveTrip = boardRow ?? {
    tripId,
    status: LIVE_STATUSES.has(status) ? (status as LiveTrip['status']) : undefined,
    location: current ? { lat: current.latitude, lng: current.longitude } : null,
    lastPingAt: fixAt,
    source: source ?? undefined,
  };
  const tone = signal === 'stale' && !deliveredAt ? 'no_signal' : toneOf({ ...asBoardRow, deliveredAt });
  const pill = LIVE_STATUSES.has(status) || deliveredAt
    ? // The trip's own timeline says whether it has loaded yet.
      pillOf({ ...asBoardRow, deliveredAt, events: record?.events }, tone)
    : // A trip past running (completed, cancelled…) is a fact, not a stop:
      // the neutral outlined pill, not parked red.
      { label: (status || '—').replace(/_/g, ' '), kind: 'off_trip' as const };
  const liveState: LiveState = deliveredAt
    ? 'delivered'
    : !record && trip.loading
      ? 'loading'
      : !running
        ? 'ended'
        : live.error
          ? 'offline'
          : 'live';

  const ageSeconds = fixAgeSeconds(fixAt);
  const speed =
    typeof boardRow?.speedKmph === 'number' && boardRow.speedKmph > 0
      ? Math.round(boardRow.speedKmph)
      : null;
  const ignition = typeof boardRow?.ignition === 'boolean' ? boardRow.ignition : null;
  const separation = running ? (boardRow?.separation ?? null) : null;

  /*
   * The route watch, from the same tracking read — said here only when it
   * matters (off the road, or a detour allowed), with the switch that lets
   * the driver carry on without the alarms.
   */
  const deviation = running ? deviationOf(tracking) : null;
  const routeWatchShown =
    deviation !== null && deviation.hasRoute && deviationState(deviation) !== 'on';
  const [routeBusy, setRouteBusy] = useState(false);
  const refetchLiveRead = live.refetch;
  const setDetour = useCallback(
    async (allowed: boolean) => {
      setRouteBusy(true);
      try {
        await tripOpsService.setDeviation(tripId, allowed);
        refetchLiveRead();
      } catch (failure) {
        Alert.alert(
          'Could not change the route permission',
          failure instanceof Error ? failure.message : 'Try again.',
        );
      } finally {
        setRouteBusy(false);
      }
    },
    [tripId, refetchLiveRead],
  );
  const area = useAreaName(current ? { lat: current.latitude, lng: current.longitude } : null);

  /* ---------------------------------------------------------- the map */
  const markers = useMemo<FleetVehicle[]>(
    () =>
      current
        ? [
            signal === 'stale'
              ? {
                  // Gone quiet: grey at its last known spot, facing north, labelled.
                  id: 'lorry',
                  registration,
                  position: current,
                  tone: 'no_signal' as const,
                  heading: 0,
                  source: 'last-known' as const,
                  note: noSignalNote(fixAt),
                }
              : {
                  id: 'lorry',
                  registration,
                  position: current,
                  // The truck shows what the lorry is doing; "delivered" is the pill's.
                  tone: mapTone(tone, boardRow?.motion),
                  heading: boardRow?.heading ?? null,
                  source: source ?? null,
                },
          ]
        : [],
    [current, registration, tone, boardRow?.motion, boardRow?.heading, source, signal, fixAt],
  );
  const lines = useMemo(
    () => (road ? [{ id: 'road', coordinates: road, color: LINE_COLOURS.toComplete }] : []),
    [road],
  );
  /*
   * The trip's line in its two colours — the planned road completed up to the
   * lorry, to complete on to the drop — all completed once it is handed over.
   */
  const finished = Boolean(deliveredAt) || dist.stage === 'delivered';
  const twoTone = useMemo(
    () => twoToneLine({ route: routeSplit, running: !finished }),
    [routeSplit, finished],
  );
  const pins = useMemo<MapPin[]>(() => {
    const list: MapPin[] = [];
    if (pickup) {
      list.push({ id: 'pickup', position: pickup, kind: 'pickup' });
    }
    if (drop) {
      list.push({ id: 'drop', position: drop, kind: 'drop' });
    }
    // Numbered as the halt list below numbers them; a tap spells out the place.
    const numbers = stopNumbers(halts, halt => halt.startedAt);
    halts.forEach((halt, index) => {
      list.push({
        id: `halt:${halt.startedAt}`,
        position: { latitude: halt.lat, longitude: halt.lng },
        kind: halt.ongoing ? 'stopLive' : 'stop',
        number: numbers[index],
        label: stopLabel(halt),
      });
    });
    // The driver rides in the cab, so their avatar sits beside the lorry.
    if (current && driverName !== '—') {
      list.push({ id: 'driver', position: current, kind: 'driver', label: initialsOf(driverName) });
    }
    return list;
  }, [pickup, drop, current, halts, driverName]);

  const journey = useMemo(
    () => [pickup, drop, current].filter((p): p is LatLng => Boolean(p)),
    [pickup, drop, current],
  );
  // Framed once the trip is known, and again only if its shape changes.
  const fitKey = record
    ? `trip:${tripId}:${pickup ? 'p' : ''}${drop ? 'd' : ''}${current ? 'c' : ''}`
    : null;

  /* Follow: keep the lorry centred as each new fix arrives. */
  const [following, setFollowing] = useState(false);
  // `current` is rebuilt only when the lorry moves, so this runs per new fix.
  useEffect(() => {
    if (following && current) {
      mapRef.current?.focusOn(current);
    }
  }, [following, current]);

  /* ---------------------------------------------------------- layout */
  const [snap, setSnap] = useState<SheetSnap>('peek');
  const [topBottom, setTopBottom] = useState(insets.top + s(70));
  const [headerHeight, setHeaderHeight] = useState(s(96));
  const layout = useMemo(
    () =>
      trackingLayout({
        windowHeight,
        topChromeBottom: topBottom,
        headerHeight,
        handleHeight: SHEET_HANDLE,
        bottomInset: insets.bottom,
        cardHeight: 0,
        spacing: SPACING,
        minMap: 0,
      }),
    [windowHeight, topBottom, headerHeight, insets.bottom],
  );
  const mapInsets = useMemo(
    () => ({
      top: Math.round(topBottom + s(4)),
      right: CONTROLS_WIDTH,
      bottom: Math.round(layout.peek + s(4)),
      left: s(4),
    }),
    [topBottom, layout.peek],
  );

  /* The whole trip so far, played back — once there is a road behind it. */
  const canReplay = Boolean(record?.startedAt) || status === 'IN_TRANSIT' || status === 'DELIVERED';
  const openReplay = useCallback(
    () =>
      navigation.navigate('TripReplay', {
        tripId: String(record?.id ?? tripId),
        reference: reference !== '—' ? reference : undefined,
      }),
    [navigation, tripId, record?.id, reference],
  );

  const [mapType, setMapType] = useState<'standard' | 'hybrid'>('standard');
  const [traffic, setTraffic] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);

  const controls: MapControl[] = [
    {
      key: 'fit',
      icon: 'maximize-2',
      label: 'Show the whole journey',
      onPress: () => {
        setFollowing(false);
        mapRef.current?.fitTo(journey);
      },
    },
    {
      key: 'follow',
      icon: 'locate-fixed',
      label: following ? 'Stop following the lorry' : 'Follow the lorry',
      active: following,
      onPress: () => {
        const next = !following && Boolean(current);
        setFollowing(next);
        if (next && current) {
          mapRef.current?.focusOn(current, true);
        }
      },
    },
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
    // Straight to the replay, without opening the sheet.
    ...(canReplay
      ? [
          {
            key: 'replay',
            icon: 'history' as const,
            label: 'Replay the whole trip',
            onPress: openReplay,
          },
        ]
      : []),
  ];
  const controlsTop = topBottom + SPACING;
  const controlsBottom = windowHeight - layout[snap] - SPACING;

  /* Android back: the legend, then an expanded sheet, then leave. */
  const onBack = useRef<() => boolean>(() => false);
  onBack.current = () => {
    if (legendOpen) {
      setLegendOpen(false);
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

  /* ---------------------------------------------------------- actions */
  const call = useCallback(() => {
    if (driverMobile) {
      Linking.openURL(`tel:${driverMobile}`).catch(() => undefined);
    }
  }, [driverMobile]);

  /**
   * Shares this trip, not a fixed sentence — it once read another
   * consignment's reference and plate whatever was on screen.
   */
  const share = useCallback(() => {
    // Both ends or neither — a booking missing one shared "undefined → Vizag".
    const where =
      booking?.pickupPlace && booking?.dropPlace
        ? `${booking.pickupPlace} → ${booking.dropPlace}`
        : '';
    Share.share({
      message: [
        `SMT trip ${reference}`,
        registration !== '—' ? `— ${registration}` : '',
        where ? `· ${where}` : '',
        dist.plannedKm !== null ? `· ${kmProgress(dist)}` : '',
        dist.etaAt ? `· ${formatEta(dist.etaAt)}` : '',
      ]
        .filter(Boolean)
        .join(' '),
    }).catch(() => undefined);
  }, [booking, dist, reference, registration]);

  const openTimeline = useCallback(
    () => navigation.navigate('TripTimeline', { tripId }),
    [navigation, tripId],
  );

  const vehicleLine = [record?.vehicle?.type, record?.vehicle?.model].filter(Boolean).join(' · ');
  const facts = quiet
    ? [noSignalSince(fixAt), signal === 'stale' ? feedName(source) : null]
        .filter(Boolean)
        .join(' · ')
    : [
        source ? SOURCE_META[source].via : null,
        speed !== null ? `${speed} km/h` : null,
        ignition === null ? null : ignition ? 'Ignition on' : 'Ignition off',
        ageSeconds === null ? null : `updated ${describeAge(ageSeconds)}`,
      ]
        .filter(Boolean)
        .join(' · ');

  /* When it should reach the drop — only while it is still on the way there. */
  const arrival = running ? arrivalLabel(dist) : null;

  /* The strip's right-hand line: how fresh the fix is, or why there is none. */
  const freshness = deliveredAt
    ? `Tracking stopped · delivered ${clockTime(deliveredAt)}`
    : !running
      ? 'Tracking ended'
      : ageSeconds === null
        ? 'No position yet'
        : quiet
          ? noSignalSince(fixAt)
          : `Updated ${describeAge(ageSeconds)}`;

  return (
    <Screen backgroundColor={palette.screenBg} statusBarStyle="dark-content">
      <FleetMap
        ref={mapRef}
        vehicles={markers}
        lines={lines}
        twoTone={twoTone}
        pins={pins}
        insets={mapInsets}
        mapType={mapType}
        showsTraffic={traffic}
        fitKey={fitKey}
        fitCoordinates={journey}
        onMapPress={() => setLegendOpen(false)}
        onUserGesture={() => {
          if (following) {
            setFollowing(false);
          }
        }}
        style={StyleSheet.absoluteFill}
      />

      <MapControls
        top={controlsTop}
        available={controlsBottom - controlsTop}
        controls={controls}
        legendOpen={legendOpen}
        legend={TRIP_LEGEND}
      />

      <BottomSheet
        snap={snap}
        onSnapChange={setSnap}
        heights={layout}
        onHeaderLayout={height => setHeaderHeight(Math.round(height))}
        bottomInset={insets.bottom}
        refreshing={refreshing}
        onRefresh={refresh}
        accessibilityLabel="Trip details"
        header={
          <View style={styles.strip}>
            <View style={styles.stripHead}>
              <StatusPill label={pill.label} kind={pill.kind} />
              <Text
                style={[styles.fresh, deliveredAt ? styles.freshDone : null]}
                numberOfLines={1}
              >
                {freshness}
              </Text>
            </View>
            <View style={styles.stats}>
              {[
                { label: 'KM DONE', value: formatKm(dist.coveredKm, { unit: false }) },
                { label: 'KM TOTAL', value: formatPlanned(dist, false) },
                { label: 'KM LEFT', value: formatRemaining(dist, false) },
              ].map((stat, index) => (
                <View
                  key={stat.label}
                  style={[styles.stat, index > 0 ? styles.statRule : null]}
                  accessible
                  accessibilityLabel={`${stat.value} ${stat.label.toLowerCase()}`}
                >
                  <Text style={styles.statValue}>{stat.value}</Text>
                  <Text style={styles.statLabel}>{stat.label}</Text>
                </View>
              ))}
            </View>
            {arrival ? (
              <View style={styles.etaRow}>
                <Icon name="clock" size={11} color={palette.goldText} />
                <Text style={styles.etaText} numberOfLines={1}>
                  {arrival}
                </Text>
              </View>
            ) : null}
            {/* What the driver's phone has actually sent — while the trip runs. */}
            {running ? (
              <LiveSignalLine
                driverId={signalDriverId}
                tripId={String(record?.id ?? tripId)}
                style={styles.signalLine}
              />
            ) : null}
          </View>
        }
      >
        {/*
          Loading, failure and not-found — the map above still shows whatever
          the tracking read placed. Only while there is no trip on screen: the
          record is re-read every 30 s while the trip runs, and one failed
          re-read used to drop a full "Could not load trip" block over the
          trip it had already drawn.
        */}
        <ListState
          loading={trip.loading && !record}
          error={record ? null : trip.error}
          empty={!trip.loading && !trip.error && !record}
          what="trip"
          emptyIcon="truck"
          emptyHint="This trip could not be found."
          onRetry={refresh}
        />

        {record ? (
          <>
            <View style={styles.actions}>
              <CardAction icon="share-2" label="Share" onPress={share} />
              <CardAction
                icon="clipboard-list"
                label="Timeline"
                variant="gold"
                onPress={openTimeline}
                style={styles.actionSpacer}
              />
              <CardAction
                icon="truck"
                label="Vehicle"
                onPress={() => vehicleId && navigation.navigate('VehicleDetails', { vehicleId })}
                disabled={!vehicleId}
                style={styles.actionSpacer}
              />
            </View>
            {/* Its own row: a fourth button beside the three would clip every label. */}
            {canReplay ? (
              <View style={styles.actions}>
                <CardAction
                  icon="play"
                  label="Replay the whole trip"
                  variant="navy"
                  onPress={openReplay}
                />
                <CardAction
                  icon="history"
                  label="Route history"
                  onPress={() =>
                    navigation.navigate('RouteHistory', {
                      tripId: String(record?.id ?? tripId),
                      reference: reference !== '—' ? reference : undefined,
                    })
                  }
                  style={styles.actionSpacer}
                />
              </View>
            ) : null}

            {/*
              Handed over: the lorry is done and tracking has stopped. The trip
              stays open for the customer's confirmation and the office's
              approval — which is why this reads green, not as a stop.
            */}
            {deliveredAt ? (
              <View style={styles.delivered}>
                <Icon name="package-check" size={14} color={GREEN_TEXT} />
                <View style={styles.deliveredBody}>
                  <Text style={styles.deliveredTitle}>Delivered · awaiting completion</Text>
                  <Text style={styles.deliveredText}>
                    {`Handed over at ${clockTime(deliveredAt)}. Tracking has stopped; the trip closes once the customer confirms and the office approves.`}
                  </Text>
                </View>
              </View>
            ) : null}

            {separation ? (
              <SeparationBanner separation={separation} detailed style={styles.block} />
            ) : null}

            {routeWatchShown && deviation ? (
              <View style={styles.block}>
                <RouteWatchCard
                  deviation={deviation}
                  editable
                  busy={routeBusy}
                  onChange={setDetour}
                />
              </View>
            ) : null}

            {!routeSplit && (!pickup || !drop) ? (
              <View style={[styles.note, styles.block]}>
                <Icon name="map-pin" size={14} color={palette.slate400} />
                <Text style={styles.noteText}>
                  This booking has no pickup or drop coordinates, so the planned route cannot be
                  drawn.
                </Text>
              </View>
            ) : null}

            {/* Gone quiet: when it last reported and what to do — the trip page's words. */}
            {quiet && status === 'IN_TRANSIT' ? (
              <QuietNotice text={quietFeedLine(source, fixAt)} style={styles.block} />
            ) : null}

            <Text style={styles.section}>
              {signal === 'stale' && running ? 'LAST KNOWN LOCATION' : 'CURRENT LOCATION'}
            </Text>
            <Card padding={12} marginBottom={12}>
              <View style={styles.locRow}>
                <IconWell
                  icon="navigation"
                  size={30}
                  iconSize={14}
                  backgroundColor={palette.goldTint}
                  color={palette.gold}
                  borderRadius={radius.md}
                />
                <View style={styles.locBody}>
                  <Text style={styles.locName} numberOfLines={2}>
                    {!current
                      ? 'The lorry has not reported a position yet'
                      : area === undefined
                        ? 'Locating…'
                        : (area ??
                          `${current.latitude.toFixed(4)}, ${current.longitude.toFixed(4)}`)}
                  </Text>
                  {current ? (
                    <Text style={styles.locMeta}>
                      {`${current.latitude.toFixed(5)}, ${current.longitude.toFixed(5)}`}
                    </Text>
                  ) : null}
                  {facts ? (
                    <View style={styles.factRow}>
                      {source ? (
                        <View
                          style={[styles.sourceDot, { backgroundColor: SOURCE_META[source].color }]}
                        />
                      ) : null}
                      <Text style={styles.factText}>{facts}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Card>

            <Text style={styles.section}>TRIP PROGRESS</Text>
            <Card padding={12} marginBottom={12}>
              <View style={styles.progHead}>
                <View style={styles.progCol}>
                  <Text style={styles.progLabel} numberOfLines={1}>
                    {(booking?.pickupPlace ?? '—').toUpperCase()}
                  </Text>
                  <Text style={styles.progValue} numberOfLines={1}>
                    {record.startedAt ? `${clockTime(record.startedAt)} · Started` : 'Not started'}
                  </Text>
                </View>
                <Icon name="arrow-right" size={13} color={palette.slate400} />
                <View style={[styles.progCol, styles.progRight]}>
                  <Text style={styles.progLabel} numberOfLines={1}>
                    {(booking?.dropPlace ?? '—').toUpperCase()}
                  </Text>
                  <Text style={styles.progValue} numberOfLines={1}>
                    {deliveredAt
                      ? `${clockTime(deliveredAt)} · Delivered`
                      : dist.stage === 'arriving'
                        ? 'Arriving'
                        : dist.remainingKm === null
                          ? '—'
                          : `${formatRemaining(dist)} to go`}
                  </Text>
                </View>
              </View>
              <ProgressTrack progress={dist.percent / 100} done={Boolean(deliveredAt)} />
              <View style={styles.progFoot}>
                <Text style={styles.progCovered}>{`${formatKm(dist.coveredKm)} covered`}</Text>
                <Text style={styles.progLeft}>
                  {dist.plannedKm === null
                    ? 'No planned distance'
                    : `${formatRemaining(dist)} left · ${dist.percent}% done`}
                </Text>
              </View>
            </Card>

            <Text style={styles.section}>DRIVER &amp; VEHICLE</Text>
            <Card padding={12} marginBottom={12}>
              <View style={styles.personRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{initialsOf(driverName)}</Text>
                </View>
                <View style={styles.personBody}>
                  <Text style={styles.personName} numberOfLines={1}>
                    {driverName}
                  </Text>
                  <Text style={styles.personMeta} numberOfLines={1}>
                    {driverMobile || 'No number on file'}
                  </Text>
                </View>
                <Pressable
                  onPress={call}
                  disabled={!driverMobile}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${driverName}`}
                  style={({ pressed }) => [
                    styles.callBtn,
                    pressed ? styles.pressed : null,
                    !driverMobile ? styles.callDisabled : null,
                  ]}
                >
                  <Icon name="phone" size={14} color={palette.navy} />
                </Pressable>
              </View>
              <View style={styles.divider} />
              <View style={styles.personRow}>
                <IconWell
                  icon="truck"
                  size={30}
                  iconSize={14}
                  backgroundColor={palette.navyTint}
                  color={palette.navy}
                  borderRadius={radius.md}
                />
                <View style={styles.personBody}>
                  <Text style={styles.plate} numberOfLines={1}>
                    {registration}
                  </Text>
                  <Text style={styles.personMeta} numberOfLines={1}>
                    {vehicleLine || '—'}
                  </Text>
                </View>
              </View>
            </Card>

            {/* Where the lorry stopped, with the driver's reason, place and
                photos, and the total time stopped. Self-hides when none. */}
            <HaltUpdates halts={halts} />
          </>
        ) : null}
      </BottomSheet>

      <TopBar
        top={insets.top + s(8)}
        title="Track Live"
        // What is known so far — it read "#— · —" until the trip had loaded.
        subtitle={
          [reference !== '—' ? `#${reference}` : null, registration !== '—' ? registration : null]
            .filter(Boolean)
            .join(' · ') || (trip.loading ? 'Loading…' : '—')
        }
        live={liveState}
        onBack={navigation.goBack}
        onBottom={bottom => setTopBottom(Math.round(bottom))}
      >
        {/* Floated with the bar, so the map and controls keep clear of it. */}
        {routeSplit ? <RouteLegend distance={dist} style={styles.routeLegend} /> : null}
      </TopBar>
    </Screen>
  );
};

const styles = StyleSheet.create({
  signalLine: { marginTop: s(6) },
  pressed: { opacity: 0.8 },
  routeLegend: { marginHorizontal: s(12) },

  /* ---------------------------------------------------------- peek strip */
  strip: { paddingHorizontal: s(14), paddingBottom: s(12) },
  stripHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fresh: {
    ...font(9, '700', { color: palette.slate500 }),
    flexShrink: 1,
    marginLeft: s(10),
    textAlign: 'right',
  },
  freshDone: { color: GREEN_TEXT },
  stats: {
    flexDirection: 'row',
    marginTop: s(10),
    paddingVertical: s(8),
    borderRadius: radius.lg,
    backgroundColor: palette.screenBg,
  },
  stat: { flex: 1, alignItems: 'center' },
  statRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: palette.gray200 },
  statValue: font(15, '800', { color: palette.navy, lineHeight: 1.1 }),
  statLabel: {
    ...font(7.5, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(3),
  },
  etaRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(8) },
  etaText: {
    ...font(10, '800', { color: palette.goldText }),
    flexShrink: 1,
    marginLeft: s(6),
  },

  /* ---------------------------------------------------------- body */
  actions: { flexDirection: 'row', marginBottom: s(12) },
  actionSpacer: { marginLeft: s(7) },
  block: { marginBottom: s(12) },
  delivered: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(12),
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: PILL_STYLE.delivered.bg,
  },
  deliveredBody: { flex: 1, marginLeft: s(8) },
  deliveredTitle: font(10.5, '800', { color: GREEN_TEXT }),
  deliveredText: {
    ...font(9.5, '600', { color: GREEN_TEXT, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(12),
    borderRadius: radius.lg,
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
  },
  noteText: {
    ...font(10, '600', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(10),
  },

  section: {
    ...font(9.5, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },

  locRow: { flexDirection: 'row', alignItems: 'flex-start' },
  locBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  locName: font(11, '800', { color: palette.navy, lineHeight: 1.3 }),
  locMeta: { ...font(9.5, '600', { color: palette.slate500 }), marginTop: s(3) },
  factRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(6) },
  sourceDot: { width: s(7), height: s(7), borderRadius: radius.full, marginRight: s(6) },
  factText: { ...font(9.5, '700', { color: palette.slate700, lineHeight: 1.35 }), flex: 1 },

  progHead: { flexDirection: 'row', alignItems: 'center' },
  // Each end gets an equal half and can shrink, so a long place name truncates
  // inside its own column instead of running into the other one.
  progCol: { flex: 1, minWidth: 0, marginRight: s(8) },
  progRight: { alignItems: 'flex-end', marginRight: 0, marginLeft: s(8) },
  progLabel: font(8.5, '800', { color: palette.slate500, letterSpacing: 0.5 }),
  progValue: { ...font(10.5, '800', { color: palette.navy }), marginTop: s(2) },
  progFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: s(8) },
  progCovered: font(9.5, '800', { color: palette.goldText }),
  progLeft: font(9.5, '800', { color: palette.slate500 }),

  personRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: s(36),
    height: s(36),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: font(12, '800', { color: palette.navy }),
  personBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  personName: font(11.5, '800', { color: palette.navy }),
  personMeta: { ...font(9.5, '600', { color: palette.slate500 }), marginTop: s(2) },
  plate: font(11.5, '800', { color: palette.navy, letterSpacing: 0.5 }),
  callBtn: {
    width: s(34),
    height: s(34),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** A driver with no number on file: the button stays, visibly inert. */
  callDisabled: { opacity: 0.4 },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.divider,
    marginVertical: s(10),
  },
});
