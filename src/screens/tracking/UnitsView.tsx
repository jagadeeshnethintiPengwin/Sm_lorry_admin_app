import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapLine, MapPin } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { RouteLegend } from '@components/common/TwoToneRoute';
import { useRouteSplit } from '@hooks/useTripRoute';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  FLEET_TONE,
  GREEN_TEXT,
  MOTION_COLOURS,
  MOTION_TEXT,
  clockTime,
  describeDuration,
  isPlottable,
  noSignalNote,
  noSignalSince,
  unitTone,
  type PillKind,
} from '@utils/liveFleet';
import { formatKm } from '@utils/distance';
import { freshestStatus, type DriverAppStatus } from '@utils/driverStatus';
import { DriverAppStatusLine } from '@components/fleet/DriverAppStatus';
import { useDriverStatuses } from '@hooks/useDriverStatuses';
import { useShowGpsPoints } from '@hooks/useShowGpsPoints';
import type { MapSignalPoint } from '@utils/gpsSignals';
import { sameDot } from '@utils/signalMap';
import {
  LINE_COLOURS,
  STOP_COLOURS,
  stopLabel,
  stopNumbers,
  type PathPoint,
} from '@utils/mapGraphics';
import {
  historyStops,
  type MapStop,
  type RouteHistoryStop,
  type TripHaltLike,
} from '@utils/routeHistory';
import { twoToneLine } from '@utils/routeSplit';

import { HistorySheetBody, HistorySheetHeader } from '../routeHistory/HistorySheet';
import { SignalPointCard } from '../routeHistory/SignalPointCard';
import { StopDetailCard } from '../routeHistory/StopDetailCard';
import { useRouteHistory, type RouteHistorySubject } from '../routeHistory/useRouteHistory';

import {
  UNIT_FILTERS,
  boundsOf,
  dayLabel,
  dayOf,
  toValidDate,
  istToday,
  shiftDay,
  unitCounts,
  unitMatches,
  unitMotion,
  narrowToSolo,
  unitSpeed,
  type UnitFilter,
} from './helpers';
import { useAreaName, useTripTracking } from './hooks';
import { historyFacts, historyLegend } from './legend';
import { SoloChip } from './ReplayPicker';
import { trackingApi } from './trackingApi';
import { NoMatch } from './TripsView';
import type { TrackerDevice, TrackerTrail, TrackersResponse } from './types';
import {
  SOURCE_FILTERS,
  accuracyText,
  batteryText,
  headingText,
  inSource,
  parseUnitId,
  sourceCounts,
  subtitleQuery,
  switchLabel,
  twinUnits,
  unitIdOf,
  unitKind,
  unitMotionLabel,
  unitSourceName,
  unitSubtitle,
  unitTitle,
  type UnitSource,
} from './units';
import {
  CardAction,
  ChipRow,
  SearchField,
  SearchHighlight,
  Stat,
  StatusPill,
  floating,
  type ChipSpec,
} from './ui';
import type { TrackingContext, TrackingViewModel } from './viewModel';

/**
 * Live Tracking → GPS units: every box on the tracking account, whether or not
 * its lorry is on a trip, and — for the one picked — the day's recorded path
 * with its stops, for today or any past day. The web panel's `GpsUnits`.
 *
 * The picked unit's line is drawn in exactly two colours (`twoToneLine`):
 * "Completed" (blue) — where it has driven — and, when its lorry is on a
 * trip, "To complete" (slate) — the trip's planned road from the lorry to the
 * drop — with the trip's completed / to complete / total legend and a chip
 * that opens the trip. Nothing else rides on the line.
 *
 * Picking a unit narrows the map to it ("Showing X only · Show all
 * lorries") and opens its route history for the day, as the web panel does:
 * the day's path as one unbroken completed line with numbered stops, the
 * totals and lists in the sheet, and a tapped stop's card in place of the
 * unit's. Closed, the map shows the day's trail as the completed line again
 * — or, for a unit on a trip, the trip's planned road in its two colours.
 */

/** A unit draws no planned road of its own — its trip's is part of `twoTone`. */
const NO_LINES: MapLine[] = [];
/** A unit's day has no driver-logged halts to read reasons from. */
const NO_HALTS: TripHaltLike[] = [];
const NO_STOPS: MapStop[] = [];
/** A unit whose lorry carries no other. */
const NO_TWINS: readonly TrackerDevice[] = [];

/** The units report about once a minute; half that keeps the list honest. */
const POLL_MS = 30_000;
/** Today's trail keeps growing; re-read it at half the list's pace. */
const TRAIL_POLL_MS = POLL_MS * 2;

const pillKindOf = (device: TrackerDevice): PillKind =>
  unitTone(unitMotion(device), device.stale) as PillKind;

/** The four motion counts, phones and boxes alike, by the rule the chips file them by. */
export function unitsSummary(devices: readonly TrackerDevice[]): TrackersResponse['summary'] {
  const tally = { total: devices.length, moving: 0, idling: 0, parked: 0, notReporting: 0 };
  for (const device of devices) {
    const motion = unitMotion(device);
    if (motion === 'not_reporting') {
      tally.notReporting += 1;
    } else {
      tally[motion] += 1;
    }
  }
  return tally;
}

/**
 * The unit a marker or list id names: by unit id, or — a bare plate, from an
 * older caller — that lorry's WheelsEye box.
 */
export function findUnit(
  devices: readonly TrackerDevice[],
  id: string,
): TrackerDevice | undefined {
  return (
    devices.find(d => unitIdOf(d) === id) ??
    (parseUnitId(id)
      ? undefined
      : devices.find(d => unitKind(d) === 'tracker' && d.registration === id))
  );
}

