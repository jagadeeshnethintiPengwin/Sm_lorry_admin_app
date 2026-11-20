import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapLine, MapPath } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { MOTION_TEXT, motionTone, speedSuffix, type Motion, type PillKind } from '@utils/liveFleet';
import { formatKm } from '@utils/distance';

import { headingAtTimes, pointTimes, positionAtTimes, replayColours } from './helpers';
import { LIST_FILTER_FROM, filterReplayRows, soloPlateOf } from './plateSearch';
import { shareReplayCsv, shareReplayExcel } from './replayExport';
import { PlatePickerField, SoloChip } from './ReplayPicker';
import { ReplayLorrySheet, ReplayRangeSheet } from './ReplaySheets';
import {
  DEFAULT_WINDOW,
  dayWindow,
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
import {
  ChipRow,
  RoundButton,
  SearchField,
  SearchHighlight,
  StatusPill,
  floating,
  type ChipSpec,
} from './ui';
import {
  parseUnitId,
  subtitleQuery,
  unitFileTag,
  unitIdOf,
  unitKind,
  unitOptionName,
  unitOptionOf,
  unitOptions,
  unitSubtitle,
  unitTitle,
  unitTrailsParams,
  type UnitOption,
} from './units';
import type { TrackingContext, TrackingViewModel } from './viewModel';

/**
 * Live Tracking → Replay: every GPS unit's recorded path over a window — the
 * last hour up to the last seven days, today, yesterday, or any range the
 * office picks — replayed on the map. Each lorry's marker travels its own
 * trail, one colour per lorry; positions between readings are interpolated so
 * a lorry glides rather than jumps minute to minute. One lorry can be replayed
 * alone — searched for by any part of its plate — and a lorry picked in the
 * list (or on the map) is shown alone, its trail and truck only, until "Show
 * all". The web panel's `FleetReplay`, with the same windows, speeds and
 * download.
 */

/** How often the replay clock ticks on screen. */
const TICK_MS = 150;
/** While following a lorry, re-centre at most this often. */
const FOLLOW_MS = 900;

type Position = { lat: number; lng: number; point: TrailPoint } | null;
/** The replay draws trails, not a planned road. */
const NO_LINES: MapLine[] = [];

/** What was read for a window, and when. */
type Loaded = { key: string; data: TrailsResponse | null; at: number };

/** The sheet open over the map, if any. */
type SheetState =
  | { kind: 'range'; openedAt: number; from: number; to: number }
  | { kind: 'lorry' }
  | null;

/**
 * Where the replay opens — one unit's day, from its route history's "Play
 * route": a lorry's WheelsEye box by `plate`, or any unit (a driver's phone,
 * `phone:<driverId>`) by `unit`.
 */
export type ReplayStart = { plate?: string | null; unit?: string | null; day?: string | null };

/** The unit a replay opens on: `unit` when it is a unit id, else the plate's box. */
export function openingUnit(opening?: ReplayStart): string | null {
  if (opening?.unit && parseUnitId(opening.unit)) {
    return opening.unit;
  }
  return opening?.plate ? `tracker:${opening.plate}` : null;
}

export function useReplayView(ctx: TrackingContext, opening?: ReplayStart): TrackingViewModel {
  const { active, mapRef } = ctx;

  const [win, setWin] = useState<ReplayWindow>(() =>
    opening?.day ? dayWindow(opening.day, Date.now()) : DEFAULT_WINDOW,
  );
  /**
   * One unit to replay alone, by its unit id (`tracker:<PLATE>` /
   * `phone:<driverId>`); null for the whole fleet.
   */
  const [plate, setPlate] = useState<string | null>(() => openingUnit(opening));
  /** The list's own search — a plate or a place. */
  const [listQuery, setListQuery] = useState('');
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
  const [fleetUnits, setFleetUnits] = useState<UnitOption[]>([]);

  /*
   * The window last asked for. A slow answer for a window the office has
   * already left must not land over the one now on show.
   */
  const wanted = useRef(key);
  wanted.current = key;
  /** The window whose trails are on show — a fixed range is read only once. */
  const loadedKey = useRef<string | null>(null);

  const load = useCallback(async (window: ReplayWindow, unit: string | null) => {
    const asked = windowKey(window, unit);
    try {
      // The window, and whose trails: every unit (phones too), or the one picked.
      const data = await trackingApi.trails({
        ...trailsParams(window, Date.now()),
        ...unitTrailsParams(unit),
      });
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

  /* Every unit on the account — boxes and drivers' phones — for the picker, read once. */
  const platesAsked = useRef(false);
  useEffect(() => {
    if (!active || platesAsked.current) {
      return;
    }
    platesAsked.current = true;
    trackingApi
      .trackers({ phones: true })
      .then(res => setFleetUnits((res?.devices ?? []).map(unitOptionOf)))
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

  /*
   * Every trail is walked on each tick (`v.points.length`, `.map`), so a unit
   * the server sent without its readings would throw on the first frame and
   * take the whole screen down; it is read as a unit with none instead.
   */
  const vehicles = useMemo<VehicleTrail[]>(
    () =>
      (data?.vehicles ?? []).map(v => (Array.isArray(v.points) ? v : { ...v, points: [] })),
    [data],
  );
  const colours = useMemo(() => replayColours(vehicles), [vehicles]);
  /*
   * Each reading's instant, parsed once per read — not on every tick. Keyed
   * by unit: a lorry's box and its driver's phone are two trails.
   */
  const times = useMemo(
    () => new Map(vehicles.map(v => [unitIdOf(v), pointTimes(v.points)])),
    [vehicles],
  );
  const at = useMemo(
    () =>
      vehicles.map(v => {
        const id = unitIdOf(v);
        return {
          v,
          id,
          pos: positionAtTimes(v.points, times.get(id) ?? [], now) as Position,
          heading: headingAtTimes(v.points, times.get(id) ?? [], now),
        };
      }),
    [vehicles, times, now],
  );

  const markers = useMemo<FleetVehicle[]>(
    () =>
      at
        .filter(x => x.pos)
        .map(({ v, id, pos, heading }) => ({
          id,
          registration: unitTitle(v),
          position: { latitude: pos!.lat, longitude: pos!.lng },
          tone: motionTone(pos!.point.motion),
          // Turned down the leg it is on, as the web replay turns its trucks.
          heading,
          // A phone's trail rides the handset badge, a box's the broadcast one.
          source: unitKind(v) === 'phone' ? ('app' as const) : ('tracker' as const),
          plateColor: colours.get(id),
        })),
    [at, colours],
  );

  /*
   * Each lorry's trail as one clean line on the white casing, in its own
   * colour so the plates key them — nothing on the line, silences included.
   */
  const paths = useMemo<MapPath[]>(
    () =>
      vehicles
        .filter(v => v.points.length > 1)
        .map(v => ({
          id: `${unitIdOf(v)}:${key}`,
          points: v.points.map((p, i) => ({
            latitude: p.lat,
            longitude: p.lng,
            t: times.get(unitIdOf(v))?.[i],
          })),
          color: colours.get(unitIdOf(v)) ?? palette.navy,
        })),
    [vehicles, key, colours, times],
  );
  const allCoordinates = useMemo<LatLng[]>(
    () => paths.flatMap(path => path.points),
    [paths],
  );

  /*
   * A lorry picked in the list, a chip or on the map is shown alone: only its
   * trail and its truck, the rest kept in the list to switch to. The data is
   * already here, so it is a filter, not a reload — "Show all" puts the rest
   * back, and a new window starts with all of them again.
   */
  const soloPlate = soloPlateOf(plate, focusPlate, vehicles, unitIdOf);
  const shownMarkers = useMemo(
    () => (soloPlate ? markers.filter(m => m.id === soloPlate) : markers),
    [markers, soloPlate],
  );
  const shownPaths = useMemo(
    () => (soloPlate ? paths.filter(p => p.id === `${soloPlate}:${key}`) : paths),
    [paths, soloPlate, key],
  );
  const soloCoordinates = useMemo<LatLng[] | undefined>(
    () => (soloPlate ? shownPaths.flatMap(path => path.points) : undefined),
    [soloPlate, shownPaths],
  );
  /** What the downloads hold — what the map shows. */
  const shownVehicles = useMemo(
    () => (soloPlate ? vehicles.filter(v => unitIdOf(v) === soloPlate) : vehicles),
    [vehicles, soloPlate],
  );

  /*
   * Frame all the trails when the window, the lorry or the set of lorries
   * changes — or the one lorry's trail when it is shown alone.
   */
  const fitKey = useMemo(() => {
    if (!vehicles.length) {
      return null;
    }
    if (soloPlate) {
      return `replay:${key}:solo:${soloPlate}`;
    }
    return focusPlate ? null : `replay:${key}:${vehicles.map(v => unitIdOf(v)).join(',')}`;
  }, [focusPlate, soloPlate, vehicles, key]);

  /* The focused lorry, kept in view as the replay moves it. */
  const focused = at.find(x => x.id === focusPlate)?.pos ?? null;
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

  /*
   * Picking a lorry shows it alone and follows it as the replay moves it.
   * Always a pick, never a toggle — "Show all" (or back) lets it go. Shown
   * alone, its trail is framed first and the camera follows once it moves;
   * a lorry already loaded on its own is centred straight away.
   */
  const focusOn = useCallback(
    (unitId: string) => {
      lastFollow.current = plate ? 0 : Date.now();
      // A bare plate (an older caller) is that lorry's box.
      setFocusPlate(parseUnitId(unitId) ? unitId : `tracker:${unitId}`);
      setFollowing(true);
    },
    [plate],
  );
  const showAll = useCallback(() => {
    setFocusPlate(null);
    setFollowing(false);
  }, []);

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
  const pickLorry = useCallback((unitId: string | null) => {
    setSheet(null);
    setPlaying(false);
    setCursor(null);
    setFocusPlate(null);
    setFollowing(false);
    setListQuery('');
    setPlate(unitId && !parseUnitId(unitId) ? `tracker:${unitId}` : unitId);
  }, []);

  /** The units to pick from: every one on the account (phones too), and any in the trails. */
  const plateOptions = useMemo(
    () => unitOptions([fleetUnits, vehicles.map(unitOptionOf)], plate),
    [fleetUnits, vehicles, plate],
  );
  const optionFor = useCallback(
    (id: string | null) => (id ? (plateOptions.find(o => o.id === id) ?? null) : null),
    [plateOptions],
  );
  /** A unit's name in a sentence — `AP31TE6165`, `SMT181 · Driver mobile`, `Edwin Xaviour`. */
  const nameOf = (id: string | null) => unitOptionName(optionFor(id), id ?? '');

  /*
   * CSV or Excel — the web panel offers both. The same table either way; the
   * workbook keeps speeds and coordinates as numbers for a clerk to total.
   */
  const download = useCallback(
    async (format: 'csv' | 'excel') => {
      setExporting(format);
      try {
        // What the map shows: the one lorry when it is shown alone.
        const tag = replayFileTag(
          win,
          end || Date.now(),
          unitFileTag(optionFor(plate ?? soloPlate), plate ?? soloPlate),
        );
        await (format === 'excel'
          ? shareReplayExcel(shownVehicles, tag)
          : shareReplayCsv(shownVehicles, tag));
      } catch (error) {
        Alert.alert('Could not prepare the file', (error as Error).message || 'Please try again.');
      } finally {
        setExporting(null);
      }
    },
    [shownVehicles, win, end, plate, soloPlate, optionFor],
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
        key: unitIdOf(v),
        label: unitTitle(v),
        dot: colours.get(unitIdOf(v)),
        // A phone's chip carries the handset — beside its lorry's box, same plate.
        icon: unitKind(v) === 'phone' ? ('smartphone' as const) : undefined,
      })),
    [vehicles, colours],
  );
  /** Each unit's distance in this window, beside it in the picker. */
  const kmOf = useMemo(
    () => new Map(vehicles.map(v => [unitIdOf(v), v.distanceKm])),
    [vehicles],
  );
  const noteFor = useCallback(
    (unitId: string) => {
      const km = kmOf.get(unitId);
      return km === undefined ? null : formatKm(km);
    },
    [kmOf],
  );

  /* The list in the sheet, narrowed by plate or by where each lorry is. */
  const listed = useMemo(() => filterReplayRows(at, listQuery), [at, listQuery]);

  const count = `${vehicles.length} ${vehicles.length === 1 ? 'lorry' : 'lorries'}`;

  return {
    subtitle: loading ? 'Loading trails…' : `${plate ? nameOf(plate) : count} · ${title}`,
    live: 'replay',
    markers: shownMarkers,
    lines: NO_LINES,
    paths: shownPaths,
    pins: [],
    fitKey,
    fitCoordinates: soloCoordinates,
    allCoordinates: soloCoordinates ?? allCoordinates,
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
        {/* One lorry alone, or the whole fleet — searched, not scrolled for. */}
        <PlatePickerField
          plate={plate ? nameOf(plate) : null}
          phone={optionFor(plate)?.kind === 'phone'}
          onOpen={() => setSheet({ kind: 'lorry' })}
          onClear={() => pickLorry(null)}
          style={styles.lorryRow}
        />
        {/*
          The lorry shown alone, and the way back to all of them — or one chip
          per lorry in its trail colour, tap to show it alone.
        */}
        {soloPlate ? (
          <SoloChip label={nameOf(soloPlate)} onShowAll={showAll} style={styles.lorryRow} />
        ) : lorryChips.length ? (
          <ChipRow
            chips={lorryChips}
            active={focusPlate}
            onPress={focusOn}
            style={styles.lorryRow}
          />
        ) : null}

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
            units={plateOptions}
            selected={plate}
            noteFor={noteFor}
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
            {`FLEET REPLAY · ${title.toUpperCase()}${
              plate
                ? ` · ${nameOf(plate).toUpperCase()}`
                : soloPlate
                  ? ` · ${nameOf(soloPlate).toUpperCase()} ONLY`
                  : ''
            }`}
          </Text>
          {/*
            Two lines: beside the Excel / CSV buttons (and a custom range's
            calendar button) a picked range — "29 Sep, 2:00 pm → 30 Sep,
            10:30 am" — lost its end to the ellipsis on one.
          */}
          <Text style={styles.headerTitle} numberOfLines={2}>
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
          accessibilityLabel={`Download ${
            soloPlate ? `${nameOf(soloPlate)}'s readings` : 'every reading'
          } in this window as an Excel workbook`}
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
          accessibilityLabel={`Download ${
            soloPlate ? `${nameOf(soloPlate)}'s readings` : 'every reading'
          } in this window as CSV`}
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
          onRetry={() => {
            // Back to "loading" while it asks, rather than the old error sitting there.
            setState(null);
            load(win, plate);
          }}
        />
        {!loading && data && vehicles.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyWell}>
              <Icon name="clock" size={22} color={palette.slate400} />
            </View>
            <Text style={styles.emptyTitle}>No GPS readings in this range</Text>
            <Text style={styles.emptyHint}>
              {plate
                ? `${nameOf(plate)} sent no readings in this range. Try a wider range, or all lorries.`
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
        {at.length > LIST_FILTER_FROM ? (
          <View style={styles.listSearch}>
            <SearchField
              value={listQuery}
              onChange={setListQuery}
              placeholder={`Find among ${at.length} units — plate, driver or place`}
              accessibilityLabel="Find a lorry in the list"
            />
          </View>
        ) : null}
        {at.length && listed.length === 0 ? (
          <Text style={styles.noMatch}>{`No lorry here matches “${listQuery.trim()}”.`}</Text>
        ) : null}
        {listed.map(({ v, id, pos }) => (
          <ReplayRow
            key={id}
            vehicle={v}
            pos={pos}
            colour={colours.get(id) ?? palette.navy}
            focused={focusPlate === id}
            // Off the map while another lorry is shown alone.
            dimmed={soloPlate !== null && soloPlate !== id}
            query={listQuery}
            onPress={() => focusOn(id)}
          />
        ))}
        {vehicles.length ? (
          <Text style={styles.footnote}>
            {soloPlate
              ? `The download holds ${nameOf(soloPlate)}'s readings only — Show all for every lorry.`
              : data?.thinned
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
        showAll();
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

/** One lorry in the sheet: where it is at the replay's moment. */
const ReplayRow: React.FC<{
  vehicle: VehicleTrail;
  pos: Position;
  colour: string;
  focused: boolean;
  /** Another lorry is shown alone — this one is off the map. */
  dimmed?: boolean;
  /** The list's search — its match is lit up in the plate. */
  query?: string;
  onPress: () => void;
}> = memo(({ vehicle, pos, colour, focused, dimmed = false, query = '', onPress }) => {
  const motion = (pos?.point.motion ?? 'parked') as Motion;
  const text = MOTION_TEXT[motion] ?? MOTION_TEXT.parked;
  const phone = unitKind(vehicle) === 'phone';
  const whose = phone ? unitSubtitle(vehicle) : null;
  return (
    <Card
      padding={12}
      onPress={onPress}
      accentColor={colour}
      accentWidth={4}
      style={focused ? styles.rowFocused : dimmed ? styles.rowDimmed : undefined}
      accessibilityLabel={`${unitTitle(vehicle)}${phone ? ' driver mobile' : ''}, ${text.short}. ${
        focused ? 'Shown alone on the map' : 'Show this lorry alone on the map'
      }`}
    >
      <View style={styles.rowHead}>
        <View style={[styles.rowDot, { backgroundColor: colour }]} />
        <SearchHighlight
          text={unitTitle(vehicle)}
          query={query}
          style={styles.rowPlate}
          numberOfLines={1}
        />
        {phone ? (
          <View style={styles.rowPhone}>
            <Icon name="smartphone" size={11} color={palette.goldText} />
          </View>
        ) : null}
        <StatusPill
          label={`${text.short.toUpperCase()}${
            motion === 'moving' ? speedSuffix(pos?.point.speedKmph) : ''
          }`}
          kind={motionTone(motion) as PillKind}
        />
        <Text style={styles.rowKm}>{formatKm(vehicle.distanceKm)}</Text>
      </View>
      {phone ? (
        <Text style={styles.rowWhose} numberOfLines={1}>
          {'Driver mobile'}
          {whose ? ' · ' : null}
          {whose ? (
            <SearchHighlight text={whose} query={subtitleQuery(vehicle, query)} />
          ) : null}
        </Text>
      ) : null}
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

  lorryRow: { marginTop: s(8) },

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
  listSearch: { marginHorizontal: s(-12), marginBottom: s(10) },
  noMatch: {
    ...font(10, '600', { color: palette.slate500 }),
    textAlign: 'center',
    paddingVertical: s(12),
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
  rowDimmed: { opacity: 0.55 },
  rowHead: { flexDirection: 'row', alignItems: 'center' },
  rowDot: { width: s(9), height: s(9), borderRadius: radius.full, marginRight: s(7) },
  rowPlate: {
    ...font(11.5, '800', { color: palette.navy, letterSpacing: 0.4 }),
    flexShrink: 1,
    marginRight: s(8),
  },
  rowPhone: { marginRight: s(6) },
  rowWhose: {
    ...font(9.5, '700', { color: palette.goldText }),
    marginTop: s(5),
    marginLeft: s(16),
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
