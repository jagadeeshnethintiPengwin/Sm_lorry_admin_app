import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  ScrollView,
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

import { Button, Icon, Screen } from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { tripService } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import {
  advance,
  boundsOf,
  buildTrack,
  defaultSpeed,
  distanceSoFar,
  headLine,
  istDateTime,
  marksOf,
  moveClock,
  playedBody,
  positionAt,
  readReplay,
  remainingFrom,
  speedOf,
  stillIntervals,
  stopAt,
  summaryChips,
  timeAt,
  type ReplayClock,
  type ReplaySpeedKey,
  type ReplayStop,
} from '@utils/replay';

import { ReplayMap, type ReplayMapHandle } from './replay/ReplayMap';
import { ReplayPanel } from './replay/ReplayPanel';
import { TopBar } from './tracking/TopBar';
import { RoundButton } from './tracking/ui';

/**
 * Trip Replay — the whole trip played back on the map.
 *
 *   the planned road faint underneath · the driven line, dark blue up to the
 *   lorry and yellow still to come · the lorry moving by the clock, turned
 *   the way it drives, parked across every standstill · P / D, an amber pin
 *   at every stop with its minutes, an H at every halt · a floating bar with
 *   the trip and its summary chips · the controls at the foot: the moment
 *   (IST), speed, distance so far, GPS or phone; a scrubber over the whole
 *   trip; play / pause and five speeds; Skip stops, Follow lorry and the
 *   stops list (tap one to jump there).
 *
 * The data is `GET /trips/:id/replay`, read through `readReplay`; everything
 * about time and position is the pure logic in `utils/replay`. The clock
 * ticks about thirteen times a second, and each tick changes only the lorry
 * and the short played head of the line — the long pieces are cut again a
 * couple of times a second (see `moveClock`).
 */

/** How often the clock ticks while playing (≈ 13 updates a second). */
const TICK_MS = 75;
/** A long frame (the app backgrounded, a GC pause) moves the clock no further than this. */
const MAX_FRAME_MS = 250;
/** While following, re-centre on the lorry at most this often. */
const FOLLOW_MS = 600;
/** A scrub drags the map along at most this often. */
const SCRUB_MS = 60;
const SPACING = s(10);
const CONTROL = 40;

