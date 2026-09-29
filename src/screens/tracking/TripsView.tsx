import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Icon, ListState } from '@components/index';
import type { FleetVehicle, MapPin } from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import { RouteLegend } from '@components/common/TwoToneRoute';
import { useRouteSplit } from '@hooks/useTripRoute';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { tripService, type LiveTrip } from '@services/fleet.service';
import {
  FLEET_TONE,
  GREEN_TEXT,
  SOURCE_META,
  bucketOf,
  clockTime,
  countBuckets,
  describeAge,
  fixAgeSeconds,
  isPlottable,
  matchesQuery,
  pillOf,
  toneOf,
  type FleetBucket,
} from '@utils/liveFleet';
import { distanceOf, kmProgress } from '@utils/distance';

import { useAreaName, useRoadPath, useTripTracking } from './hooks';
import {
  CardAction,
  ChipRow,
  ProgressTrack,
  SearchField,
  SeparationBanner,
  StatusPill,
  floating,
  type ChipSpec,
} from './ui';
import type { TrackingContext, TrackingViewModel } from './viewModel';

/**
 * Live Tracking → On the road: every lorry on a trip, and every tracked lorry
 * parked off one. The web panel's "Trips on the road" board.
 */

type Filter = 'all' | FleetBucket;

/** How often the board is re-read — the rate the driver app reports at. */
const POLL_MS = 3_000;

/** A board row, in the shape the cards and the map draw. */
export type TripRow = ReturnType<typeof toTripRow>;

export function toTripRow(trip: LiveTrip, now: number) {
  const onTrip = trip.status !== 'IDLE';
  const tone = toneOf(trip, now);
  const ageSeconds = fixAgeSeconds(trip.lastPingAt, now);
  const driver = trip.driver && trip.driver !== '—' ? trip.driver : null;
  const reference =
    onTrip && trip.reference && trip.reference !== '—' ? trip.reference : null;
  // The board's own summary — the same figures Track Live and Trip Details show.
  const dist = distanceOf(trip);
  const toLatLng = (p?: { lat: number; lng: number } | null): LatLng | null =>
    isPlottable(p) ? { latitude: p.lat, longitude: p.lng } : null;

  return {
    trip,
    /*
     * Two ids, and they are not interchangeable.
     *
     * `id` keys the row and the marker — unique per row, and for a lorry off
     * a trip the board sends a synthetic `veh:<id>` here. But Vehicle Details
     * is a *vehicle* screen: handing it this id asks the API for
     * `/vehicles/<a trip id>` and gets a 404, which is a details screen that
     * never loads. Anything opening the vehicle uses `vehicleId`.
     */
    id: trip.tripId,
    vehicleId: trip.vehicleId ?? null,
    onTrip,
    tone,
    bucket: bucketOf(trip, tone),
    pill: pillOf(trip, tone),
    plate: trip.registration ?? '—',
    driver,
    reference,
    source: trip.source ? SOURCE_META[trip.source] : null,
    ageSeconds,
    age: describeAge(ageSeconds),
    /*
     * The route as its two ends, when the board sent them. For a lorry off a
     * trip the one-line `route` only says "Not on a trip", which the pill does.
     */
    route: !onTrip
      ? null
      : trip.pickupPlace && trip.dropPlace
        ? `${trip.pickupPlace} → ${trip.dropPlace}`
        : (trip.route ?? null),
    /** The board's distance summary — the picked trip's route legend reads it. */
    dist,
    /** A route length to count against — without one there is no rail to draw. */
    hasPlan: dist.plannedKm !== null,
    /** `128 / 620 km`, `12.5 / ≈ 45 km`. */
    km: kmProgress(dist),
    /** 0–1 for the rail; the server keeps it under 1 until delivered. */
    progress: dist.percent / 100,
    position: toLatLng(trip.location),
    pickup: onTrip ? toLatLng(trip.pickup) : null,
    drop: onTrip ? toLatLng(trip.drop) : null,
    speed: typeof trip.speedKmph === 'number' ? Math.round(trip.speedKmph) : null,
    ignition: typeof trip.ignition === 'boolean' ? trip.ignition : null,
    separation: onTrip ? (trip.separation ?? null) : null,
  };
}

const FILTER_LABELS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'moving', label: 'Moving' },
  { key: 'stopped', label: 'Stopped' },
  { key: 'no_signal', label: 'No signal' },
  { key: 'off_trip', label: 'Not on a trip' },
];

/* ================================================================ the view */

