import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapLine } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { MOTION_TEXT, clockTime, motionTone, speedSuffix, type Motion, type PillKind } from '@utils/liveFleet';
import { formatKm } from '@utils/distance';

import {
  REPLAY_SPEEDS,
  REPLAY_WINDOWS,
  positionAt,
  replayColours,
} from './helpers';
import { shareReplayCsv } from './replayExport';
import { Scrubber } from './Scrubber';
import { trackingApi } from './trackingApi';
import type { TrailPoint, TrailsResponse, VehicleTrail } from './types';
import { ChipRow, RoundButton, StatusPill, floating, type ChipSpec } from './ui';
import type { TrackingContext, TrackingViewModel } from './viewModel';

/**
 * Live Tracking → Replay: every GPS unit's recorded path over the last hour
 * (or three, or six), replayed on the map. Each lorry's marker travels its own
 * trail, one colour per lorry; positions between readings are interpolated so
 * a lorry glides rather than jumps minute to minute. The web panel's
 * `FleetReplay`, with the same windows, speeds and download.
 */

/** How often the replay clock ticks on screen. */
const TICK_MS = 150;
/** Trails are re-read once a minute — only while the replay sits at "now". */
const REFRESH_MS = 60_000;
/** While following a lorry, re-centre at most this often. */
const FOLLOW_MS = 900;

type Position = { lat: number; lng: number; point: TrailPoint } | null;

