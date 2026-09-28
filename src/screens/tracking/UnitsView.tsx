import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapLine, MapPin } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  FLEET_TONE,
  GREEN_TEXT,
  MOTION_TEXT,
  clockTime,
  describeDuration,
  unitTone,
  type PillKind,
} from '@utils/liveFleet';

import {
  UNIT_FILTERS,
  UNIT_TRAIL_COLOUR,
  dayLabel,
  dayOf,
  istToday,
  shiftDay,
  unitCounts,
  unitMatches,
  unitSpeed,
  type UnitFilter,
} from './helpers';
import { useAreaName } from './hooks';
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
 */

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

  const markers = useMemo<FleetVehicle[]>(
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

  const trailPath = useMemo<LatLng[]>(
    () => (trail?.points ?? []).map(p => ({ latitude: p.lat, longitude: p.lng })),
    [trail],
  );
  const lines = useMemo<MapLine[]>(
    () =>
      trailPath.length > 1
        ? [{ id: `trail:${trailKey}`, coordinates: trailPath, color: UNIT_TRAIL_COLOUR, width: 3.5 }]
        : [],
    [trailPath, trailKey],
  );
  const pins = useMemo<MapPin[]>(() => {
    if (!trail || !trailPath.length) {
      return [];
    }
    const list: MapPin[] = [
      { id: `start:${trailKey}`, position: trailPath[0], kind: 'trailStart', color: UNIT_TRAIL_COLOUR },
    ];
    // Today the puck marks where it is now; a past day needs its own end.
    if (day !== today && trailPath.length > 1) {
      list.push({
        id: `end:${trailKey}`,
        position: trailPath[trailPath.length - 1],
        kind: 'trailEnd',
        color: UNIT_TRAIL_COLOUR,
      });
    }
    trail.stops.forEach(stop => {
      list.push({
        id: `stop:${trailKey}:${stop.startedAt}`,
        position: { latitude: stop.lat, longitude: stop.lng },
        kind: stop.ongoing ? 'stopLive' : 'stop',
        label: `${describeDuration(stop.minutes * 60)}${stop.ongoing ? ' · now' : ''}`,
      });
    });
    return list;
  }, [trail, trailPath, trailKey, day, today]);

  /*
   * Frame the units on show; once one is picked and its day has loaded, frame
   * that day's path instead — the thing the office picked it to look at.
   */
  const fitKey = useMemo(() => {
    if (selected) {
      return trail && trailPath.length > 1 ? `units:trail:${trailKey}` : null;
    }
    if (!markers.length) {
      return null;
    }
    // Which units are on show, not where — see the trips view.
    return `units:${markers
      .map(m => m.id)
      .sort()
      .join('|')}`;
  }, [selected, trail, trailPath.length, trailKey, markers]);

  const select = useCallback(
    (device: TrackerDevice, fromList: boolean) => {
      setSelectedPlate(device.registration);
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

  return {
    subtitle: summary
      ? `${summary.total} units · ${summary.moving} moving${
          summary.notReporting ? ` · ${summary.notReporting} not reporting` : ''
        }`
      : 'Loading trackers…',
    live: !data ? 'loading' : loadError ? 'offline' : 'live',
    markers,
    lines,
    pins,
    fitKey,
    fitCoordinates: selected && trailPath.length > 1 ? trailPath : undefined,
    allCoordinates: [...markers.map(m => m.position), ...trailPath],
    selectedId: selected?.registration ?? null,
    onSelectMarker: id => {
      const device = devices.find(d => d.registration === id);
      if (device) {
        select(device, false);
      }
    },

    topExtras: selected ? null : (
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

    sheetHeader: <UnitsHeader data={data} />,

    sheetBody: (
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
              No GPS account is set up. Add the WheelsEye token in Settings → Integrations on the
              web panel, or paste a unit’s tracking link on a vehicle.
            </Text>
          </View>
        ) : null}

        {selected ? (
          <StopsSection plate={selected.registration} day={day} today={today} trail={trail} loading={trailLoading} />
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

    card: selected ? (
      <SelectedUnitCard
        device={selected}
        area={area}
        day={day}
        today={today}
        onDay={setDay}
        trail={trail}
        trailLoading={trailLoading}
        history={data?.history !== false}
        onStops={() => setSnap('half')}
        onVehicle={
          selected.vehicleId
            ? () => navigation.navigate('VehicleDetails', { vehicleId: selected.vehicleId as string })
            : undefined
        }
        onClose={() => setSelectedPlate(null)}
      />
    ) : null,

    refreshing,
    onRefresh: refresh,
    onBack: () => {
      if (selectedPlate) {
        setSelectedPlate(null);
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
  { key: 'idling', label: 'Idling', color: palette.goldText },
  { key: 'parked', label: 'Parked', color: palette.slate700 },
  { key: 'notReporting', label: 'No signal', color: palette.red },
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
      `${device.todayKm} km today`,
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
  onStops: () => void;
  onVehicle?: () => void;
  onClose: () => void;
}> = memo(
  ({ device, area, day, today, onDay, trail, trailLoading, history, onStops, onVehicle, onClose }) => {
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

        {trailLoading ? (
          <Text style={styles.trailNote}>Loading trail…</Text>
        ) : trail && points.length > 0 ? (
          <>
            <View style={styles.stats}>
              <Stat label="DISTANCE" value={`${trail.distanceKm} km`} />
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
          <CardAction
            icon="pause"
            label={trail ? `${trail.stops.length} ${trail.stops.length === 1 ? 'stop' : 'stops'}` : 'Stops'}
            onPress={onStops}
            disabled={!trail || trail.stops.length === 0}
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
}> = memo(({ plate, day, today, trail, loading }) => (
  <Card padding={12}>
    <Text style={styles.stopsTitle}>{`STOPS · ${plate} · ${dayLabel(day, today).toUpperCase()}`}</Text>
    {loading ? (
      <Text style={styles.trailNote}>Loading trail…</Text>
    ) : !trail || trail.stops.length === 0 ? (
      <Text style={styles.trailNote}>No stops recorded for this day.</Text>
    ) : (
      trail.stops.map((stop, index) => (
        <View key={stop.startedAt} style={[styles.stopRow, index > 0 ? styles.stopRowRule : null]}>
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
));

const styles = StyleSheet.create({
  chipRow: { marginTop: s(8) },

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
  stopTime: font(10, '700', { color: palette.navy }),
  stopLength: font(9.5, '800', { color: palette.slate500 }),
  stopEngine: { color: palette.goldText },
});