export function useTripsView(ctx: TrackingContext): TrackingViewModel {
  const { active, mapRef, setSnap, navigation } = ctx;

  const [trips, setTrips] = useState<LiveTrip[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  /*
   * One read at a time. On a slow connection a read can take longer than the
   * poll, and without this each tick would start another, stacking requests
   * that land out of order and flick the map backwards.
   */
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    try {
      setTrips(await tripService.live());
      setFailure(null);
      setLoaded(true);
      setUpdatedAt(Date.now());
    } catch (error) {
      setFailure((error as Error).message || 'Could not load the fleet.');
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  /*
   * Re-read every three seconds while this view is on show and the screen is
   * focused — the rate the driver app reports at, so the board shows every
   * position the server is given. Another view, or another screen, stops it.
   */
  useEffect(() => {
    if (!active) {
      return;
    }
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [active, load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const rows = useMemo(() => {
    const now = Date.now();
    return trips.map(trip => toTripRow(trip, now));
  }, [trips]);
  const counts = useMemo(() => countBuckets(rows.map(row => row.bucket)), [rows]);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  /*
   * "Delivered" only earns a chip while there is something under it — a
   * lorry awaiting sign-off is rare, and a permanent chip would crowd the row.
   * It stays while selected, so the filter cannot vanish from under its user.
   */
  const chips = useMemo<ChipSpec<Filter>[]>(() => {
    const list: ChipSpec<Filter>[] = FILTER_LABELS.map(chip => ({
      ...chip,
      count: chip.key === 'all' ? rows.length : counts[chip.key],
    }));
    if (counts.delivered > 0 || filter === 'delivered') {
      list.push({ key: 'delivered', label: 'Delivered', count: counts.delivered });
    }
    return list;
  }, [rows.length, counts, filter]);

  /*
   * The filters narrow the map as well as the list: "show me the stopped ones"
   * should put only those on the map, and the map re-frames to them. Searching
   * a plate is how an operator finds one lorry on the map.
   */
  const visible = useMemo(
    () =>
      rows.filter(
        row =>
          (filter === 'all' || row.bucket === filter) && matchesQuery(row.trip, query),
      ),
    [rows, filter, query],
  );

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const selected = useMemo(
    () => visible.find(row => row.id === selectedId) ?? null,
    [visible, selectedId],
  );

  const markers = useMemo<FleetVehicle[]>(
    () =>
      visible
        .filter(row => row.position)
        .map(row => ({
          id: row.id,
          registration: row.plate,
          position: row.position as LatLng,
          tone: row.tone,
          heading: row.trip.heading ?? null,
          source: row.trip.source ?? null,
        })),
    [visible],
  );

  /*
   * The selected trip's planned leg, under its live puck — in two colours,
   * driven and still to go, cut at the trip's own route marker (polled with
   * the board while it is picked out). A trip with no stored road keeps the
   * single-colour directions line, which is only looked up then.
   */
  const selectedTripId = selected?.onTrip ? selected.id : null;
  const { progress: selectedProgress } = useTripTracking(
    active ? selectedTripId : null,
    POLL_MS,
  );
  const { split: routeSplit } = useRouteSplit(selectedTripId, selectedProgress);
  const road = useRoadPath(
    routeSplit === null ? selectedTripId : null,
    selected?.pickup ?? null,
    selected?.drop ?? null,
  );
  const lines = useMemo(
    () =>
      road ? [{ id: `route:${selected?.id}`, coordinates: road, color: palette.gold, casing: true }] : [],
    [road, selected?.id],
  );
  const pins = useMemo<MapPin[]>(() => {
    const list: MapPin[] = [];
    if (selected?.pickup) {
      list.push({ id: `pickup:${selected.id}`, position: selected.pickup, kind: 'pickup' });
    }
    if (selected?.drop) {
      list.push({ id: `drop:${selected.id}`, position: selected.drop, kind: 'drop' });
    }
    return list;
  }, [selected?.id, selected?.pickup, selected?.drop]);

  /*
   * Frame the lorries on show when *which* lorries are on show changes — the
   * first load, a filter, a search. Not on their positions: a lorry on the
   * move would re-frame the camera every few minutes while the office was
   * looking somewhere else. "Fit all" is there for the rest. Left alone while
   * one is picked out.
   */
  const fitKey = useMemo(() => {
    if (selectedId || !markers.length) {
      return null;
    }
    return markers
      .map(m => m.id)
      .sort()
      .join('|');
  }, [markers, selectedId]);

  /* Centre the picked lorry once the chrome round it has settled. */
  const focusSoon = useCallback(
    (position: LatLng | null, zoom: boolean) => {
      if (position) {
        setTimeout(() => mapRef.current?.focusOn(position, zoom), 160);
      }
    },
    [mapRef],
  );

  const select = useCallback(
    (row: TripRow, fromList: boolean) => {
      setSelectedId(row.id);
      setFollowing(false);
      setSnap('peek');
      focusSoon(row.position, fromList);
    },
    [focusSoon, setSnap],
  );

  const onSelectMarker = useCallback(
    (id: string) => {
      const row = rows.find(r => r.id === id);
      if (row) {
        select(row, false);
      }
    },
    [rows, select],
  );

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setFollowing(false);
  }, []);

  /* Follow: keep the lorry centred as each new fix arrives. */
  const followLat = selected?.position?.latitude;
  const followLng = selected?.position?.longitude;
  useEffect(() => {
    if (following && followLat !== undefined && followLng !== undefined) {
      mapRef.current?.focusOn({ latitude: followLat, longitude: followLng });
    }
  }, [following, followLat, followLng, mapRef]);

  const area = useAreaName(selected?.trip.location ?? null);

  const openVehicle = useCallback(
    (vehicleId: string | null) => {
      // A row with no vehicle id cannot open one; the button is disabled.
      if (vehicleId) {
        navigation.navigate('VehicleDetails', { vehicleId });
      }
    },
    [navigation],
  );

  const offline = Boolean(failure) && loaded;
  const narrowed = filter !== 'all' || query.trim().length > 0;
  const clearFilters = useCallback(() => {
    setFilter('all');
    setQuery('');
  }, []);

  return {
    subtitle: loaded
      ? `${rows.length} tracked · ${rows.length - counts.off_trip} on trips`
      : 'Finding vehicles…',
    live: !loaded ? 'loading' : offline ? 'offline' : 'live',
    markers,
    lines,
    route: routeSplit ?? null,
    pins,
    fitKey: fitKey ? `trips:${fitKey}` : null,
    allCoordinates: markers.map(m => m.position),
    selectedId: selected?.id ?? null,
    onSelectMarker,

    // Picked out: the map is about that trip, so its covered / remaining /
    // total legend floats under the bar in place of the search and filters.
    topExtras: selected ? (
      routeSplit ? <RouteLegend distance={selected.dist} style={styles.routeLegend} /> : null
    ) : (
      <>
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search plate, driver or trip #"
          accessibilityLabel="Search by plate, driver or trip number"
        />
        <ChipRow chips={chips} active={filter} onPress={setFilter} style={styles.chipRow} />
      </>
    ),

    sheetHeader: <TripsHeader counts={counts} loaded={loaded} />,

    sheetBody: (
      <>
        <View style={styles.sectionHead}>
          <Text style={styles.section}>
            {`${(chips.find(c => c.key === filter)?.label ?? 'All').toUpperCase()} · ${visible.length}`}
          </Text>
          {narrowed ? (
            <Pressable
              onPress={clearFilters}
              hitSlop={s(8)}
              accessibilityRole="button"
              accessibilityLabel="Clear search and filters"
            >
              <Text style={styles.sectionAction}>Clear</Text>
            </Pressable>
          ) : null}
        </View>

        {offline ? (
          <View style={styles.staleBanner} accessibilityRole="alert">
            <Icon name="wifi-off" size={12} color={palette.redDark} />
            <Text style={styles.staleText}>
              {`Could not refresh — showing the board from ${
                updatedAt ? clockTime(updatedAt) : 'earlier'
              }. Retrying every ${POLL_MS / 1000} s.`}
            </Text>
          </View>
        ) : null}

        {/*
          Loading, failure and an empty board, told apart — a failed request
          drawn as "nothing on the road" reads as an idle fleet.
        */}
        <ListState
          loading={loading && !loaded}
          error={loaded ? null : failure}
          empty={loaded && rows.length === 0}
          what="live vehicles"
          emptyIcon="truck"
          emptyHint="Vehicles appear here once a trip is under way or a tracked lorry reports its position."
          onRetry={refresh}
        />

        {loaded && rows.length > 0 && visible.length === 0 ? (
          <NoMatch onClear={clearFilters} />
        ) : null}

        {visible.map(row => (
          <TripCard key={row.id} row={row} onPress={() => select(row, true)} />
        ))}
      </>
    ),

    card: selected ? (
      <SelectedTripCard
        row={selected}
        area={area}
        following={following}
        onFollow={() => {
          const next = !following;
          setFollowing(next);
          if (next) {
            focusSoon(selected.position, false);
          }
        }}
        onTrack={() => navigation.navigate('LiveTripTrack', { tripId: selected.id })}
        onVehicle={() => openVehicle(selected.vehicleId)}
        onClose={clearSelection}
      />
    ) : null,

    refreshing,
    onRefresh: refresh,
    onBack: () => {
      if (selectedId) {
        clearSelection();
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

const SUMMARY: Array<{ key: FleetBucket; label: string; color: string }> = [
  { key: 'moving', label: 'Moving', color: GREEN_TEXT },
  { key: 'stopped', label: 'Stopped', color: palette.red },
  { key: 'no_signal', label: 'No signal', color: palette.slate500 },
  { key: 'off_trip', label: 'Not on a trip', color: palette.navy },
];

/** The peek: the four counts, each summing into the board. */
const TripsHeader: React.FC<{ counts: Record<FleetBucket, number>; loaded: boolean }> = memo(
  ({ counts, loaded }) => (
    <View style={styles.summary}>
      {SUMMARY.map((cell, index) => (
        <View
          key={cell.key}
          style={[styles.summaryCell, index > 0 ? styles.summaryRule : null]}
          accessible
          accessibilityLabel={`${loaded ? counts[cell.key] : 'Loading'} ${cell.label}`}
        >
          <Text style={[styles.summaryValue, { color: cell.color }]}>
            {loaded ? counts[cell.key] : '–'}
          </Text>
          <Text style={styles.summaryLabel} numberOfLines={1}>
            {cell.label}
          </Text>
        </View>
      ))}
    </View>
  ),
);

export const NoMatch: React.FC<{ onClear: () => void; what?: string }> = memo(
  ({ onClear, what = 'vehicles' }) => (
    <Card padding={14}>
      <Text style={styles.noMatchTitle}>No {what} match</Text>
      <Text style={styles.noMatchBody}>Nothing fits this search and filter.</Text>
      <Pressable
        onPress={onClear}
        accessibilityRole="button"
        style={({ pressed }) => [styles.noMatchAction, pressed ? styles.pressed : null]}
      >
        <Text style={styles.noMatchActionText}>Show all</Text>
      </Pressable>
    </Card>
  ),
);

/** One vehicle in the sheet's list. Tapping it picks it out on the map. */
const TripCard: React.FC<{ row: TripRow; onPress: () => void }> = memo(({ row, onPress }) => {
  const tone = FLEET_TONE[row.tone];
  const noSignal = row.tone === 'no_signal';
  return (
    <Card
      padding={12}
      onPress={onPress}
      accessibilityLabel={`${row.plate}, ${row.pill.label}, ${row.age}. Show on the map`}
      accentColor={tone.color}
      accentWidth={3}
    >
      <View style={styles.cardRow}>
        <View style={[styles.tile, { backgroundColor: tone.tint }]}>
          <Icon
            name={row.tone === 'delivered' ? 'package-check' : noSignal ? 'wifi-off' : 'truck'}
            size={15}
            color={tone.color}
          />
        </View>

        <View style={styles.cardBody}>
          {/*
            Plate and pill share a line and wrap as a pair: the longest pill
            ("DELIVERED · AWAITING COMPLETION") does not fit beside a plate on a
            phone, and squeezing it would cut one or the other.
          */}
          <View style={styles.cardHead}>
            <Text style={styles.cardPlate} numberOfLines={1}>
              {row.plate}
            </Text>
            <View style={styles.cardPill}>
              <StatusPill {...row.pill} />
            </View>
          </View>

          <View style={styles.personRow}>
            <Icon name="user" size={11} color={palette.slate400} />
            <Text style={styles.personText} numberOfLines={1}>
              {row.onTrip
                ? [row.driver ?? 'Driver not named', row.reference && `#${row.reference}`]
                    .filter(Boolean)
                    .join(' · ')
                : (row.driver ?? 'No driver assigned')}
            </Text>
          </View>

          {/*
            Which feed placed this lorry — the first question asked when one
            looks wrong on the map, because it decides who to ring — and how
            long ago it was heard from.
          */}
          <View style={styles.metaRow}>
            <View style={styles.metaLeft}>
              <View
                style={[
                  styles.sourceDot,
                  { backgroundColor: row.source?.color ?? palette.slate400 },
                ]}
              />
              <Text style={styles.metaText} numberOfLines={1}>
                {row.source?.label ?? 'Source unknown'}
                {/* Off a trip the pill does not say what it is doing; this does. */}
                {!row.onTrip ? ` · ${tone.label}` : ''}
              </Text>
            </View>
            <View style={styles.metaRight}>
              <Icon name="clock" size={10} color={noSignal ? palette.red : palette.slate400} />
              <Text
                style={[styles.ageText, noSignal ? styles.ageTextStale : null]}
                numberOfLines={1}
              >
                {row.age}
              </Text>
            </View>
          </View>

          {row.route ? (
            <View style={styles.cardRoute}>
              <View style={styles.routeRow}>
                <Text style={styles.routeText} numberOfLines={1}>
                  {row.route}
                </Text>
                {row.hasPlan ? <Text style={styles.routeKm}>{row.km}</Text> : null}
              </View>
              {row.hasPlan ? (
                <ProgressTrack progress={row.progress} done={row.tone === 'delivered'} />
              ) : null}
            </View>
          ) : null}

          {row.separation ? (
            <SeparationBanner separation={row.separation} style={styles.sepSpacer} />
          ) : null}
        </View>
      </View>
    </Card>
  );
});

/** The picked lorry, floated above the peeking sheet. */
const SelectedTripCard: React.FC<{
  row: TripRow;
  area: string | null | undefined;
  following: boolean;
  onFollow: () => void;
  onTrack: () => void;
  onVehicle: () => void;
  onClose: () => void;
}> = memo(({ row, area, following, onFollow, onTrack, onVehicle, onClose }) => {
  /*
   * What only the lorry's own unit knows — speed and ignition — is left out,
   * not guessed, when the position came from the phone.
   */
  const facts = [
    row.source?.via ?? 'source unknown',
    row.speed !== null && row.speed > 0 ? `${row.speed} km/h` : null,
    row.ignition === null ? null : row.ignition ? 'Ignition on' : 'Ignition off',
    row.trip.gpsAccurate === false ? 'weak GPS' : null,
    row.ageSeconds === null ? 'no fix yet' : `fix ${row.age}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={[floating.card, styles.selCard]}>
      <View style={styles.selHead}>
        <View style={styles.selTitle}>
          {/* No `numberOfLines`: showing the plate in full is the point. */}
          <Text style={styles.selPlate}>{row.plate}</Text>
          <View style={styles.cardPill}>
            <StatusPill {...row.pill} />
          </View>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={s(10)}
          accessibilityRole="button"
          accessibilityLabel="Close vehicle details"
          style={styles.close}
        >
          <Icon name="x" size={14} color={palette.slate500} />
        </Pressable>
      </View>

      <Text style={styles.selWho} numberOfLines={1}>
        {row.onTrip
          ? [row.driver, row.reference && `#${row.reference}`].filter(Boolean).join(' · ') ||
            'Trip on the road'
          : ['Not on a trip', row.driver].filter(Boolean).join(' · ')}
      </Text>

      <View style={styles.selFacts}>
        <View
          style={[styles.sourceDot, { backgroundColor: row.source?.color ?? palette.slate400 }]}
        />
        <Text style={styles.selFactsText}>{facts}</Text>
      </View>

      <View style={styles.selArea}>
        <Icon name="map-pin" size={11} color={palette.gold} />
        <Text style={styles.selAreaText} numberOfLines={1}>
          {!row.position
            ? 'No GPS fix to place it'
            : area === undefined
              ? 'Locating…'
              : (area ?? 'Area unavailable')}
        </Text>
      </View>

      {row.route ? (
        <View style={styles.selRoute}>
          <View style={styles.routeRow}>
            <Text style={styles.routeText} numberOfLines={1}>
              {row.route}
            </Text>
            {row.hasPlan ? <Text style={styles.routeKm}>{row.km}</Text> : null}
          </View>
          {row.hasPlan ? (
            <ProgressTrack progress={row.progress} done={row.tone === 'delivered'} />
          ) : null}
        </View>
      ) : null}

      {row.separation ? (
        <SeparationBanner separation={row.separation} detailed style={styles.sepSpacer} />
      ) : null}

      <View style={styles.actions}>
        <CardAction
          icon="locate-fixed"
          label={following ? 'Following' : 'Follow'}
          variant={following ? 'navy' : 'outline'}
          onPress={onFollow}
          disabled={!row.position}
        />
        {row.onTrip ? (
          <CardAction
            icon="navigation"
            label="Track trip"
            variant="gold"
            onPress={onTrack}
            style={styles.actionSpacer}
          />
        ) : null}
        <CardAction
          icon="truck"
          label="Vehicle"
          onPress={onVehicle}
          disabled={!row.vehicleId}
          style={styles.actionSpacer}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  chipRow: { marginTop: s(8) },
  routeLegend: { marginHorizontal: s(12) },

  /* ---------------------------------------------------------- peek */
  summary: {
    flexDirection: 'row',
    paddingTop: s(2),
    paddingBottom: s(12),
    paddingHorizontal: s(8),
  },
  summaryCell: { flex: 1, alignItems: 'center', paddingHorizontal: s(2) },
  summaryRule: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: palette.border,
  },
  summaryValue: font(16, '800', { lineHeight: 1.15 }),
  summaryLabel: {
    ...font(8.5, '700', { color: palette.slate500 }),
    marginTop: s(2),
  },

  /* ---------------------------------------------------------- list */
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(10),
  },
  section: font(9.5, '800', { color: palette.red, letterSpacing: 1 }),
  sectionAction: font(10, '800', { color: palette.navy }),
  staleBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
  },
  staleText: {
    ...font(9.5, '700', { color: palette.redDark, lineHeight: 1.35 }),
    flex: 1,
    marginLeft: s(6),
  },
  noMatchTitle: font(12, '800', { color: palette.navy }),
  noMatchBody: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(3),
  },
  noMatchAction: {
    alignSelf: 'flex-start',
    marginTop: s(10),
    paddingVertical: s(7),
    paddingHorizontal: s(12),
    borderRadius: radius.md,
    borderWidth: s(1.5),
    borderColor: palette.navy,
  },
  noMatchActionText: font(10, '800', { color: palette.navy }),

  cardRow: { flexDirection: 'row', alignItems: 'flex-start' },
  tile: {
    width: s(32),
    height: s(32),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  cardBody: { flex: 1, minWidth: 0 },
  /*
   * Wraps, so a long pill drops under the plate instead of crushing it. Both
   * carry the same small vertical margin, so they line up on one row and keep
   * space between them when they wrap onto two.
   */
  cardHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: -s(2),
  },
  cardPlate: {
    ...font(12.5, '800', { color: palette.navy, letterSpacing: 0.5 }),
    flexShrink: 1,
    marginRight: s(8),
    marginVertical: s(2),
  },
  cardPill: { marginVertical: s(2) },
  personRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(4) },
  personText: {
    ...font(10, '600', { color: palette.slate700 }),
    flex: 1,
    marginLeft: s(5),
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(5) },
  metaLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', marginRight: s(8) },
  metaText: { ...font(9.5, '700', { color: palette.slate500 }), flexShrink: 1 },
  metaRight: { flexDirection: 'row', alignItems: 'center' },
  ageText: { ...font(9.5, '700', { color: palette.slate500 }), marginLeft: s(4) },
  ageTextStale: { color: palette.red },
  sourceDot: {
    width: s(7),
    height: s(7),
    borderRadius: radius.full,
    marginRight: s(6),
  },
  cardRoute: {
    marginTop: s(9),
    paddingTop: s(9),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  routeRow: { flexDirection: 'row', alignItems: 'center' },
  routeText: {
    ...font(10.5, '800', { color: palette.navy }),
    flex: 1,
    marginRight: s(8),
  },
  routeKm: font(9.5, '800', { color: palette.slate700 }),
  sepSpacer: { marginTop: s(10) },

  /* ---------------------------------------------------------- selected */
  selCard: {
    paddingTop: s(11),
    paddingBottom: s(12),
    paddingHorizontal: s(12),
  },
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
  close: {
    width: s(24),
    height: s(24),
    borderRadius: radius.full,
    backgroundColor: palette.screenBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selWho: { ...font(10, '600', { color: palette.slate500 }), marginTop: s(3) },
  selFacts: { flexDirection: 'row', alignItems: 'center', marginTop: s(7) },
  selFactsText: {
    ...font(10, '600', { color: palette.slate700, lineHeight: 1.35 }),
    flex: 1,
  },
  selArea: { flexDirection: 'row', alignItems: 'center', marginTop: s(6) },
  selAreaText: {
    ...font(10, '700', { color: palette.navy }),
    flex: 1,
    marginLeft: s(5),
  },
  selRoute: {
    marginTop: s(9),
    paddingTop: s(9),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  actions: { flexDirection: 'row', marginTop: s(11) },
  actionSpacer: { marginLeft: s(7) },
});