export function useReplayView(ctx: TrackingContext): TrackingViewModel {
  const { active, mapRef } = ctx;

  const [minutes, setMinutes] = useState(60);
  const [state, setState] = useState<{ minutes: number; data: TrailsResponse | null } | null>(
    null,
  );
  const [failure, setFailure] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);
  /** The replay clock, in epoch ms; null means "now" (the end of the window). */
  const [cursor, setCursor] = useState<number | null>(null);
  const [focusPlate, setFocusPlate] = useState<string | null>(null);
  /** Re-centre on the focused lorry as it moves — until the office drags the map. */
  const [following, setFollowing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async (window: number) => {
    try {
      const data = await trackingApi.trails(window);
      setState({ minutes: window, data });
      setFailure(null);
    } catch (error) {
      setState({ minutes: window, data: null });
      setFailure((error as Error).message || 'Could not load the trails');
    }
  }, []);

  /*
   * Trails for the window, read when the view comes into use or the window
   * changes — and not while playing, so the path under a moving marker never
   * changes mid-replay. Read through refs, so scrubbing does not re-read.
   */
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  useEffect(() => {
    if (active && !playingRef.current && cursorRef.current === null) {
      load(minutes);
    }
  }, [active, minutes, load]);

  // Kept fresh once a minute only while it is showing "now".
  const atNow = cursor === null;
  useEffect(() => {
    if (!active || playing || !atNow) {
      return;
    }
    const timer = setInterval(() => load(minutes), REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, playing, atNow, minutes, load]);

  const data = state?.minutes === minutes ? state.data : null;
  const loading = state?.minutes !== minutes;
  const start = data ? Date.parse(data.from) : 0;
  const end = data ? Date.parse(data.to) : 0;
  const now = cursor ?? end;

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
  const at = useMemo(
    () => vehicles.map(v => ({ v, pos: positionAt(v.points, now) as Position })),
    [vehicles, now],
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
          id: `${v.registration}:${minutes}`,
          coordinates: v.points.map(p => ({ latitude: p.lat, longitude: p.lng })),
          color: colours.get(v.registration) ?? palette.navy,
          width: 3,
        })),
    [vehicles, minutes, colours],
  );
  const allCoordinates = useMemo<LatLng[]>(
    () => lines.flatMap(line => line.coordinates),
    [lines],
  );

  /* Frame all the trails when the window or the set of lorries changes. */
  const fitKey = useMemo(
    () =>
      !focusPlate && vehicles.length
        ? `replay:${minutes}:${vehicles.map(v => v.registration).join(',')}`
        : null,
    [focusPlate, vehicles, minutes],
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
    (plate: string) => {
      lastFollow.current = 0;
      const next = focusPlate === plate ? null : plate;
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

  const download = useCallback(async () => {
    setExporting(true);
    try {
      await shareReplayCsv(vehicles, minutes);
    } catch (error) {
      Alert.alert('Could not prepare the file', (error as Error).message || 'Please try again.');
    } finally {
      setExporting(false);
    }
  }, [vehicles, minutes]);

  const windowLabel = REPLAY_WINDOWS.find(w => w.minutes === minutes)?.label ?? `${minutes} min`;

  const windowChips = useMemo<ChipSpec<string>[]>(
    () => REPLAY_WINDOWS.map(w => ({ key: String(w.minutes), label: w.label })),
    [],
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

  return {
    subtitle: loading
      ? 'Loading trails…'
      : `${vehicles.length} ${vehicles.length === 1 ? 'lorry' : 'lorries'} · ${windowLabel}`,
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
        <ChipRow
          chips={windowChips}
          active={String(minutes)}
          onPress={key => {
            setPlaying(false);
            setCursor(null);
            setFocusPlate(null);
            setMinutes(Number(key));
          }}
        />
        {/* One chip per lorry in its trail colour — tap to follow it. */}
        {lorryChips.length ? (
          <ChipRow
            chips={lorryChips}
            active={focusPlate}
            onPress={focusOn}
            style={styles.chipRow}
          />
        ) : null}
      </>
    ),

    sheetHeader: (
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>FLEET REPLAY</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {loading
              ? 'Loading trails…'
              : data
                ? `${windowLabel} · ${clockTime(start)} – ${clockTime(end)}`
                : 'No trails to replay'}
          </Text>
        </View>
        <Pressable
          onPress={download}
          disabled={!vehicles.length || exporting}
          accessibilityRole="button"
          accessibilityLabel="Download every reading in this window as CSV"
          style={({ pressed }) => [
            styles.download,
            !vehicles.length || exporting ? styles.downloadOff : null,
            pressed ? styles.pressed : null,
          ]}
        >
          <Icon name="download" size={13} color={palette.navy} />
          <Text style={styles.downloadText}>{exporting ? 'Preparing…' : 'CSV'}</Text>
        </Pressable>
      </View>
    ),

    sheetBody: (
      <>
        <Text style={styles.section}>{`LORRIES · ${vehicles.length}`}</Text>
        <ListState
          loading={loading}
          error={!loading && !data ? failure : null}
          empty={!loading && Boolean(data) && vehicles.length === 0}
          what="trails"
          emptyIcon="clock"
          emptyHint="No readings stored in this window yet. The server records every unit once a minute."
          onRetry={() => load(minutes)}
        />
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
            The CSV holds every reading in this window — one row per vehicle per minute, with the
            place.
          </Text>
        ) : null}
      </>
    ),

    card:
      data && vehicles.length ? (
        <Player
          playing={playing}
          atNow={atNow}
          start={start}
          end={end}
          now={now}
          speed={speed}
          onTogglePlay={togglePlay}
          onJumpToNow={() => {
            setPlaying(false);
            setCursor(null);
          }}
          onScrubStart={() => setPlaying(false)}
          onScrub={fraction => setCursor(start + fraction * (end - start))}
          onSpeed={setSpeed}
        />
      ) : null,

    refreshing,
    onRefresh: async () => {
      setRefreshing(true);
      setPlaying(false);
      setCursor(null);
      await load(minutes);
      setRefreshing(false);
    },
    onBack: () => {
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

/** Play, jump to now, the scrubber and the speeds — floated over the map. */
const Player: React.FC<{
  playing: boolean;
  atNow: boolean;
  start: number;
  end: number;
  now: number;
  speed: number;
  onTogglePlay: () => void;
  onJumpToNow: () => void;
  onScrubStart: () => void;
  onScrub: (fraction: number) => void;
  onSpeed: (speed: number) => void;
}> = memo(
  ({ playing, atNow, start, end, now, speed, onTogglePlay, onJumpToNow, onScrubStart, onScrub, onSpeed }) => {
    const fraction = end > start ? (now - start) / (end - start) : 1;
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
            label="Jump to now"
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
              <Text style={styles.time}>{clockTime(start)}</Text>
              <Text style={styles.timeNow}>{atNow ? 'Now' : clockTime(now)}</Text>
              <Text style={styles.time}>{clockTime(end)}</Text>
            </View>
          </View>
        </View>
        <View style={styles.speedRow}>
          <Text style={styles.speedLabel}>SPEED</Text>
          {REPLAY_SPEEDS.map(option => {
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
  chipRow: { marginTop: s(8) },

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
  download: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(30),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    backgroundColor: palette.gold,
  },
  downloadOff: { opacity: 0.45 },
  downloadText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(5) },

  section: {
    ...font(9.5, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(10),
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
  time: font(8.5, '700', { color: palette.slate500 }),
  timeNow: font(8.5, '800', { color: palette.goldText }),
  speedRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(8) },
  speedLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
    marginRight: s(8),
  },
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
