import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapLine, MapPath, MapPin } from '@components/common/FleetMap';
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
  unitTone,
  type PillKind,
} from '@utils/liveFleet';
import { formatKm } from '@utils/distance';
import {
  GAP_GREY,
  PATH_BLUE,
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

import { HistorySheetBody, HistorySheetHeader } from '../routeHistory/HistorySheet';
import { StopDetailCard } from '../routeHistory/StopDetailCard';
import { useRouteHistory, type RouteHistorySubject } from '../routeHistory/useRouteHistory';

import {
  UNIT_FILTERS,
  UNIT_TRAIL_COLOUR,
  UNIT_TRAIL_FAINT,
  boundsOf,
  dayLabel,
  dayOf,
  istToday,
  shiftDay,
  unitCounts,
  unitMatches,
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
  CardAction,
  ChipRow,
  SearchField,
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
 * A picked unit whose lorry is on a trip also shows that trip the way "Trips
 * on the road" does: the planned road in two colours (dark blue driven, yellow
 * to go) with its covered / remaining / total legend, and a chip that opens
 * the trip.
 *
 * Picking a unit narrows the map to it ("Showing X only · Show all
 * lorries") and opens its route history for the day, as the web panel does:
 * the driven line (dashed where guessed, grey dots across a hole, arrows
 * along it) with numbered stops over the trip road faded, the totals and
 * lists in the sheet, and a tapped stop's card in place of the unit's.
 * Closed, the map shows the day's raw trail again.
 */

/** A unit draws no planned road of its own — its trip's comes as `route`. */
const NO_LINES: MapLine[] = [];
/** A unit's day has no driver-logged halts to read reasons from. */
const NO_HALTS: TripHaltLike[] = [];
const NO_STOPS: MapStop[] = [];

/** The units report about once a minute; half that keeps the list honest. */
const POLL_MS = 30_000;
/** Today's trail keeps growing; re-read it at half the list's pace. */
const TRAIL_POLL_MS = POLL_MS * 2;

const pillKindOf = (device: TrackerDevice): PillKind =>
  unitTone(device.motion, device.stale) as PillKind;

export function useUnitsView(ctx: TrackingContext): TrackingViewModel {
  const { active, mapRef, setSnap, navigation } = ctx;

  const [data, setData] = useState<TrackersResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const inFlight = useRef(false);
  const load = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    try {
      setData(await trackingApi.trackers());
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
  const [query, setQuery] = useState('');
  const [selectedPlate, setSelectedPlate] = useState<string | null>(null);
  const [day, setDay] = useState(istToday);
  const today = istToday();

  const devices = useMemo(() => data?.devices ?? [], [data]);
  const counts = useMemo(() => unitCounts(devices), [devices]);
  const visible = useMemo(
    () => devices.filter(d => unitMatches(d, filter, query)),
    [devices, filter, query],
  );
  const selected = useMemo(
    () => visible.find(d => d.registration === selectedPlate) ?? null,
    [visible, selectedPlate],
  );

  /*
   * The picked unit's trail for the chosen day, stored with the key it was
   * loaded for — so a different lorry or day reads as "loading" by itself and
   * one lorry's path is never shown under another's plate.
   */
  const [trailState, setTrailState] = useState<{ key: string; trail: TrackerTrail | null } | null>(
    null,
  );
  const trailKey = selected ? `${selected.registration}:${day}` : null;
  const plate = selected?.registration ?? null;
  const loadTrail = useCallback(async () => {
    if (!plate || !trailKey) {
      return;
    }
    try {
      const trail = await trackingApi.trail(plate, day);
      setTrailState({ key: trailKey, trail });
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
      visible.map(d => ({
        id: d.registration,
        registration: d.registration,
        position: { latitude: d.location.lat, longitude: d.location.lng },
        tone: unitTone(d.motion, d.stale),
        heading: d.heading,
        // A silent box is only its last known spot.
        source: d.stale ? 'last-known' : 'tracker',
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
  const historySubject = useMemo<RouteHistorySubject | null>(
    () =>
      active && historyOpen && plate ? { kind: 'unit', registration: plate, day } : null,
    [active, historyOpen, plate, day],
  );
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
  const paths = useMemo<MapPath[]>(() => {
    if (historyDrawn && history) {
      return [
        {
          id: `history:${historyKey}`,
          points: history.path,
          breaks: history.breaks,
          color: PATH_BLUE,
          gapColor: GAP_GREY,
          arrows: true,
        },
      ];
    }
    return trailPath.length > 1
      ? [
          {
            id: `trail:${trailKey}`,
            points: trailPath,
            // Under a trip's road the day's trail steps back — thin and
            // see-through — so the two colours stay the line to read.
            faint: onTripLine ? { color: UNIT_TRAIL_FAINT, width: 2.5 } : null,
            gapColor: GAP_GREY,
            arrows: !onTripLine,
          },
        ]
      : [];
  }, [historyDrawn, history, historyKey, trailPath, trailKey, onTripLine]);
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
    list.push({
      id: `start:${trailKey}`,
      position: trailPath[0],
      kind: 'trailStart',
      color: UNIT_TRAIL_COLOUR,
    });
    // Today the truck marks where it is now; a past day needs its own end.
    if (day !== today && trailPath.length > 1) {
      list.push({
        id: `end:${trailKey}`,
        position: trailPath[trailPath.length - 1],
        kind: 'trailEnd',
        color: UNIT_TRAIL_COLOUR,
      });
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
      setSelectedPlate(device.registration);
      setSoloPlate(device.registration);
      setPick(null);
      setSnap('peek');
      setTimeout(
        () =>
          mapRef.current?.focusOn(
            { latitude: device.location.lat, longitude: device.location.lng },
            fromList,
          ),
        160,
      );
    },
    [mapRef, setSnap],
  );
  const clearSelection = useCallback(() => {
    setSelectedPlate(null);
    setSoloPlate(null);
    setPick(null);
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

  const summary = data?.summary;
  const clearFilters = useCallback(() => {
    setFilter('all');
    setQuery('');
  }, []);

  const legend = useMemo(
    () =>
      historyDrawn && history
        ? historyLegend(historyFacts(history, onTripLine, historyMapStops.length))
        : undefined,
    [historyDrawn, history, onTripLine, historyMapStops.length],
  );

  // "Play route": the fleet replay on this lorry alone, for this day — pushed,
  // so this screen keeps its own picture behind it.
  const onPlay = useMemo(
    () => (plate ? () => navigation.push('LiveFleetMap', { view: 'replay', plate, day }) : null),
    [plate, day, navigation],
  );

  return {
    subtitle: summary
      ? `${summary.total} units · ${summary.moving} moving${
          summary.notReporting ? ` · ${summary.notReporting} not reporting` : ''
        }`
      : 'Loading trackers…',
    live: !data ? 'loading' : loadError ? 'offline' : 'live',
    markers,
    lines: NO_LINES,
    paths,
    route: tripRoute,
    routeMuted: historyDrawn,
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
    legend,
    fitKey,
    fitCoordinates,
    allCoordinates: [
      ...allMarkers.map(m => m.position),
      ...(historyFrame ?? trailPath),
      ...tripBounds,
    ],
    selectedId: selected?.registration ?? null,
    onSelectMarker: id => {
      const device = devices.find(d => d.registration === id);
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
          placeholder="Search registration"
          accessibilityLabel="Search by registration"
        />
        <ChipRow chips={chips} active={filter} onPress={setFilter} style={styles.chipRow} />
      </>
    ),

    sheetHeader:
      showHistory && selected ? (
        <HistorySheetHeader
          subject={`${selected.registration} · ${dayLabel(day, today)}`}
          history={history}
          loading={routeHistory.loading}
          onClose={() => {
            setHistoryOpen(false);
            setPick(null);
          }}
        />
      ) : (
        <UnitsHeader data={data} />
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
          hasRoad={onTripLine}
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
              plate={selected.registration}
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
            onRetry={refresh}
          />

          {data && devices.length > 0 && visible.length === 0 ? (
            <NoMatch onClear={clearFilters} what="units" />
          ) : null}

          {visible.map(device => (
            <UnitCard
              key={device.registration}
              device={device}
              selected={device.registration === selectedPlate}
              onPress={() => select(device, true)}
            />
          ))}

          {data && data.untracked.length > 0 ? (
            <View style={styles.untracked}>
              <Text style={styles.untrackedTitle}>
                {`FLEET VEHICLES WITH NO GPS UNIT (${data.untracked.length})`}
              </Text>
              <View style={styles.untrackedRow}>
                {data.untracked.map(v => (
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
    ) : selected ? (
      <SelectedUnitCard
        device={selected}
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

const UnitsHeader: React.FC<{ data: TrackersResponse | null }> = memo(({ data }) => (
  <View style={styles.summary}>
    {SUMMARY.map((cell, index) => (
      <View
        key={cell.key}
        style={[styles.summaryCell, index > 0 ? styles.summaryRule : null]}
        accessible
        accessibilityLabel={`${data ? data.summary[cell.key] : 'Loading'} ${cell.label}`}
      >
        <Text style={[styles.summaryValue, { color: cell.color }]}>
          {data ? data.summary[cell.key] : '–'}
        </Text>
        <Text style={styles.summaryLabel} numberOfLines={1}>
          {cell.label}
        </Text>
      </View>
    ))}
  </View>
));

/** One unit in the list — the web panel's device card. */
const UnitCard: React.FC<{ device: TrackerDevice; selected: boolean; onPress: () => void }> = memo(
  ({ device, selected, onPress }) => {
    const tone = FLEET_TONE[unitTone(device.motion, device.stale)];
    const speed = unitSpeed(device);
    const facts = [
      speed !== null ? `${speed} km/h` : null,
      device.motion !== 'moving' && device.stoppedForSec != null
        ? `stood ${describeDuration(device.stoppedForSec)}`
        : null,
      // The unit's own odometer for the day — not a trip's distance.
      `${formatKm(device.todayKm)} today`,
      device.stale
        ? `silent ${describeDuration(device.ageSec)}`
        : `${describeDuration(device.ageSec)} ago`,
    ].filter(Boolean);
    return (
      <Card
        padding={12}
        onPress={onPress}
        accentColor={selected ? palette.gold : tone.color}
        accentWidth={3}
        accessibilityLabel={`${device.registration}, ${MOTION_TEXT[device.motion].short}. Show on the map`}
      >
        <View style={styles.unitHead}>
          <Text style={styles.unitPlate} numberOfLines={1}>
            {device.registration}
          </Text>
          <StatusPill
            label={MOTION_TEXT[device.motion].short.toUpperCase()}
            kind={pillKindOf(device)}
          />
        </View>
        <Text style={styles.unitFacts}>{facts.join(' · ')}</Text>
        {!device.matched ? (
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

    return (
      <View style={[floating.card, styles.selCard]}>
        <View style={styles.selHead}>
          <View style={styles.selTitle}>
            <Text style={styles.selPlate}>{device.registration}</Text>
            <View style={styles.pillSpacer}>
              <StatusPill label={MOTION_TEXT[device.motion].label.toUpperCase()} kind={pillKindOf(device)} />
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

        <View style={styles.selArea}>
          <Icon name="map-pin" size={11} color={palette.gold} />
          <Text style={styles.selAreaText} numberOfLines={1}>
            {area === undefined ? 'Locating…' : (area ?? 'Area unavailable')}
          </Text>
        </View>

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
        {device.stale ? (
          <Text style={styles.staleNote}>
            No reading for {describeDuration(device.ageSec)} — the unit may be unpowered or out of
            network. Shown at its last known spot.
          </Text>
        ) : device.motion !== 'moving' && device.stoppedForSec != null ? (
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
                value={new Date(`${day}T12:00:00`)}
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
            value={new Date(`${day}T12:00:00`)}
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
              <Stat label="TOP SPEED" value={`${trail.maxSpeedKmph} km/h`} />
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
            icon="history"
            label={historyOpen ? 'Hide history' : 'Show route history'}
            variant={historyOpen ? 'navy' : 'outline'}
            onPress={onRouteHistory}
            style={styles.actionSpacer}
          />
          <CardAction
            icon="truck"
            label="Vehicle"
            onPress={onVehicle ?? (() => undefined)}
            disabled={!onVehicle}
            style={styles.actionSpacer}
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
  unitPlate: {
    ...font(12.5, '800', { color: palette.navy, letterSpacing: 0.5 }),
    flexShrink: 1,
    marginRight: s(8),
  },
  unitFacts: {
    ...font(9.5, '600', { color: palette.slate500, lineHeight: 1.35 }),
    marginTop: s(5),
  },
  unitWarn: { ...font(9, '700', { color: palette.goldText }), marginTop: s(5) },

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
