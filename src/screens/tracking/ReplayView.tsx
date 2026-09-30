import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapLine } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import { MOTION_TEXT, motionTone, speedSuffix, type Motion, type PillKind } from '@utils/liveFleet';
import { formatKm } from '@utils/distance';

import { pointTimes, positionAtTimes, replayColours } from './helpers';
import { shareReplayCsv, shareReplayExcel } from './replayExport';
import { ReplayLorrySheet, ReplayRangeSheet } from './ReplaySheets';
import {
  DEFAULT_WINDOW,
  REPLAY_PRESETS,
  clockLabel,
  customDraft,
  customWindow,
  defaultSpeed,
  isLive,
  playTime,
  rangeLabel,
  refreshInterval,
  replayFileTag,
  shortRangeLabel,
  speedOptions,
  trailsParams,
  windowKey,
  windowTitle,
  type ReplayPresetKey,
  type ReplayWindow,
} from './replayWindows';
import { Scrubber } from './Scrubber';
import { trackingApi } from './trackingApi';
import type { TrailPoint, TrailsResponse, VehicleTrail } from './types';
import { ChipRow, RoundButton, StatusPill, floating, type ChipSpec } from './ui';
import type { TrackingContext, TrackingViewModel } from './viewModel';

/**
 * Live Tracking → Replay: every GPS unit's recorded path over a window — the
 * last hour up to the last seven days, today, yesterday, or any range the
 * office picks — replayed on the map. Each lorry's marker travels its own
 * trail, one colour per lorry; positions between readings are interpolated so
 * a lorry glides rather than jumps minute to minute. One lorry can be replayed
 * alone. The web panel's `FleetReplay`, with the same windows, speeds and
 * download.
 */

/** How often the replay clock ticks on screen. */
const TICK_MS = 150;
/** While following a lorry, re-centre at most this often. */
const FOLLOW_MS = 900;

type Position = { lat: number; lng: number; point: TrailPoint } | null;

/** What was read for a window, and when. */
type Loaded = { key: string; data: TrailsResponse | null; at: number };

/** The sheet open over the map, if any. */
type SheetState =
  | { kind: 'range'; openedAt: number; from: number; to: number }
  | { kind: 'lorry' }
  | null;