export function useUnitsView(ctx: TrackingContext): TrackingViewModel {
  const { active, mapRef, setSnap, navigation } = ctx;

  const [data, setData] = useState<TrackersResponse | null>(null);
  // Driver apps, live — a push beats the list's own `appStatus` until the next read.
  const liveStatuses = useDriverStatuses(active);
  const [polledAt, setPolledAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const inFlight = useRef(false);
  const load = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    try {
      // `phones`: the drivers' phones too, each a unit of its own.
      setData(await trackingApi.trackers({ phones: true }));
      setPolledAt(Date.now());
      setLoadError(null);
    } catch (error) {
      setLoadError((error as Error).message || 'Could not load trackers');
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!active) {
      return;
    }
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [active, load]);

  const [filter, setFilter] = useState<UnitFilter>('all');
  /** Every unit, the WheelsEye boxes, or the drivers' phones. */
  const [source, setSource] = useState<UnitSource>('all');
  const [query, setQuery] = useState('');
  /*
   * The picked unit, by its unit id (`tracker:<PLATE>` / `phone:<driverId>`)
   * — never the plate alone: a lorry can carry a box and a phone at once.
   */
  const [selectedPlate, setSelectedPlate] = useState<string | null>(null);
  const [day, setDay] = useState(istToday);
  const today = istToday();

  /*
   * Read defensively: an older or partial answer can leave a list out, and
   * `.length` / `.map` on it would take the whole screen down.
   */
  const devices = useMemo(() => data?.devices ?? [], [data]);
  const untracked = data?.untracked ?? [];
  // The motion chips count within the source picked; the source chips count every unit.
  const counts = useMemo(
    () => unitCounts(devices.filter(d => inSource(d, source))),
    [devices, source],
  );
  const sources = useMemo(() => sourceCounts(devices), [devices]);
  const summary = useMemo(() => (data ? unitsSummary(devices) : null), [data, devices]);
  const visible = useMemo(
    () => devices.filter(d => unitMatches(d, filter, query, source)),
    [devices, filter, query, source],
  );
  const selected = useMemo(
    () => visible.find(d => unitIdOf(d) === selectedPlate) ?? null,
    [visible, selectedPlate],
  );
  // The lorry's other units — its box for a phone, the phone(s) on it for a box.
  const twins = useMemo(() => (selected ? twinUnits(devices, selected) : []), [devices, selected]);

  /*
   * The picked unit's trail for the chosen day, stored with the key it was
   * loaded for — so a different lorry or day reads as "loading" by itself and
   * one lorry's path is never shown under another's plate.
   */
  const [trailState, setTrailState] = useState<{ key: string; trail: TrackerTrail | null } | null>(
    null,
  );
  /** The picked unit's id — what its trail, history and replay are read by. */
  const plate = selected ? unitIdOf(selected) : null;
  const trailKey = plate ? `${plate}:${day}` : null;
  const loadTrail = useCallback(async () => {
    if (!plate || !trailKey) {
      return;
    }
    try {
      // A box's day at `trackers/<PLATE>/trail`, a phone's at `trackers/phone/<driverId>/trail`.
      const trail = await trackingApi.trail(plate, day);
      /*
       * The card, the pins and the stops list all read `points` and `stops`
       * as lists; a day the server answered without one of them is a day
       * with none, not a crash on `.length`.
       */
      setTrailState({
        key: trailKey,
        trail: trail
          ? {
              ...trail,
              points: Array.isArray(trail.points) ? trail.points : [],
              stops: Array.isArray(trail.stops) ? trail.stops : [],
            }
          : null,
      });
    } catch {
      setTrailState({ key: trailKey, trail: null });
    }
  }, [plate, day, trailKey]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([load(), loadTrail()]);
    setRefreshing(false);
  }, [load, loadTrail]);

  useEffect(() => {
    if (!active || !trailKey) {
      return;
    }
    loadTrail();
    const timer = day === today ? setInterval(loadTrail, TRAIL_POLL_MS) : undefined;
    return () => {
      if (timer) {
        clearInterval(timer);
      }
    };
  }, [active, trailKey, day, today, loadTrail]);
  const trail = trailState?.key === trailKey ? trailState.trail : null;
  const trailLoading = trailKey !== null && trailState?.key !== trailKey;

  /*
   * The trip on the picked lorry, if any: its planned road (read once) cut at
   * its route marker, and its distances — the trip's own tracking, re-read at
   * the unit list's pace while the unit is picked and this view is on show.
   */
  const unitTrip = selected?.trip ?? null;
  const unitTripId = unitTrip?.id ?? null;
  const unitTracking = useTripTracking(active ? unitTripId : null, POLL_MS);
  const { split: tripSplit } = useRouteSplit(unitTripId, unitTracking.progress);
  const tripRoute = unitTripId ? (tripSplit ?? null) : null;
  const onTripLine = tripRoute !== null;
  const tripPath = tripRoute?.path ?? null;
  const tripEnds = useMemo<LatLng[]>(
    () => (tripPath ? [tripPath[0], tripPath[tripPath.length - 1]] : []),
    [tripPath],
  );
  /* The trip road's bounding box — enough to frame all of it. */
  const tripBounds = useMemo<LatLng[]>(() => boundsOf(tripPath), [tripPath]);

  /*
   * Solo: picking a unit narrows the map to it — the web panel's "Showing X
   * only · Show all lorries". "Show all" brings the others back and leaves
   * the picked unit's card open.
   */
  const [soloPlate, setSoloPlate] = useState<string | null>(null);
  const allMarkers = useMemo<FleetVehicle[]>(
    () =>
      // A unit with no fix yet (a phone that has never reported) is listed, not drawn.
      visible.filter(d => isPlottable(d.location)).map(d => ({
        id: unitIdOf(d),
        // The plate under the truck — a phone off any lorry, its driver's name.
        registration: unitTitle(d),
        position: { latitude: d.location!.lat, longitude: d.location!.lng },
        tone: unitTone(unitMotion(d), d.stale),
        // A silent unit is only its last known spot: grey, facing north, labelled.
        heading: d.stale ? 0 : d.heading,
        // A phone keeps its handset badge even quiet — beside its lorry's box
        // the office must still tell which unit fell silent.
        source: unitKind(d) === 'phone' ? 'app' : d.stale ? 'last-known' : 'tracker',
        note: d.stale ? noSignalNote(d.lastSeenAt ?? d.reportedAt) : null,
      })),
    [visible],
  );
  const { items: markers, solo: soloMarker } = useMemo(
    () => narrowToSolo(allMarkers, soloPlate),
    [allMarkers, soloPlate],
  );

  /*
   * The picked unit's route history for the day — every drive and numbered
   * stop, the movement log a trip's history uses — open by default, as on
   * the web panel; re-read once a minute while it is still running. Closed,
   * the map goes back to the day's raw trail.
   */
  const [historyOpen, setHistoryOpen] = useState(true);
  const historySubject = useMemo<RouteHistorySubject | null>(() => {
    const unit = parseUnitId(plate);
    if (!active || !historyOpen || !unit) {
      return null;
    }
    // A phone's day at `trackers/phone/<driverId>/route-history`, a box's by its plate.
    return unit.kind === 'phone'
      ? { kind: 'phone', driverId: unit.key, day }
      : { kind: 'unit', registration: unit.key, day };
  }, [active, historyOpen, plate, day]);
  const routeHistory = useRouteHistory(historySubject);
  const history = routeHistory.history;
  const historyKey = plate ? `${plate}:${day}` : null;
  const showHistory = historyOpen && plate !== null;
  const historyDrawn = showHistory && history !== null && history.path.length > 1;
  const historyMapStops = useMemo<MapStop[]>(
    () => (showHistory && history ? historyStops(history.stops, NO_HALTS, Date.now()) : NO_STOPS),
    [showHistory, history],
  );

  /* The stop whose card is open — remembered with its unit and day, numbered per pick. */
  const [pick, setPick] = useState<{ key: string; stop: string; seq: number } | null>(null);
  const pickSeq = useRef(0);

  /*
   * The drawn history's GPS points while "Show GPS points" is on; a tapped
   * dot opens its card in place of the unit's (and of a stop's).
   */
  const [showPoints, setShowPoints] = useShowGpsPoints();
  const historySignals = historyDrawn ? (history?.signals ?? null) : null;
  const drawnSignals = showPoints ? historySignals : null;
  const [pointPick, setPointPick] = useState<{
    key: string;
    point: MapSignalPoint;
    seq: number;
  } | null>(null);
  const pickedPoint =
    pointPick &&
    pointPick.key === historyKey &&
    drawnSignals?.points.some(p => sameDot(p, pointPick.point))
      ? pointPick.point
      : null;
  const onSignalPress = useCallback(
    (point: MapSignalPoint | null) => {
      if (!point || !historyKey) {
        setPointPick(null);
        return;
      }
      setPick(null);
      pickSeq.current += 1;
      setPointPick({ key: historyKey, point, seq: pickSeq.current });
      setSnap('peek');
    },
    [historyKey, setSnap],
  );
  const closePoint = useCallback(() => setPointPick(null), []);
  const pickedStop = useMemo(
    () =>
      pick && pick.key === historyKey
        ? (historyMapStops.find(st => st.key === pick.stop) ?? null)
        : null,
    [pick, historyKey, historyMapStops],
  );
  const pickedIndex = pickedStop ? historyMapStops.indexOf(pickedStop) : -1;
  const pickStop = useCallback(
    (stop: MapStop) => {
      if (!historyKey) {
        return;
      }
      pickSeq.current += 1;
      setPick({ key: historyKey, stop: stop.key, seq: pickSeq.current });
      // One card at a time: a stop closes a GPS point's.
      setPointPick(null);
      setSnap('peek');
    },
    [historyKey, setSnap],
  );
  const pickHistoryStop = useCallback(
    (stop: RouteHistoryStop) => {
      const found = historyMapStops.find(
        st => st.number === stop.number && st.startedAt === stop.startedAt,
      );
      if (found) {
        pickStop(found);
      }
    },
    [historyMapStops, pickStop],
  );
  const onPinPress = useCallback(
    (pin: MapPin) => {
      const stop = historyMapStops.find(st => st.key === pin.id);
      if (stop) {
        pickStop(stop);
      }
    },
    [historyMapStops, pickStop],
  );
  const closeStop = useCallback(() => setPick(null), []);

  /* The day's readings, timed — so a silence reads as a hole, not a road. */
  const trailPath = useMemo<PathPoint[]>(
    () =>
      (trail?.points ?? []).map(p => ({
        latitude: p.lat,
        longitude: p.lng,
        t: Date.parse(p.at),
      })),
    [trail],
  );
  /*
   * The unit's line in its two colours: completed — the route history when
   * drawn, else the day's trail (a unit on a trip: the trip's planned road up
   * to the lorry instead) — and, on a trip, to complete: its planned road on
   * to the drop. A unit with no trip has only the completed colour.
   */
  const dayTrailDrawn = !onTripLine && trailPath.length > 1;
  const twoTone = useMemo(
    () =>
      twoToneLine({
        driven: historyDrawn && history ? history.path : dayTrailDrawn ? trailPath : null,
        route: tripRoute,
      }),
    [historyDrawn, history, dayTrailDrawn, trailPath, tripRoute],
  );
  /* The stops numbered in the order they happened — the list says the same. */
  const stopNos = useMemo(
    () => stopNumbers(trail?.stops ?? [], stop => stop.startedAt),
    [trail],
  );
  const pins = useMemo<MapPin[]>(() => {
    const list: MapPin[] = [];
    // The trip's two ends, green and red, as every trip map pins them.
    if (tripEnds.length === 2) {
      list.push(
        { id: `pickup:${unitTripId}`, position: tripEnds[0], kind: 'pickup' },
        { id: `drop:${unitTripId}`, position: tripEnds[1], kind: 'drop' },
      );
    }
    // The history's numbered stops — they match the list in the sheet.
    if (historyDrawn) {
      for (const stop of historyMapStops) {
        list.push({
          id: stop.key,
          position: { latitude: stop.lat, longitude: stop.lng },
          kind: stop.ongoing ? 'stopLive' : 'stop',
          number: stop.number,
          label: stopLabel(stop),
        });
      }
      return list;
    }
    if (!trail || !trailPath.length) {
      return list;
    }
    // The day's trail's ends — only while the trail is the line on the map.
    if (dayTrailDrawn) {
      list.push({
        id: `start:${trailKey}`,
        position: trailPath[0],
        kind: 'trailStart',
        color: LINE_COLOURS.completed,
      });
      // Today the truck marks where it is now; a past day needs its own end.
      if (day !== today) {
        list.push({
          id: `end:${trailKey}`,
          position: trailPath[trailPath.length - 1],
          kind: 'trailEnd',
          color: LINE_COLOURS.completed,
        });
      }
    }
    trail.stops.forEach((stop, index) => {
      list.push({
        id: `stop:${trailKey}:${stop.startedAt}`,
        position: { latitude: stop.lat, longitude: stop.lng },
        kind: stop.ongoing ? 'stopLive' : 'stop',
        number: stopNos[index],
        label: `${describeDuration(stop.minutes * 60)}${stop.ongoing ? ' · now' : ''}`,
      });
    });
    return list;
  }, [
    trail,
    trailPath,
    trailKey,
    dayTrailDrawn,
    day,
    today,
    tripEnds,
    unitTripId,
    stopNos,
    historyDrawn,
    historyMapStops,
  ]);

  /*
   * Frame the units on show; once one is picked, frame its route history
   * when drawn (the driven line and its stops — the trip road only faded
   * under it), else the day's path. A unit on a trip without a history frames
   * the day's path and the whole trip road together, as soon as the road is
   * in (and again once the day's path joins it).
   */
  const hasTrail = Boolean(trail) && trailPath.length > 1;
  const onTripFrame = selected !== null && tripBounds.length === 2;
  const historyFrame = useMemo<LatLng[] | undefined>(
    () =>
      historyDrawn && history
        ? [
            ...boundsOf(history.path),
            ...history.stops.map(st => ({ latitude: st.lat, longitude: st.lng })),
          ]
        : undefined,
    [historyDrawn, history],
  );
  const fitKey = useMemo(() => {
    if (selected) {
      if (historyDrawn) {
        return `units:history:${historyKey}`;
      }
      if (onTripFrame) {
        return `units:trip:${unitTripId}:${trailKey}:${hasTrail ? 'trail' : 'road'}`;
      }
      return hasTrail ? `units:trail:${trailKey}` : null;
    }
    if (!markers.length) {
      return null;
    }
    // Which units are on show, not where — see the trips view.
    return `units:${markers
      .map(m => m.id)
      .sort()
      .join('|')}`;
  }, [selected, historyDrawn, historyKey, onTripFrame, unitTripId, hasTrail, trailKey, markers]);
  const fitCoordinates = useMemo<LatLng[] | undefined>(() => {
    if (!selected) {
      return undefined;
    }
    if (historyFrame) {
      return historyFrame;
    }
    if (onTripFrame) {
      return [...trailPath, ...tripBounds];
    }
    return trailPath.length > 1 ? trailPath : undefined;
  }, [selected, historyFrame, onTripFrame, trailPath, tripBounds]);

  const select = useCallback(
    (device: TrackerDevice, fromList: boolean) => {
      setSelectedPlate(unitIdOf(device));
      setSoloPlate(unitIdOf(device));
      setPick(null);
      setPointPick(null);
      setSnap('peek');
      const at = device.location;
      if (isPlottable(at)) {
        setTimeout(
          () => mapRef.current?.focusOn({ latitude: at.lat, longitude: at.lng }, fromList),
          160,
        );
      }
    },
    [mapRef, setSnap],
  );
  const clearSelection = useCallback(() => {
    setSelectedPlate(null);
    setSoloPlate(null);
    setPick(null);
    setPointPick(null);
  }, []);

  /* "Show all lorries": the other units back on the map, framed with what is drawn. */
  const frameAll = useRef<LatLng[]>([]);
  frameAll.current = [...allMarkers.map(m => m.position), ...(historyFrame ?? [])];
  const showAll = useCallback(() => {
    setSoloPlate(null);
    setTimeout(() => mapRef.current?.fitTo(frameAll.current), 120);
  }, [mapRef]);

  const area = useAreaName(selected?.location ?? null);

  const chips = useMemo<ChipSpec<UnitFilter>[]>(
    () => UNIT_FILTERS.map(f => ({ ...f, count: counts[f.key] })),
    [counts],
  );
  const sourceChips = useMemo<ChipSpec<UnitSource>[]>(
    () =>
      SOURCE_FILTERS.map(f => ({
        ...f,
        count: sources[f.key],
        icon: f.key === 'phone' ? ('smartphone' as const) : f.key === 'tracker' ? ('signal' as const) : undefined,
      })),
    [sources],
  );

  const clearFilters = useCallback(() => {
    setFilter('all');
    setSource('all');
    setQuery('');
  }, []);

  const legend = useMemo(
    () =>
      historyDrawn && history
        ? historyLegend(historyFacts(twoTone.toComplete.length > 1, historyMapStops.length))
        : undefined,
    [historyDrawn, history, twoTone, historyMapStops.length],
  );

  // "Play route": the fleet replay on this lorry alone, for this day — pushed,
  // so this screen keeps its own picture behind it.
  const onPlay = useMemo(() => {
    const unit = parseUnitId(plate);
    if (!unit || !plate) {
      return null;
    }
    // A box by its plate (as before); a phone by its unit id.
    return unit.kind === 'tracker'
      ? () => navigation.push('LiveFleetMap', { view: 'replay', plate: unit.key, day })
      : () => navigation.push('LiveFleetMap', { view: 'replay', unit: plate, day });
  }, [plate, day, navigation]);

  return {
    subtitle: summary
      ? `${summary.total} units · ${summary.moving} moving${
          summary.notReporting ? ` · ${summary.notReporting} not reporting` : ''
        }`
      : 'Loading trackers…',
    // A first read that failed says so — not a LOADING chip that never changes.
    live: !data ? (loadError ? 'offline' : 'loading') : loadError ? 'offline' : 'live',
    markers,
    lines: NO_LINES,
    twoTone,
    pins,
    onPinPress: historyDrawn ? onPinPress : undefined,
    highlightedPinId: pickedStop?.key ?? null,
    focusStop:
      pickedStop && pick
        ? {
            key: `${pickedStop.key}#${pick.seq}`,
            position: { latitude: pickedStop.lat, longitude: pickedStop.lng },
          }
        : null,
    signals: drawnSignals,
    pickedSignal: pickedPoint,
    onSignalPress: drawnSignals ? onSignalPress : undefined,
    focusPoint:
      pickedPoint && pointPick
        ? {
            key: `${pickedPoint.at}#${pointPick.seq}`,
            position: { latitude: pickedPoint.lat, longitude: pickedPoint.lng },
          }
        : null,
    legend,
    fitKey,
    fitCoordinates,
    allCoordinates: [
      ...allMarkers.map(m => m.position),
      ...(historyFrame ?? trailPath),
      ...tripBounds,
    ],
    selectedId: selected ? unitIdOf(selected) : null,
    onSelectMarker: id => {
      const device = findUnit(devices, id);
      if (device) {
        select(device, false);
      }
    },

    // A picked unit on a trip: the trip's covered / remaining / total legend
    // floats under the bar, as on "Trips on the road" — and the way back to
    // every unit while the map shows this one alone.
    topExtras: selected ? (
      (tripRoute && unitTracking.distance) || soloMarker ? (
        <>
          {tripRoute && unitTracking.distance ? (
            <RouteLegend distance={unitTracking.distance} style={styles.routeLegend} />
          ) : null}
          {soloMarker ? (
            <SoloChip
              label={soloMarker.registration}
              onShowAll={showAll}
              style={tripRoute && unitTracking.distance ? styles.soloSpaced : null}
            />
          ) : null}
        </>
      ) : null
    ) : (
      <>
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search plate, driver or mobile"
          accessibilityLabel="Search by registration, driver or mobile"
        />
        {/* Which kind of unit: every one, the WheelsEye boxes, the drivers' phones. */}
        <ChipRow chips={sourceChips} active={source} onPress={setSource} style={styles.chipRow} />
        <ChipRow chips={chips} active={filter} onPress={setFilter} style={styles.chipRow} />
      </>
    ),

    sheetHeader:
      showHistory && selected ? (
        <HistorySheetHeader
          subject={`${unitTitle(selected)}${
            unitKind(selected) === 'phone' && selected.registration ? ' · Driver mobile' : ''
          } · ${dayLabel(day, today)}`}
          history={history}
          loading={routeHistory.loading}
          onClose={() => {
            setHistoryOpen(false);
            setPick(null);
            setPointPick(null);
          }}
          showPoints={showPoints}
          onShowPoints={setShowPoints}
        />
      ) : (
        <UnitsHeader summary={summary} />
      ),

    sheetBody:
      showHistory && selected ? (
        <HistorySheetBody
          history={history}
          loading={routeHistory.loading}
          error={routeHistory.error}
          missing={routeHistory.missing}
          onRetry={routeHistory.retry}
          kind="unit"
          picked={pickedStop ? pickedStop.number : null}
          onPickStop={pickHistoryStop}
          onPlay={onPlay}
          hasRoad={twoTone.toComplete.length > 1}
        />
      ) : (
        <>
          {loadError && data ? (
            <View style={styles.alert} accessibilityRole="alert">
              <Icon name="alert-triangle" size={12} color={palette.redDark} />
              <Text style={styles.alertText}>{loadError}</Text>
            </View>
          ) : null}

          {data && !data.configured ? (
            <View style={styles.warn}>
              <Text style={styles.warnText}>
                No GPS account is set up. Add the WheelsEye token in Settings → Integrations on
                the web panel, or paste a unit’s tracking link on a vehicle.
              </Text>
            </View>
          ) : null}

          {selected ? (
            <StopsSection
              plate={unitTitle(selected)}
              day={day}
              today={today}
              trail={trail}
              loading={trailLoading}
            />
          ) : null}

          <Text style={styles.section}>{`UNITS · ${visible.length}`}</Text>

          <ListState
            loading={!data && !loadError}
            error={data ? null : loadError}
            empty={Boolean(data) && devices.length === 0}
            what="GPS units"
            emptyIcon="signal"
            emptyHint="Units appear here once the tracking account reports them."
            onRetry={() => {
              // The spinner while it asks — the error stayed put until the answer came.
              setLoadError(null);
              refresh();
            }}
          />

          {data && devices.length > 0 && visible.length === 0 ? (
            <NoMatch onClear={clearFilters} what="units" />
          ) : null}

          {visible.map(device => (
            <UnitCard
              key={unitIdOf(device)}
              device={device}
              appStatus={freshestStatus(device.appStatus, polledAt, liveStatuses, {
                tripId: device.trip?.id ?? null,
                registration: device.trip ? device.registration : null,
              })}
              selected={unitIdOf(device) === selectedPlate}
              query={query}
              onPress={() => select(device, true)}
            />
          ))}

          {untracked.length > 0 ? (
            <View style={styles.untracked}>
              <Text style={styles.untrackedTitle}>
                {`NO WHEELSEYE UNIT (${untracked.length})`}
              </Text>
              <View style={styles.untrackedRow}>
                {untracked.map(v => (
                  <View key={v.id} style={styles.untrackedChip}>
                    <Text style={styles.untrackedText}>{v.registration}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </>
      ),

    card: pickedStop ? (
      <StopDetailCard
        stop={pickedStop}
        total={historyMapStops.length}
        onPrev={pickedIndex > 0 ? () => pickStop(historyMapStops[pickedIndex - 1]) : null}
        onNext={
          pickedIndex >= 0 && pickedIndex < historyMapStops.length - 1
            ? () => pickStop(historyMapStops[pickedIndex + 1])
            : null
        }
        onClose={closeStop}
      />
    ) : pickedPoint ? (
      <SignalPointCard point={pickedPoint} onClose={closePoint} />
    ) : selected ? (
      <SelectedUnitCard
        device={selected}
        appStatus={freshestStatus(selected.appStatus, polledAt, liveStatuses, {
          tripId: selected.trip?.id ?? null,
          registration: selected.trip ? selected.registration : null,
        })}
        twins={twins}
        onTwin={twin => select(twin, false)}
        area={area}
        day={day}
        today={today}
        onDay={setDay}
        trail={trail}
        trailLoading={trailLoading}
        history={data?.history !== false}
        historyOpen={showHistory}
        historyStops={history ? history.stops.length : null}
        onStops={() => setSnap('half')}
        trip={unitTrip}
        onTrip={
          unitTrip
            ? () => navigation.navigate('TripDetails', { tripId: unitTrip.id })
            : undefined
        }
        onVehicle={
          selected.vehicleId
            ? () => navigation.navigate('VehicleDetails', { vehicleId: selected.vehicleId as string })
            : undefined
        }
        onRouteHistory={() => {
          setPick(null);
          setPointPick(null);
          setHistoryOpen(open => !open);
        }}
        onClose={clearSelection}
      />
    ) : null,

    refreshing: showHistory ? routeHistory.refreshing || refreshing : refreshing,
    onRefresh: showHistory
      ? () => {
          refresh();
          routeHistory.refresh();
        }
      : refresh,
    onBack: () => {
      if (pickedStop) {
        closeStop();
        return true;
      }
      if (pickedPoint) {
        closePoint();
        return true;
      }
      if (selectedPlate) {
        clearSelection();
        return true;
      }
      return false;
    },
    onUserGesture: () => undefined,
  };
}

/* ================================================================ pieces */

const SUMMARY: Array<{ key: keyof TrackersResponse['summary']; label: string; color: string }> = [
  { key: 'moving', label: 'Moving', color: GREEN_TEXT },
  { key: 'idling', label: 'Idling', color: MOTION_COLOURS.idling.colour },
  { key: 'parked', label: 'Parked', color: MOTION_COLOURS.parked.colour },
  { key: 'notReporting', label: 'No signal', color: MOTION_COLOURS.not_reporting.colour },
];

/** The four counts — every unit, boxes and phones, as the chips file them. */
const UnitsHeader: React.FC<{ summary: TrackersResponse['summary'] | null }> = memo(({ summary }) => (
  <View style={styles.summary}>
    {SUMMARY.map((cell, index) => (
      <View
        key={cell.key}
        style={[styles.summaryCell, index > 0 ? styles.summaryRule : null]}
        accessible
        accessibilityLabel={`${summary ? summary[cell.key] : 'Loading'} ${cell.label}`}
      >
        <Text style={[styles.summaryValue, { color: cell.color }]}>
          {summary ? summary[cell.key] : '–'}
        </Text>
        <Text style={styles.summaryLabel} numberOfLines={1}>
          {cell.label}
        </Text>
      </View>
    ))}
  </View>
));

/** "Driver mobile" with a handset, or the box's provider ("WheelsEye") with its signal. */
const SourceTag: React.FC<{ device: TrackerDevice }> = memo(({ device }) => {
  const phone = unitKind(device) === 'phone';
  return (
    <View
      style={[styles.sourceTag, phone ? styles.sourceTagPhone : styles.sourceTagBox]}
      accessible
      accessibilityLabel={phone ? 'Tracked by the driver’s phone' : 'The lorry’s GPS unit'}
    >
      <Icon
        name={phone ? 'smartphone' : 'signal'}
        size={9}
        color={phone ? palette.goldText : GREEN_TEXT}
      />
      <Text style={[styles.sourceTagText, phone ? styles.sourceTagTextPhone : null]} numberOfLines={1}>
        {unitSourceName(device)}
      </Text>
    </View>
  );
});

/** One unit in the list — the web panel's device card. */
const UnitCard: React.FC<{
  device: TrackerDevice;
  selected: boolean;
  onPress: () => void;
  /** The driver app on this lorry's trip, when it has one. */
  appStatus?: DriverAppStatus | null;
  /** What is typed in the search — its match is lit up in the plate. */
  query?: string;
}> = memo(
  ({ device, selected, onPress, appStatus, query = '' }) => {
    const motion = unitMotion(device);
    const tone = FLEET_TONE[unitTone(motion, device.stale)];
    const speed = unitSpeed(device);
    const phone = unitKind(device) === 'phone';
    const facts = [
      speed !== null ? `${speed} km/h` : null,
      motion !== 'moving' && device.stoppedForSec != null
        ? `stood ${describeDuration(device.stoppedForSec)}`
        : null,
      // The unit's own odometer for the day — not a trip's distance.
      typeof device.todayKm === 'number' ? `${formatKm(device.todayKm)} today` : null,
      device.stale || typeof device.ageSec !== 'number'
        ? null
        : `${describeDuration(device.ageSec)} ago`,
      // A phone: how sure its fix is, and how much battery is left.
      phone ? accuracyText(device.accuracyM) : null,
      phone && batteryText(device.battery) ? `battery ${batteryText(device.battery)}` : null,
    ].filter(Boolean);
    // Quiet: since when, and which unit fell silent.
    const quiet = device.stale
      ? `${noSignalSince(device.lastSeenAt ?? device.reportedAt)} · ${
          phone ? 'Driver mobile' : 'GPS unit'
        }`
      : null;
    const subtitle = unitSubtitle(device);
    return (
      <Card
        padding={12}
        onPress={onPress}
        accentColor={selected ? palette.gold : tone.color}
        accentWidth={3}
        accessibilityLabel={`${unitTitle(device)}${phone ? ', driver mobile' : ''}, ${
          quiet ?? MOTION_TEXT[motion].short
        }. Show on the map`}
      >
        <View style={styles.unitHead}>
          <View style={styles.unitTitleRow}>
            <SearchHighlight
              text={unitTitle(device)}
              query={query}
              style={styles.unitPlate}
              numberOfLines={1}
            />
            <SourceTag device={device} />
          </View>
          <StatusPill
            label={MOTION_TEXT[motion].short.toUpperCase()}
            kind={pillKindOf(device)}
          />
        </View>
        {subtitle ? (
          <SearchHighlight
            text={subtitle}
            query={subtitleQuery(device, query)}
            style={styles.unitWhose}
            numberOfLines={1}
          />
        ) : null}
        <Text style={styles.unitFacts}>{facts.join(' · ')}</Text>
        {quiet ? <Text style={styles.unitQuiet}>{quiet}</Text> : null}
        <DriverAppStatusLine status={appStatus} style={styles.unitApp} />
        {!phone && device.matched === false ? (
          <Text style={styles.unitWarn}>
            Not in fleet — add vehicle {device.registration} to link it
          </Text>
        ) : null}
      </Card>
    );
  },
);

/** The picked unit: live facts, and the day to show its trail for. */
const SelectedUnitCard: React.FC<{
  device: TrackerDevice;
  /** A phone's app — open, background, quiet — and what is against it. */
  appStatus?: DriverAppStatus | null;
  /** The lorry's other units — "Switch to WheelsEye / Driver mobile". */
  twins?: readonly TrackerDevice[];
  onTwin?: (twin: TrackerDevice) => void;
  area: string | null | undefined;
  day: string;
  today: string;
  onDay: (day: string) => void;
  trail: TrackerTrail | null;
  trailLoading: boolean;
  history: boolean;
  /** The day's route history is open — the sheet has it, so the trail block steps aside. */
  historyOpen: boolean;
  /** How many stops the open history has (null while it loads). */
  historyStops: number | null;
  onStops: () => void;
  /** The trip on this lorry now — a chip that opens it. */
  trip?: TrackerDevice['trip'];
  onTrip?: () => void;
  onVehicle?: () => void;
  /** Opens or closes the day's route history on the map and in the sheet. */
  onRouteHistory: () => void;
  onClose: () => void;
}> = memo(
  ({
    device,
    appStatus,
    twins = NO_TWINS,
    onTwin,
    area,
    day,
    today,
    onDay,
    trail,
    trailLoading,
    history,
    historyOpen,
    historyStops: historyStopCount,
    onStops,
    trip,
    onTrip,
    onVehicle,
    onRouteHistory,
    onClose,
  }) => {
    const [picking, setPicking] = useState(false);
    const speed = unitSpeed(device);
    const yesterday = shiftDay(today, -1);
    const custom = day !== today && day !== yesterday;
    const points = trail?.points ?? [];
    const phone = unitKind(device) === 'phone';
    const whose = unitSubtitle(device);

    return (
      <View style={[floating.card, styles.selCard]}>
        <View style={styles.selHead}>
          <View style={styles.selTitle}>
            <Text style={styles.selPlate}>{unitTitle(device)}</Text>
            <View style={[styles.pillSpacer, styles.selSource]}>
              <SourceTag device={device} />
            </View>
            <View style={styles.pillSpacer}>
              <StatusPill label={unitMotionLabel(device).toUpperCase()} kind={pillKindOf(device)} />
            </View>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={s(10)}
            accessibilityRole="button"
            accessibilityLabel="Close unit details"
            style={styles.close}
          >
            <Icon name="x" size={14} color={palette.slate500} />
          </Pressable>
        </View>

        {trip && onTrip ? (
          <Pressable
            onPress={onTrip}
            hitSlop={s(6)}
            accessibilityRole="button"
            accessibilityLabel={`On trip ${trip.reference}. Open the trip`}
            style={({ pressed }) => [styles.tripChip, pressed ? styles.pressed : null]}
          >
            <Text style={styles.tripChipText} numberOfLines={1}>
              {`On trip ${trip.reference}`}
            </Text>
            <Icon name="chevron-right" size={11} color={GREEN_TEXT} />
          </Pressable>
        ) : null}

        {/* A phone: whose — name and mobile. */}
        {whose ? (
          <View style={styles.selArea}>
            <Icon name="smartphone" size={11} color={palette.gold} />
            <Text style={styles.selAreaText} numberOfLines={1}>
              {whose}
            </Text>
          </View>
        ) : null}

        <View style={styles.selArea}>
          <Icon name="map-pin" size={11} color={palette.gold} />
          <Text style={styles.selAreaText} numberOfLines={1}>
            {area === undefined
              ? (device.place ?? 'Locating…')
              : (area ?? device.place ?? 'Area unavailable')}
          </Text>
        </View>

        {/* The lorry's other units — its box, or the phone(s) on it. */}
        {twins.length && onTwin ? (
          <View style={styles.switchRow}>
            {twins.map(twin => (
              <Pressable
                key={unitIdOf(twin)}
                onPress={() => onTwin(twin)}
                hitSlop={s(4)}
                accessibilityRole="button"
                accessibilityLabel={switchLabel(twin, twins)}
                style={({ pressed }) => [styles.switchChip, pressed ? styles.pressed : null]}
              >
                <Icon name="arrow-up-down" size={11} color={palette.navy} />
                <Text style={styles.switchText} numberOfLines={1}>
                  {switchLabel(twin, twins)}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {phone ? (
          <>
            {/* A phone knows no ignition — where it points, how sure its fix is, its battery. */}
            <View style={styles.stats}>
              <Stat label="SPEED" value={`${speed ?? 0} km/h`} />
              <Stat label="HEADING" value={headingText(device.heading) ?? '—'} />
              <Stat label="LAST READING" value={clockTime(device.lastSeenAt ?? device.reportedAt)} />
            </View>
            <View style={styles.stats}>
              <Stat
                label="TODAY"
                value={typeof device.todayKm === 'number' ? formatKm(device.todayKm) : '—'}
              />
              <Stat label="ACCURACY" value={accuracyText(device.accuracyM) ?? '—'} />
              <Stat label="BATTERY" value={batteryText(device.battery) ?? '—'} />
            </View>
            <DriverAppStatusLine status={appStatus} style={styles.selApp} />
          </>
        ) : (
          <>
            <View style={styles.stats}>
              <Stat label="SPEED" value={`${speed ?? 0} km/h`} />
              <Stat
                label="IGNITION"
                value={device.ignition == null ? '—' : device.ignition ? 'On' : 'Off'}
              />
              <Stat label="LAST READING" value={clockTime(device.reportedAt)} />
            </View>
            <Text style={styles.device} numberOfLines={1}>
              {[
                device.provider ? `via ${device.provider}` : null,
                device.deviceNumber ? `Device ${device.deviceNumber}` : null,
                device.basis === 'track' ? 'motion from its own track' : 'motion as reported',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </>
        )}
        {device.stale ? (
          <Text style={styles.staleNote}>
            {noSignalSince(device.lastSeenAt ?? device.reportedAt)} — no reading for{' '}
            {describeDuration(device.ageSec ?? 0)};{' '}
            {phone
              ? 'the phone may be off or out of network, or the SMT Driver app closed.'
              : 'the unit may be unpowered or out of network.'}{' '}
            Shown at its last known spot.
          </Text>
        ) : unitMotion(device) !== 'moving' && device.stoppedForSec != null ? (
          <Text style={styles.standing}>Standing for {describeDuration(device.stoppedForSec)}</Text>
        ) : null}

        <View style={styles.divider} />

        {/* Which day's path to draw: today, yesterday, or any day before. */}
        <View style={styles.dayRow}>
          <Text style={styles.dayTitle}>TRAIL</Text>
          <DayChip label="Today" on={day === today} onPress={() => onDay(today)} />
          <DayChip label="Yesterday" on={day === yesterday} onPress={() => onDay(yesterday)} />
          {Platform.OS === 'ios' ? (
            // iOS: the compact picker is its own chip and opens the calendar.
            <View style={styles.iosPicker}>
              <DateTimePicker
                value={toValidDate(`${day}T12:00:00`)}
                mode="date"
                display="compact"
                maximumDate={new Date()}
                onChange={(_, picked) => picked && onDay(dayOf(picked))}
                accessibilityLabel="Pick a day"
              />
            </View>
          ) : (
            <DayChip
              label={custom ? dayLabel(day, today) : 'Pick day'}
              icon="calendar-days"
              on={custom}
              onPress={() => setPicking(true)}
            />
          )}
        </View>
        {picking && Platform.OS === 'android' ? (
          <DateTimePicker
            value={toValidDate(`${day}T12:00:00`)}
            mode="date"
            display="default"
            maximumDate={new Date()}
            onChange={(event, picked) => {
              setPicking(false);
              if (event.type === 'set' && picked) {
                onDay(dayOf(picked));
              }
            }}
          />
        ) : null}

        {historyOpen ? (
          <Text style={styles.trailNote}>
            The day’s route history is on the map — its drives and stops are in the list below.
          </Text>
        ) : trailLoading ? (
          <Text style={styles.trailNote}>Loading trail…</Text>
        ) : trail && points.length > 0 ? (
          <>
            <View style={styles.stats}>
              <Stat label="DISTANCE" value={formatKm(trail.distanceKm)} />
              <Stat label="MOVING" value={describeDuration(trail.movingMinutes * 60)} />
              <Stat
                label="TOP SPEED"
                value={
                  typeof trail.maxSpeedKmph === 'number'
                    ? `${trail.maxSpeedKmph} km/h`
                    : '—'
                }
              />
            </View>
            <Text style={styles.trailNote}>
              {`${points.length} readings · ${clockTime(points[0].at)} – ${clockTime(
                points[points.length - 1].at,
              )}`}
            </Text>
          </>
        ) : (
          <Text style={styles.trailNote}>
            {history
              ? 'No readings stored for this day.'
              : 'Trail history is unavailable — the telemetry store is not connected.'}
          </Text>
        )}

        <View style={styles.actions}>
          {historyOpen ? (
            <CardAction
              icon="pause"
              label={
                historyStopCount === null
                  ? 'Stops'
                  : `${historyStopCount} ${historyStopCount === 1 ? 'stop' : 'stops'}`
              }
              onPress={onStops}
              disabled={!historyStopCount}
            />
          ) : (
            <CardAction
              icon="pause"
              label={trail ? `${trail.stops.length} ${trail.stops.length === 1 ? 'stop' : 'stops'}` : 'Stops'}
              onPress={onStops}
              disabled={!trail || trail.stops.length === 0}
            />
          )}
          <CardAction
            icon="truck"
            label="Vehicle"
            onPress={onVehicle ?? (() => undefined)}
            disabled={!onVehicle}
            style={styles.actionSpacer}
          />
        </View>
        {/*
          Its own full-width row, as on the web panel's unit card: third in a
          row of three it had ~50 px of the mock for "Show route history" (93)
          and showed "Show r…" on every phone.
        */}
        <View style={styles.actionsRow}>
          <CardAction
            icon="history"
            label={historyOpen ? 'Hide history' : 'Show route history'}
            variant={historyOpen ? 'navy' : 'outline'}
            onPress={onRouteHistory}
          />
        </View>
      </View>
    );
  },
);

const DayChip: React.FC<{
  label: string;
  on: boolean;
  onPress: () => void;
  icon?: 'calendar-days';
}> = ({ label, on, onPress, icon }) => (
  <Pressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityState={{ selected: on }}
    style={[styles.dayChip, on ? styles.dayChipOn : null]}
  >
    {icon ? (
      <View style={styles.dayChipIcon}>
        <Icon name={icon} size={11} color={on ? palette.navy : palette.slate500} />
      </View>
    ) : null}
    <Text style={on ? styles.dayChipTextOn : styles.dayChipText}>{label}</Text>
  </Pressable>
);

/** The picked unit's stops for the day, at the top of the sheet's list. */
const StopsSection: React.FC<{
  plate: string;
  day: string;
  today: string;
  trail: TrackerTrail | null;
  loading: boolean;
}> = memo(({ plate, day, today, trail, loading }) => {
  const numbers = stopNumbers(trail?.stops ?? [], stop => stop.startedAt);
  return (
    <Card padding={12}>
      <Text style={styles.stopsTitle}>{`STOPS · ${plate} · ${dayLabel(day, today).toUpperCase()}`}</Text>
      {loading ? (
        <Text style={styles.trailNote}>Loading trail…</Text>
      ) : !trail || trail.stops.length === 0 ? (
        <Text style={styles.trailNote}>No stops recorded for this day.</Text>
      ) : (
        trail.stops.map((stop, index) => (
          <View key={stop.startedAt} style={[styles.stopRow, index > 0 ? styles.stopRowRule : null]}>
            {/* The same number, in the same colour, as the stop's pin on the map. */}
            <View
              style={[
                styles.stopNo,
                { backgroundColor: stop.ongoing ? STOP_COLOURS.ongoing : STOP_COLOURS.done },
              ]}
            >
              <Text style={styles.stopNoText}>{numbers[index]}</Text>
            </View>
            <Text style={styles.stopTime}>
              {`${clockTime(stop.startedAt)}${stop.ongoing ? ' – now' : ` – ${clockTime(stop.endedAt)}`}`}
            </Text>
            <Text style={[styles.stopLength, stop.engineOn ? styles.stopEngine : null]}>
              {`${describeDuration(stop.minutes * 60)}${stop.engineOn ? ' · engine on' : ''}`}
            </Text>
          </View>
        ))
      )}
    </Card>
  );
});

const styles = StyleSheet.create({
  chipRow: { marginTop: s(8) },
  routeLegend: { marginHorizontal: s(12) },
  soloSpaced: { marginTop: s(8) },
  pressed: { opacity: 0.8 },
  tripChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(6),
    paddingVertical: s(3),
    paddingLeft: s(8),
    paddingRight: s(5),
    borderRadius: radius.full,
    backgroundColor: palette.greenTint,
  },
  tripChipText: {
    ...font(9, '800', { color: GREEN_TEXT, letterSpacing: 0.2 }),
    marginRight: s(2),
  },

  summary: {
    flexDirection: 'row',
    paddingTop: s(2),
    paddingBottom: s(12),
    paddingHorizontal: s(8),
  },
  summaryCell: { flex: 1, alignItems: 'center', paddingHorizontal: s(2) },
  summaryRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: palette.border },
  summaryValue: font(16, '800', { lineHeight: 1.15 }),
  summaryLabel: { ...font(8.5, '700', { color: palette.slate500 }), marginTop: s(2) },

  section: {
    ...font(9.5, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(10),
  },
  alert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
  },
  alertText: {
    ...font(9.5, '700', { color: palette.redDark, lineHeight: 1.35 }),
    flex: 1,
    marginLeft: s(6),
  },
  warn: {
    marginBottom: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.goldTint,
  },
  warnText: font(9.5, '700', { color: palette.goldText, lineHeight: 1.4 }),

  unitHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  unitTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: s(8),
    minWidth: 0,
  },
  unitPlate: {
    ...font(12.5, '800', { color: palette.navy, letterSpacing: 0.5 }),
    flexShrink: 1,
    marginRight: s(6),
  },
  unitWhose: {
    ...font(9.5, '700', { color: palette.slate700 }),
    marginTop: s(4),
  },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    paddingVertical: s(1.5),
    paddingHorizontal: s(5),
    borderRadius: radius.full,
  },
  sourceTagBox: { backgroundColor: palette.greenTint },
  sourceTagPhone: { backgroundColor: palette.goldTint },
  sourceTagText: { ...font(8, '800', { color: GREEN_TEXT }), marginLeft: s(3) },
  sourceTagTextPhone: { color: palette.goldText },
  unitFacts: {
    ...font(9.5, '600', { color: palette.slate500, lineHeight: 1.35 }),
    marginTop: s(5),
  },
  unitWarn: { ...font(9, '700', { color: palette.goldText }), marginTop: s(5) },
  unitApp: { marginTop: s(4) },
  unitQuiet: {
    ...font(9.5, '800', { color: MOTION_COLOURS.not_reporting.colour }),
    marginTop: s(4),
  },

  untracked: {
    marginTop: s(6),
    paddingTop: s(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  untrackedTitle: font(8.5, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  untrackedRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(6) },
  untrackedChip: {
    marginRight: s(5),
    marginBottom: s(5),
    paddingVertical: s(2),
    paddingHorizontal: s(6),
    borderRadius: radius.xs,
    backgroundColor: palette.white,
  },
  untrackedText: font(8.5, '700', { color: palette.slate700 }),

  selCard: { paddingTop: s(11), paddingBottom: s(12), paddingHorizontal: s(12) },
  selHead: { flexDirection: 'row', alignItems: 'flex-start' },
  selTitle: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: -s(2),
    marginRight: s(8),
  },
  selPlate: {
    ...font(14, '800', { color: palette.navy, letterSpacing: 0.4 }),
    marginRight: s(8),
    marginVertical: s(2),
  },
  pillSpacer: { marginVertical: s(2) },
  selSource: { marginRight: s(6) },
  selApp: { marginTop: s(6) },
  switchRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(2) },
  switchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(4),
    marginRight: s(6),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
  },
  switchText: { ...font(9, '800', { color: palette.navy }), marginLeft: s(4) },
  close: {
    width: s(24),
    height: s(24),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selArea: { flexDirection: 'row', alignItems: 'center', marginTop: s(5) },
  selAreaText: { ...font(10, '700', { color: palette.navy }), flex: 1, marginLeft: s(5) },
  stats: { flexDirection: 'row', marginTop: s(9) },
  device: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(6) },
  staleNote: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.35 }),
    marginTop: s(6),
  },
  standing: { ...font(9, '700', { color: palette.slate700 }), marginTop: s(6) },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.divider,
    marginTop: s(10),
    marginBottom: s(9),
  },
  dayRow: { flexDirection: 'row', alignItems: 'center' },
  dayTitle: {
    ...font(8, '800', { color: palette.goldText, letterSpacing: 1 }),
    marginRight: s(8),
  },
  dayChip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(24),
    paddingHorizontal: s(9),
    marginRight: s(6),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
  },
  dayChipOn: { backgroundColor: palette.gold },
  dayChipIcon: { marginRight: s(4) },
  dayChipText: font(9, '700', { color: palette.slate700 }),
  dayChipTextOn: font(9, '800', { color: palette.navy }),
  iosPicker: { marginLeft: s(2) },
  trailNote: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.35 }),
    marginTop: s(7),
  },
  actions: { flexDirection: 'row', marginTop: s(11) },
  actionsRow: { flexDirection: 'row', marginTop: s(7) },
  actionSpacer: { marginLeft: s(7) },

  stopsTitle: font(8.5, '800', { color: palette.red, letterSpacing: 0.8 }),
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(7),
  },
  stopRowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.divider },
  stopNo: {
    width: s(18),
    height: s(18),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(8),
  },
  stopNoText: font(8.5, '800', { color: palette.white }),
  stopTime: { ...font(10, '700', { color: palette.navy }), flex: 1 },
  stopLength: font(9.5, '800', { color: palette.slate500 }),
  stopEngine: { color: palette.goldText },
});