export const TripReplayScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'TripReplay'>>();
  const { tripId, reference: givenReference } = route.params;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const isFocused = useIsFocused();
  const mapRef = useRef<ReplayMapHandle | null>(null);

  /* ------------------------------------------------------------ the data */
  const { data, loading, refreshing, error, refetch } = useApi(
    () => tripService.replay(tripId),
    [tripId],
  );
  const replay = useMemo(() => readReplay(data), [data]);
  const track = useMemo(
    () => (replay ? buildTrack(replay.points, replay.window) : null),
    [replay],
  );
  const hasTrack = (track?.points.length ?? 0) >= 2;
  /** Started, not handed over — its track is still growing. */
  const replayIsLive = Boolean(
    replay?.trip.startedAt && !replay.trip.deliveredAt && replay.trip.status === 'IN_TRANSIT',
  );
  const stops = useMemo<ReplayStop[]>(() => replay?.stops ?? [], [replay]);
  const intervals = useMemo(
    () => (track ? stillIntervals(track, stops) : []),
    [track, stops],
  );
  const marks = useMemo(
    () => (track ? marksOf(stops, track.start, track.end) : []),
    [track, stops],
  );
  const chips = useMemo(() => summaryChips(replay?.summary ?? null), [replay]);
  const fitCoordinates = useMemo(
    () =>
      boundsOf([
        ...(track?.coords ?? []),
        ...(replay?.planned ?? []),
        replay?.pickup,
        replay?.drop,
      ]),
    [track, replay],
  );

  /* ------------------------------------------------------------ the clock */
  const [clock, setClock] = useState<ReplayClock | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speedKey, setSpeedKey] = useState<ReplaySpeedKey | null>(null);
  const [skipStops, setSkipStops] = useState(false);
  const [following, setFollowing] = useState(false);
  const [stopsOpen, setStopsOpen] = useState(false);
  const [mapType, setMapType] = useState<'standard' | 'hybrid'>('standard');

  // Start at the beginning once the track is in; a re-read (on focus) keeps
  // the moment, held inside the new window.
  useEffect(() => {
    if (!track) {
      return;
    }
    setClock(prev =>
      prev
        ? moveClock(prev, track, prev.t, Date.now(), true)
        : moveClock(null, track, track.start, Date.now(), true),
    );
  }, [track]);

  const speed: ReplaySpeedKey =
    speedKey ?? (track ? defaultSpeed(track.end - track.start) : '5m');

  useEffect(() => {
    if (!playing || !track) {
      return;
    }
    const perSecond = speedOf(speed);
    const skip = skipStops ? intervals : null;
    let last = Date.now();
    const timer = setInterval(() => {
      const stamp = Date.now();
      const frame = Math.min(MAX_FRAME_MS, stamp - last);
      last = stamp;
      setClock(prev => {
        const from = prev?.t ?? track.start;
        return moveClock(prev, track, advance(from, (frame * perSecond) / 1000, skip), stamp);
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, track, speed, skipStops, intervals]);

  // At the end it stops, with the whole line played.
  const now = clock?.t ?? track?.start ?? 0;
  const atEnd = Boolean(track) && now >= (track?.end ?? 0);
  useEffect(() => {
    if (playing && atEnd && track) {
      setPlaying(false);
      setClock(prev => moveClock(prev, track, track.end, Date.now(), true));
    }
  }, [playing, atEnd, track]);

  // Leaving the screen pauses it.
  useEffect(() => {
    if (!isFocused && playing) {
      setPlaying(false);
    }
  }, [isFocused, playing]);

  const settle = useCallback(
    (t?: number) => {
      if (track) {
        setClock(prev => moveClock(prev, track, t ?? prev?.t ?? track.start, Date.now(), true));
      }
    },
    [track],
  );

  const togglePlay = useCallback(() => {
    if (!track || !hasTrack) {
      return;
    }
    if (playing) {
      setPlaying(false);
      settle();
      return;
    }
    if (atEnd) {
      settle(track.start);
    }
    setPlaying(true);
  }, [track, hasTrack, playing, atEnd, settle]);

  /* ------------------------------------------------------------ scrubbing */
  const wasPlaying = useRef(false);
  const lastScrub = useRef(0);
  const onScrubStart = useCallback(() => {
    wasPlaying.current = playing;
    setPlaying(false);
  }, [playing]);
  const onScrub = useCallback(
    (fraction: number) => {
      const stamp = Date.now();
      if (!track || stamp - lastScrub.current < SCRUB_MS) {
        return;
      }
      lastScrub.current = stamp;
      setClock(prev => moveClock(prev, track, timeAt(fraction, track.start, track.end), stamp));
    },
    [track],
  );
  const onScrubEnd = useCallback(
    (fraction: number) => {
      if (!track) {
        return;
      }
      lastScrub.current = 0;
      settle(timeAt(fraction, track.start, track.end));
      if (wasPlaying.current) {
        wasPlaying.current = false;
        setPlaying(true);
      }
    },
    [track, settle],
  );

  /* ------------------------------------------------------------ where it is */
  const position = useMemo(() => (track ? positionAt(track, now) : null), [track, now]);
  const index = position?.index ?? 0;
  const body = Math.min(clock?.body ?? 0, index);
  const coords = track?.coords;
  // The long pieces change only when the body is cut again; the head every tick.
  const played = useMemo(() => (coords ? playedBody(coords, body) : []), [coords, body]);
  const remaining = useMemo(() => (coords ? remainingFrom(coords, body) : []), [coords, body]);
  const lat = position?.latitude;
  const lng = position?.longitude;
  const head = useMemo(
    () =>
      coords && lat !== undefined && lng !== undefined
        ? headLine(coords, body, index, { latitude: lat, longitude: lng })
        : [],
    [coords, body, index, lat, lng],
  );
  const lorry = useMemo(
    () =>
      hasTrack && lat !== undefined && lng !== undefined
        ? {
            position: { latitude: lat, longitude: lng },
            heading: position?.heading ?? 0,
            moving: position?.phase === 'moving',
          }
        : null,
    [hasTrack, lat, lng, position?.heading, position?.phase],
  );
  const inStop = useMemo(() => stopAt(stops, now), [stops, now]);
  const { soFarKm, totalKm } = useMemo(
    () =>
      track
        ? distanceSoFar(track, position, replay?.summary?.distanceKm)
        : { soFarKm: 0, totalKm: 0 },
    [track, position, replay],
  );

  /* ------------------------------------------------------------ following */
  const lastFollow = useRef(0);
  useEffect(() => {
    if (!following || lat === undefined || lng === undefined) {
      return;
    }
    const stamp = Date.now();
    if (stamp - lastFollow.current < FOLLOW_MS) {
      return;
    }
    lastFollow.current = stamp;
    mapRef.current?.follow({ latitude: lat, longitude: lng });
  }, [following, lat, lng]);

  const toggleFollow = useCallback(() => {
    const next = !following;
    setFollowing(next);
    // Turning it on zooms in on the lorry; the effect above keeps it there.
    if (next && lat !== undefined && lng !== undefined) {
      lastFollow.current = Date.now();
      mapRef.current?.focus({ latitude: lat, longitude: lng }, true);
    }
  }, [following, lat, lng]);

  // Dragging or pinching the map hands the camera back to the office.
  const stopFollowing = useCallback(() => setFollowing(false), []);

  const jumpToStop = useCallback(
    (stop: ReplayStop) => {
      setPlaying(false);
      settle(stop.from);
      mapRef.current?.focus({ latitude: stop.lat, longitude: stop.lng }, true);
    },
    [settle],
  );

  const toggleSkip = useCallback(() => setSkipStops(on => !on), []);
  const toggleStops = useCallback(() => setStopsOpen(open => !open), []);
  const fitAll = useCallback(() => {
    setFollowing(false);
    mapRef.current?.fit();
  }, []);
  const toggleMapType = useCallback(
    () => setMapType(type => (type === 'standard' ? 'hybrid' : 'standard')),
    [],
  );

  /* Android back: the stops list first, then leave. */
  const onBack = useRef<() => boolean>(() => false);
  onBack.current = () => {
    if (stopsOpen) {
      setStopsOpen(false);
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

  /* ------------------------------------------------------------ layout */
  const [topBottom, setTopBottom] = useState(insets.top + s(96));
  const [panelHeight, setPanelHeight] = useState(s(230));
  const showPanel = hasTrack && Boolean(track);
  const mapInsets = useMemo(
    () => ({
      top: Math.round(topBottom + s(4)),
      right: s(12) + s(CONTROL) + s(8),
      bottom: Math.round((showPanel ? panelHeight : insets.bottom) + s(4)),
      left: s(4),
    }),
    [topBottom, panelHeight, showPanel, insets.bottom],
  );

  const onTopBottom = useCallback((bottom: number) => setTopBottom(Math.round(bottom)), []);
  // Built once per replay, so the (memoised) top bar is not redrawn every tick.
  const chipRow = useMemo(
    () =>
      chips.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {chips.map((chip, i) => (
            <View
              key={chip.key}
              style={[styles.chip, i > 0 ? styles.chipSpaced : null]}
              accessible
              accessibilityLabel={`${chip.label} ${chip.value}`}
            >
              <Text style={styles.chipLabel}>{chip.label.toUpperCase()}</Text>
              <Text style={styles.chipValue}>{chip.value}</Text>
            </View>
          ))}
        </ScrollView>
      ) : null,
    [chips],
  );

  const reference = replay?.trip.reference || givenReference || '';
  const subtitle = [
    reference ? `#${reference}` : null,
    replay?.trip.vehicle ?? null,
    replay?.trip.driver ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  /* What stands in for the replay when there is nothing to play. */
  let notice: { icon: 'clock' | 'alert-circle' | 'route'; title: string; text: string } | null =
    null;
  if (!replay && error) {
    notice = { icon: 'alert-circle', title: 'Could not load the replay', text: error };
  } else if (!replay && data !== null && !loading) {
    notice = {
      icon: 'alert-circle',
      title: 'Could not read the replay',
      text: 'The server answered with something this app does not understand. Try again in a moment.',
    };
  } else if (replay && !hasTrack) {
    notice = !replay.trip.startedAt
      ? {
          icon: 'clock',
          title: 'Nothing to replay yet',
          text: 'This trip has not started. The replay shows the road the lorry drove once it is on its way.',
        }
      : {
          icon: 'route',
          title: 'No route recorded for this trip',
          text: `No GPS readings were stored between ${istDateTime(replay.window.from)} and ${istDateTime(
            replay.window.to,
          )}. The replay draws the path from the lorry's GPS box and the driver's phone.`,
        };
  }

  return (
    <Screen backgroundColor={palette.screenBg} statusBarStyle="dark-content">
      <ReplayMap
        ref={mapRef}
        planned={replay?.planned ?? EMPTY}
        path={coords ?? EMPTY}
        played={played}
        head={head}
        remaining={remaining}
        lorry={lorry}
        pickup={replay?.pickup ?? null}
        drop={replay?.drop ?? null}
        stops={stops}
        halts={replay?.halts ?? NO_HALTS}
        insets={mapInsets}
        mapType={mapType}
        fitCoordinates={fitCoordinates}
        onUserGesture={stopFollowing}
        onStopPress={jumpToStop}
      />

      {/* Fit the whole trip, and the satellite view. */}
      <View style={[styles.controls, { top: topBottom + SPACING }]} pointerEvents="box-none">
        <RoundButton
          icon="maximize-2"
          label="Show the whole trip"
          onPress={fitAll}
          size={CONTROL}
        />
        <RoundButton
          icon="layers"
          label={mapType === 'standard' ? 'Switch to satellite view' : 'Switch to map view'}
          active={mapType !== 'standard'}
          onPress={toggleMapType}
          size={CONTROL}
          style={styles.controlSpaced}
        />
        {/*
          A trip still on the road keeps adding to its track. The web panel's
          Refresh loads what was recorded since the replay opened — without
          it the office had to leave and come back to see the last hour.
        */}
        {replayIsLive ? (
          <RoundButton
            icon="refresh-cw"
            label="Load the positions recorded since"
            active={refreshing}
            onPress={refetch}
            size={CONTROL}
            style={styles.controlSpaced}
          />
        ) : null}
      </View>

      {showPanel && track ? (
        <ReplayPanel
          now={now}
          start={track.start}
          end={track.end}
          position={position}
          soFarKm={soFarKm}
          totalKm={totalKm}
          inStop={inStop}
          playing={playing}
          onTogglePlay={togglePlay}
          speed={speed}
          onSpeed={setSpeedKey}
          skipStops={skipStops}
          onToggleSkip={toggleSkip}
          following={following}
          onToggleFollow={toggleFollow}
          marks={marks}
          onScrubStart={onScrubStart}
          onScrub={onScrub}
          onScrubEnd={onScrubEnd}
          stops={stops}
          stopsOpen={stopsOpen}
          onToggleStops={toggleStops}
          onJumpToStop={jumpToStop}
          stopsMaxHeight={Math.max(s(120), Math.round(windowHeight * 0.26))}
          bottomInset={insets.bottom}
          onHeight={setPanelHeight}
        />
      ) : null}

      {loading && !replay ? (
        <View style={[styles.notice, { top: topBottom + s(60) }]}>
          <ActivityIndicator size="small" color={palette.navy} />
          <Text style={styles.noticeTitle}>Loading the trip’s route…</Text>
        </View>
      ) : notice ? (
        <View style={[styles.notice, { top: topBottom + s(60) }]}>
          <View style={styles.noticeIcon}>
            <Icon name={notice.icon} size={18} color={palette.navy} />
          </View>
          <Text style={styles.noticeTitle}>{notice.title}</Text>
          <Text style={styles.noticeText}>{notice.text}</Text>
          {!replay ? (
            <Button
              label="Try again"
              variant="outline"
              icon="refresh-cw"
              iconSize={13}
              padding={8}
              fontSize={11}
              gap={6}
              borderColor={palette.border}
              onPress={refetch}
              style={styles.noticeRetry}
            />
          ) : null}
        </View>
      ) : null}

      <TopBar
        top={insets.top + s(8)}
        title="Trip replay"
        subtitle={subtitle || 'Loading…'}
        live="replay"
        onBack={navigation.goBack}
        onBottom={onTopBottom}
      >
        {chipRow}
      </TopBar>
    </Screen>
  );
};

const EMPTY: never[] = [];
const NO_HALTS: never[] = [];

const styles = StyleSheet.create({
  controls: { position: 'absolute', right: s(12) },
  controlSpaced: { marginTop: s(8) },

  chips: { paddingHorizontal: s(12) },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(26),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },
  chipSpaced: { marginLeft: s(6) },
  chipLabel: {
    ...font(7.5, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginRight: s(5),
  },
  chipValue: font(9.5, '800', { color: palette.navy }),

  notice: {
    position: 'absolute',
    left: s(24),
    right: s(24),
    alignItems: 'center',
    paddingVertical: s(16),
    paddingHorizontal: s(16),
    borderRadius: radius.xl,
    backgroundColor: palette.white,
    ...shadows.elevatedCard,
  },
  noticeIcon: {
    width: s(40),
    height: s(40),
    borderRadius: radius.full,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeTitle: {
    ...font(12, '800', { color: palette.navy }),
    marginTop: s(8),
    textAlign: 'center',
  },
  noticeText: {
    ...font(9.5, '600', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(4),
    textAlign: 'center',
  },
  noticeRetry: { marginTop: s(12), alignSelf: 'stretch' },
});