export function useReplayView(ctx: TrackingContext): TrackingViewModel {
  const { active, mapRef } = ctx;

  const [win, setWin] = useState<ReplayWindow>(DEFAULT_WINDOW);
  /** One lorry to replay alone; null for the whole fleet. */
  const [plate, setPlate] = useState<string | null>(null);
  const key = windowKey(win, plate);
  const [state, setState] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [playing, setPlaying] = useState(false);
  /** A speed the office picked, for the window it was picked in. */
  const [speedChoice, setSpeedChoice] = useState<{ key: string; speed: number } | null>(null);
  /** The replay clock, in epoch ms; null means the end of the window. */
  const [cursor, setCursor] = useState<number | null>(null);
  const [focusPlate, setFocusPlate] = useState<string | null>(null);
  /** Re-centre on the focused lorry as it moves — until the office drags the map. */
  const [following, setFollowing] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'excel' | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [fleetPlates, setFleetPlates] = useState<string[]>([]);

  /*
   * The window last asked for. A slow answer for a window the office has
   * already left must not land over the one now on show.
   */
  const wanted = useRef(key);
  wanted.current = key;
  /** The window whose trails are on show — a fixed range is read only once. */
  const loadedKey = useRef<string | null>(null);

  const load = useCallback(async (window: ReplayWindow, registration: string | null) => {
    const asked = windowKey(window, registration);
    try {
      const data = await trackingApi.trails(trailsParams(window, Date.now(), registration));
      if (wanted.current !== asked) {
        return;
      }
      loadedKey.current = asked;
      setState({ key: asked, data, at: Date.now() });
      setFailure(null);
    } catch (error) {
      if (wanted.current !== asked) {
        return;
      }
      // A failed refresh keeps the trails already on the map.
      setState(prev =>
        prev?.key === asked && prev.data ? prev : { key: asked, data: null, at: Date.now() },
      );
      setFailure((error as Error).message || 'Could not load the trails');
    }
  }, []);

  /*
   * Trails for the window, read when the view comes into use or the window
   * (or lorry) changes — and not while playing, so the path under a moving
   * marker never changes mid-replay. Read through refs, so scrubbing does not
   * re-read. Yesterday and a picked range cannot change, so once read they
   * are not read again on coming back to the view.
   */
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  useEffect(() => {
    if (!active || playingRef.current || cursorRef.current !== null) {
      return;
    }
    if (loadedKey.current === key && !isLive(win)) {
      return;
    }
    load(win, plate);
  }, [active, key, win, plate, load]);

  /*
   * A live window (the last N minutes, today) is kept fresh while it sits at
   * "now" — every minute, or every five for a window of days. Yesterday and a
   * picked range never refresh.
   */
  const atNow = cursor === null;
  useEffect(() => {
    const every = refreshInterval(win, Date.now());
    if (!active || playing || !atNow || every === null) {
      return;
    }
    const timer = setInterval(() => load(win, plate), every);
    return () => clearInterval(timer);
  }, [active, playing, atNow, win, plate, load]);

  /* Every unit on the account, for the lorry picker — read once. */
  const platesAsked = useRef(false);
  useEffect(() => {
    if (!active || platesAsked.current) {
      return;
    }
    platesAsked.current = true;
    trackingApi
      .trackers()
      .then(res => setFleetPlates(res.devices.map(d => d.registration)))
      .catch(() => {
        platesAsked.current = false;
      });
  }, [active]);

  const current = state?.key === key ? state : null;
  const data = current?.data ?? null;
  const loading = !current;
  const live = isLive(win);
  const start = data ? Date.parse(data.from) : 0;
  const end = data ? Date.parse(data.to) : 0;
  const span = end - start;
  const now = cursor ?? end;
  const speedKey = windowKey(win);
  const speed = speedChoice?.key === speedKey ? speedChoice.speed : defaultSpeed(span);

  // The replay clock. Leaving the view pauses it.
  useEffect(() => {
    if (!playing || !active || !data) {
      return;
    }
    const timer = setInterval(() => {
      const next = (cursorRef.current ?? start) + TICK_MS * speed;
      if (next >= end) {
        setPlaying(false);
        setCursor(null);
      } else {
        setCursor(next);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, active, data, speed, start, end]);
  useEffect(() => {
    if (!active && playing) {
      setPlaying(false);
    }
  }, [active, playing]);

  const vehicles = useMemo(() => data?.vehicles ?? [], [data]);
  const colours = useMemo(() => replayColours(vehicles), [vehicles]);
  /* Each reading's instant, parsed once per read — not on every tick. */
  const times = useMemo(
    () => new Map(vehicles.map(v => [v.registration, pointTimes(v.points)])),
    [vehicles],
  );
  const at = useMemo(
    () =>
      vehicles.map(v => ({
        v,
        pos: positionAtTimes(v.points, times.get(v.registration) ?? [], now) as Position,
      })),
    [vehicles, times, now],
  );

  const markers = useMemo<FleetVehicle[]>(
    () =>
      at
        .filter(x => x.pos)
        .map(({ v, pos }) => ({
          id: v.registration,
          registration: v.registration,
          position: { latitude: pos!.lat, longitude: pos!.lng },
          tone: motionTone(pos!.point.motion),
          source: 'tracker' as const,
          plateColor: colours.get(v.registration),
        })),
    [at, colours],
  );

  const lines = useMemo<MapLine[]>(
    () =>
      vehicles
        .filter(v => v.points.length > 1)
        .map(v => ({
          id: `${v.registration}:${key}`,
          coordinates: v.points.map(p => ({ latitude: p.lat, longitude: p.lng })),
          color: colours.get(v.registration) ?? palette.navy,
          width: 3,
        })),
    [vehicles, key, colours],
  );
  const allCoordinates = useMemo<LatLng[]>(
    () => lines.flatMap(line => line.coordinates),
    [lines],
  );

  /* Frame all the trails when the window, the lorry or the set of lorries changes. */
  const fitKey = useMemo(
    () =>
      !focusPlate && vehicles.length
        ? `replay:${key}:${vehicles.map(v => v.registration).join(',')}`
        : null,
    [focusPlate, vehicles, key],
  );

  /* The focused lorry, kept in view as the replay moves it. */
  const focused = at.find(x => x.v.registration === focusPlate)?.pos ?? null;
  const lastFollow = useRef(0);
  const focusLat = focused?.lat;
  const focusLng = focused?.lng;
  useEffect(() => {
    if (!following || !focusPlate || focusLat === undefined || focusLng === undefined) {
      return;
    }
    if (Date.now() - lastFollow.current < FOLLOW_MS) {
      return;
    }
    lastFollow.current = Date.now();
    mapRef.current?.focusOn({ latitude: focusLat, longitude: focusLng });
  }, [following, focusPlate, focusLat, focusLng, mapRef]);

  /* A second tap on the same lorry lets it go. */
  const focusOn = useCallback(
    (registration: string) => {
      lastFollow.current = 0;
      const next = focusPlate === registration ? null : registration;
      setFocusPlate(next);
      setFollowing(next !== null);
    },
    [focusPlate],
  );

  const togglePlay = useCallback(() => {
    if (!playing && (cursor === null || cursor >= end)) {
      setCursor(start);
    }
    setPlaying(p => !p);
  }, [playing, cursor, start, end]);

  /** Show another window: stop, rewind to its end, and let go of any lorry. */
  const choose = useCallback((next: ReplayWindow) => {
    setPlaying(false);
    setCursor(null);
    setFocusPlate(null);
    setFollowing(false);
    setWin(next);
  }, []);

  const openRange = useCallback(() => {
    const openedAt = Date.now();
    setPlaying(false);
    setSheet({ kind: 'range', openedAt, ...customDraft(win, openedAt) });
  }, [win]);
  const closeSheet = useCallback(() => setSheet(null), []);
  const applyRange = useCallback(
    (from: number, to: number) => {
      setSheet(null);
      choose(customWindow(from, to, Date.now()));
    },
    [choose],
  );
  const pickLorry = useCallback((registration: string | null) => {
    setSheet(null);
    setPlaying(false);
    setCursor(null);
    setFocusPlate(null);
    setFollowing(false);
    setPlate(registration);
  }, []);

  /*
   * CSV or Excel — the web panel offers both. The same table either way; the
   * workbook keeps speeds and coordinates as numbers for a clerk to total.
   */
  const download = useCallback(
    async (format: 'csv' | 'excel') => {
      setExporting(format);
      try {
        const tag = replayFileTag(win, end || Date.now(), plate);
        await (format === 'excel'
          ? shareReplayExcel(vehicles, tag)
          : shareReplayCsv(vehicles, tag));
      } catch (error) {
        Alert.alert('Could not prepare the file', (error as Error).message || 'Please try again.');
      } finally {
        setExporting(null);
      }
    },
    [vehicles, win, end, plate],
  );

  const title = windowTitle(win);
  const range = data && current ? rangeLabel(start, end, current.at, live) : null;

  const windowChips = useMemo<ChipSpec<string>[]>(
    () => [
      ...REPLAY_PRESETS.map(p => ({ key: p.key as string, label: p.label })),
      {
        key: 'custom',
        label: win.kind === 'custom' ? shortRangeLabel(win.from, win.to) : 'Custom…',
      },
    ],
    [win],
  );
  const lorryChips = useMemo<ChipSpec<string>[]>(
    () =>
      vehicles.map(v => ({
        key: v.registration,
        label: v.registration,
        dot: colours.get(v.registration),
      })),
    [vehicles, colours],
  );
  /** The lorries to pick from: every unit on the account, and any in the trails. */
  const plateOptions = useMemo(() => {
    const all = new Set([...fleetPlates, ...vehicles.map(v => v.registration)]);
    if (plate) {
      all.add(plate);
    }
    return [...all].sort((a, b) => a.localeCompare(b));
  }, [fleetPlates, vehicles, plate]);

  const count = `${vehicles.length} ${vehicles.length === 1 ? 'lorry' : 'lorries'}`;

  return {
    subtitle: loading ? 'Loading trails…' : `${plate ?? count} · ${title}`,
    live: 'replay',
    markers,
    lines,
    pins: [],
    fitKey,
    allCoordinates,
    selectedId: focusPlate,
    onSelectMarker: focusOn,

    topExtras: (
      <>
        {/* The window: rolling presets, calendar days, or a picked range. */}
        <ChipRow
          chips={windowChips}
          active={win.kind === 'custom' ? 'custom' : win.key}
          onPress={chip => {
            if (chip === 'custom') {
              openRange();
            } else {
              choose({ kind: 'preset', key: chip as ReplayPresetKey });
            }
          }}
        />
        {/* The lorry filter, then one chip per lorry in its trail colour — tap to follow it. */}
        <View style={styles.lorryRow}>
          <LorryFilterChip plate={plate} onPress={() => setSheet({ kind: 'lorry' })} />
          {lorryChips.length ? (
            <ChipRow
              chips={lorryChips}
              active={focusPlate}
              onPress={focusOn}
              style={styles.lorryChips}
            />
          ) : null}
        </View>

        {sheet?.kind === 'range' ? (
          <ReplayRangeSheet
            openedAt={sheet.openedAt}
            initialFrom={sheet.from}
            initialTo={sheet.to}
            onClose={closeSheet}
            onApply={applyRange}
          />
        ) : null}
        {sheet?.kind === 'lorry' ? (
          <ReplayLorrySheet
            plates={plateOptions}
            selected={plate}
            onClose={closeSheet}
            onPick={pickLorry}
          />
        ) : null}
      </>
    ),

    sheetHeader: (
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow} numberOfLines={1}>
            {`FLEET REPLAY · ${title.toUpperCase()}${plate ? ` · ${plate}` : ''}`}
          </Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {loading ? 'Loading trails…' : (range ?? 'No trails to replay')}
          </Text>
          {data?.thinned && vehicles.length ? (
            <Text style={styles.thinned} numberOfLines={2}>
              Long range — the line is simplified; distances and stops are exact.
            </Text>
          ) : null}
        </View>
        {win.kind === 'custom' ? (
          <Pressable
            onPress={openRange}
            hitSlop={s(6)}
            accessibilityRole="button"
            accessibilityLabel="Change the custom range"
            style={({ pressed }) => [styles.edit, pressed ? styles.pressed : null]}
          >
            <Icon name="calendar-days" size={13} color={palette.navy} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => download('excel')}
          disabled={!vehicles.length || exporting !== null}
          accessibilityRole="button"
          accessibilityLabel="Download every reading in this window as an Excel workbook"
          style={({ pressed }) => [
            styles.download,
            styles.downloadSpaced,
            !vehicles.length || exporting !== null ? styles.downloadOff : null,
            pressed ? styles.pressed : null,
          ]}
        >
          <Icon name="download" size={13} color={palette.navy} />
          <Text style={styles.downloadText}>
            {exporting === 'excel' ? 'Preparing…' : 'Excel'}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => download('csv')}
          disabled={!vehicles.length || exporting !== null}
          accessibilityRole="button"
          accessibilityLabel="Download every reading in this window as CSV"
          style={({ pressed }) => [
            styles.download,
            !vehicles.length || exporting !== null ? styles.downloadOff : null,
            pressed ? styles.pressed : null,
          ]}
        >
          <Icon name="download" size={13} color={palette.navy} />
          <Text style={styles.downloadText}>{exporting === 'csv' ? 'Preparing…' : 'CSV'}</Text>
        </Pressable>
      </View>
    ),

    sheetBody: (
      <>
        <Text style={styles.section}>{`LORRIES · ${vehicles.length}`}</Text>
        <ListState
          loading={loading}
          error={!loading && !data ? failure ?? 'Could not load the trails' : null}
          what="trails"
          onRetry={() => load(win, plate)}
        />
        {!loading && data && vehicles.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyWell}>
              <Icon name="clock" size={22} color={palette.slate400} />
            </View>
            <Text style={styles.emptyTitle}>No GPS readings in this range</Text>
            <Text style={styles.emptyHint}>
              {plate
                ? `${plate} sent no readings in this range. Try a wider range, or all lorries.`
                : live
                  ? 'The server records every unit once a minute — try a longer window.'
                  : 'Try a wider range.'}
            </Text>
          </View>
        ) : null}
        {!loading && !data && win.kind === 'custom' ? (
          <Pressable
            onPress={openRange}
            accessibilityRole="button"
            style={({ pressed }) => [styles.change, pressed ? styles.pressed : null]}
          >
            <Icon name="calendar-days" size={12} color={palette.navy} />
            <Text style={styles.changeText}>CHANGE RANGE</Text>
          </Pressable>
        ) : null}
        {at.map(({ v, pos }) => (
          <ReplayRow
            key={v.registration}
            vehicle={v}
            pos={pos}
            colour={colours.get(v.registration) ?? palette.navy}
            focused={focusPlate === v.registration}
            onPress={() => focusOn(v.registration)}
          />
        ))}
        {vehicles.length ? (
          <Text style={styles.footnote}>
            {data?.thinned
              ? 'The CSV holds the readings on the simplified line — one row per vehicle per reading, with the place.'
              : 'The CSV holds every reading in this window — one row per vehicle per minute, with the place.'}
          </Text>
        ) : null}
      </>
    ),

    card:
      data && current && vehicles.length ? (
        <Player
          playing={playing}
          atNow={atNow}
          live={live}
          start={start}
          end={end}
          now={now}
          reference={current.at}
          speed={speed}
          onTogglePlay={togglePlay}
          onJumpToNow={() => {
            setPlaying(false);
            setCursor(null);
          }}
          onScrubStart={() => setPlaying(false)}
          onScrub={fraction => setCursor(start + fraction * (end - start))}
          onSpeed={option => setSpeedChoice({ key: speedKey, speed: option })}
        />
      ) : null,

    refreshing,
    onRefresh: async () => {
      setRefreshing(true);
      setPlaying(false);
      setCursor(null);
      await load(win, plate);
      setRefreshing(false);
    },
    onBack: () => {
      if (sheet) {
        setSheet(null);
        return true;
      }
      if (focusPlate) {
        setFocusPlate(null);
        return true;
      }
      if (playing) {
        setPlaying(false);
        return true;
      }
      return false;
    },
    onUserGesture: () => {
      if (following) {
        setFollowing(false);
      }
    },
  };
}

/* ================================================================ pieces */

/**
 * Play, jump to the end, the scrubber and the speeds — floated over the map.
 * The speeds on offer scale with the window (30–300× for an hour, 300–3600×
 * for a week), and the whole window's play time is shown beside them.
 */
const Player: React.FC<{
  playing: boolean;
  atNow: boolean;
  /** The window runs to now (so its end reads "Now"), not a fixed past range. */
  live: boolean;
  start: number;
  end: number;
  now: number;
  /** When the trails were read — "today" for the labels. */
  reference: number;
  speed: number;
  onTogglePlay: () => void;
  onJumpToNow: () => void;
  onScrubStart: () => void;
  onScrub: (fraction: number) => void;
  onSpeed: (speed: number) => void;
}> = memo(
  ({
    playing,
    atNow,
    live,
    start,
    end,
    now,
    reference,
    speed,
    onTogglePlay,
    onJumpToNow,
    onScrubStart,
    onScrub,
    onSpeed,
  }) => {
    const fraction = end > start ? (now - start) / (end - start) : 1;
    const label = (t: number) => clockLabel(t, start, end, reference);
    const endWord = live ? 'Now' : 'End';
    return (
      <View style={[floating.card, styles.player]}>
        <View style={styles.playerRow}>
          <RoundButton
            icon={playing ? 'pause' : 'play'}
            label={playing ? 'Pause' : 'Play'}
            onPress={onTogglePlay}
            size={34}
            style={styles.playButton}
          />
          <RoundButton
            icon="clock"
            label={live ? 'Jump to now' : 'Jump to the end'}
            onPress={onJumpToNow}
            active={atNow}
            size={34}
            style={styles.nowButton}
          />
          <View style={styles.scrubber}>
            <Scrubber
              value={fraction}
              onScrub={onScrub}
              onScrubStart={onScrubStart}
              accessibilityLabel="Replay time"
            />
            <View style={styles.timeRow}>
              <Text style={styles.time} numberOfLines={1}>
                {label(start)}
              </Text>
              <Text style={styles.timeNow} numberOfLines={1}>
                {atNow ? endWord : label(now)}
              </Text>
              <Text style={styles.time} numberOfLines={1}>
                {live ? 'Now' : label(end)}
              </Text>
            </View>
          </View>
        </View>
        <View style={styles.speedRow}>
          {/* The label, and how long the whole window takes at this speed. */}
          <View
            style={styles.speedHead}
            accessible
            accessibilityLabel={`Speed. The whole range plays in ${playTime(end - start, speed)}`}
          >
            <Text style={styles.speedLabel}>SPEED</Text>
            <Text style={styles.playTime} numberOfLines={1}>
              {playTime(end - start, speed)}
            </Text>
          </View>
          {speedOptions(end - start, speed).map(option => {
            const on = option === speed;
            return (
              <Pressable
                key={option}
                onPress={() => onSpeed(option)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${option} times speed`}
                style={[styles.speedChip, on ? styles.speedChipOn : null]}
              >
                <Text style={on ? styles.speedTextOn : styles.speedText}>{`${option}×`}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  },
);

/**
 * Which lorries the replay reads: the whole fleet, or one alone. Opens the
 * lorry sheet; lit navy while one lorry is picked.
 */
const LorryFilterChip: React.FC<{ plate: string | null; onPress: () => void }> = memo(
  ({ plate, onPress }) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={plate ? `Replaying ${plate} alone. Change lorry` : 'All lorries. Pick one lorry'}
      accessibilityState={{ selected: Boolean(plate) }}
      style={({ pressed }) => [
        styles.filter,
        plate ? styles.filterOn : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon name="truck" size={12} color={plate ? palette.gold : palette.navy} />
      <Text style={plate ? styles.filterTextOn : styles.filterText} numberOfLines={1}>
        {plate ?? 'All lorries'}
      </Text>
      <Icon name="chevron-down" size={11} color={plate ? palette.white : palette.slate500} />
    </Pressable>
  ),
);

/** One lorry in the sheet: where it is at the replay's moment. */
const ReplayRow: React.FC<{
  vehicle: VehicleTrail;
  pos: Position;
  colour: string;
  focused: boolean;
  onPress: () => void;
}> = memo(({ vehicle, pos, colour, focused, onPress }) => {
  const motion = (pos?.point.motion ?? 'parked') as Motion;
  const text = MOTION_TEXT[motion] ?? MOTION_TEXT.parked;
  return (
    <Card
      padding={12}
      onPress={onPress}
      accentColor={colour}
      accentWidth={4}
      style={focused ? styles.rowFocused : undefined}
      accessibilityLabel={`${vehicle.registration}, ${text.short}. ${focused ? 'Stop following' : 'Follow on the map'}`}
    >
      <View style={styles.rowHead}>
        <View style={[styles.rowDot, { backgroundColor: colour }]} />
        <Text style={styles.rowPlate} numberOfLines={1}>
          {vehicle.registration}
        </Text>
        <StatusPill
          label={`${text.short.toUpperCase()}${
            motion === 'moving' ? speedSuffix(pos?.point.speedKmph) : ''
          }`}
          kind={motionTone(motion) as PillKind}
        />
        <Text style={styles.rowKm}>{formatKm(vehicle.distanceKm)}</Text>
      </View>
      {pos?.point.place ? (
        <Text style={styles.rowPlace} numberOfLines={1}>
          {pos.point.place}
        </Text>
      ) : null}
    </Card>
  );
});

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },

  lorryRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(8) },
  lorryChips: { flex: 1 },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(28),
    maxWidth: s(150),
    marginLeft: s(12),
    paddingHorizontal: s(10),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    ...shadows.subtle,
  },
  filterOn: { backgroundColor: palette.navy },
  filterText: { ...font(9.5, '800', { color: palette.navy }), marginHorizontal: s(5), flexShrink: 1 },
  filterTextOn: {
    ...font(9.5, '800', { color: palette.white, letterSpacing: 0.3 }),
    marginHorizontal: s(5),
    flexShrink: 1,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: s(2),
    paddingBottom: s(12),
    paddingHorizontal: s(14),
  },
  headerText: { flex: 1, minWidth: 0, marginRight: s(10) },
  eyebrow: font(8, '800', { color: palette.goldText, letterSpacing: 1 }),
  headerTitle: { ...font(11.5, '800', { color: palette.navy }), marginTop: s(2) },
  thinned: {
    ...font(9, '700', { color: palette.goldText, lineHeight: 1.35 }),
    marginTop: s(3),
  },
  edit: {
    width: s(30),
    height: s(30),
    marginRight: s(8),
    borderRadius: radius.lg,
    borderWidth: s(1.2),
    borderColor: palette.gray200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  download: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(30),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    backgroundColor: palette.gold,
  },
  downloadSpaced: { marginRight: s(6) },
  downloadOff: { opacity: 0.45 },
  downloadText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(5) },

  section: {
    ...font(9.5, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(10),
  },
  empty: {
    alignItems: 'center',
    paddingVertical: s(34),
    paddingHorizontal: s(24),
  },
  emptyWell: {
    width: s(52),
    height: s(52),
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.navyTint,
    marginBottom: s(4),
  },
  emptyTitle: { ...font(12, '800', { color: palette.navy }), marginTop: s(6) },
  emptyHint: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.4 }),
    textAlign: 'center',
    marginTop: s(4),
  },
  change: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: s(-30),
    marginBottom: s(24),
    paddingVertical: s(7),
    paddingHorizontal: s(14),
    borderRadius: radius.full,
    borderWidth: s(1.2),
    borderColor: palette.gray200,
  },
  changeText: {
    ...font(9.5, '800', { color: palette.navy, letterSpacing: 0.6 }),
    marginLeft: s(6),
  },
  footnote: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(4),
    textAlign: 'center',
  },

  player: { paddingTop: s(10), paddingBottom: s(10), paddingHorizontal: s(12) },
  playerRow: { flexDirection: 'row', alignItems: 'center' },
  playButton: { backgroundColor: palette.gold },
  nowButton: { marginLeft: s(8) },
  scrubber: { flex: 1, marginLeft: s(12) },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { ...font(8.5, '700', { color: palette.slate500 }), flexShrink: 1 },
  timeNow: { ...font(8.5, '800', { color: palette.goldText }), flexShrink: 1, marginHorizontal: s(4) },
  speedRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(8) },
  speedHead: { marginRight: s(8) },
  speedLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  speedChip: {
    height: s(22),
    paddingHorizontal: s(9),
    marginRight: s(5),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    justifyContent: 'center',
  },
  speedChipOn: { backgroundColor: palette.navy },
  speedText: font(9, '700', { color: palette.slate700 }),
  speedTextOn: font(9, '800', { color: palette.white }),
  playTime: { ...font(7.5, '700', { color: palette.slate400 }), marginTop: s(1) },

  rowFocused: { borderWidth: s(1.5), borderColor: palette.gold },
  rowHead: { flexDirection: 'row', alignItems: 'center' },
  rowDot: { width: s(9), height: s(9), borderRadius: radius.full, marginRight: s(7) },
  rowPlate: {
    ...font(11.5, '800', { color: palette.navy, letterSpacing: 0.4 }),
    flexShrink: 1,
    marginRight: s(8),
  },
  rowKm: {
    ...font(9.5, '700', { color: palette.slate500 }),
    marginLeft: 'auto',
    paddingLeft: s(8),
  },
  rowPlace: {
    ...font(9.5, '600', { color: palette.slate500 }),
    marginTop: s(5),
    marginLeft: s(16),
  },
});
