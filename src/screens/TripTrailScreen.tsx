import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, {
  PROVIDER_DEFAULT,
  PROVIDER_GOOGLE,
  type Region,
} from 'react-native-maps';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  Content,
  DateField,
  Icon,
  ListState,
  Screen,
} from '@components/index';
import { EndPin, PathLines, StopPin, TrailDot, TruckMarker } from '@components/map';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { tripService, type Halt } from '@services/fleet.service';
import { tripOpsService } from '@services/tripOps.service';
import { useApi } from '@hooks/useApi';
import {
  istClock,
  istDayOf,
  runDays,
  trailSummary,
} from '@utils/dayTrail';
import {
  lastBearing,
  stopLabel,
  stopNumbers,
  truckColour,
  type PathPoint,
} from '@utils/mapGraphics';
import { dayLabel, istToday } from './tracking/helpers';
import { readHalts } from './tracking/hooks';

/**
 * LOCATION BY DAY — one day of a trip's GPS fixes, the web panel's Tracking
 * tab ("Location on [date]").
 *
 * The replay plays the whole run back; this answers the other question the
 * office is asked — "where was it on Tuesday afternoon?" — with that day's
 * path (the clean "Completed" blue line every SMT map draws, nothing on it), the
 * first fix and the lorry at the last, with their times, and the trips that
 * ran. The
 * days the trip was on the road are one tap each; any other day is a date
 * away. A quiet day says so rather than showing an empty map as if broken.
 */
const DEFAULT_REGION: Region = {
  latitude: 17.385,
  longitude: 78.4867,
  latitudeDelta: 3,
  longitudeDelta: 3,
};

export const TripTrailScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'TripTrail'>>();
  const { tripId, reference, date: askedDate } = route.params;
  const today = istToday();

  const trip = useApi(() => tripService.get(tripId), [tripId]);
  const record = (trip.data ?? null) as Record<string, unknown> | null;

  const days = useMemo(() => runDays(record, today), [record, today]);

  /*
   * The day it opens on: the one asked for, else the trip's own day — today
   * while it runs, the handover day once delivered — as the web panel does.
   */
  const [day, setDay] = useState<string>(askedDate ?? '');
  useEffect(() => {
    if (!day && record) {
      setDay(
        istDayOf(record.deliveredAt) ??
          (record.status === 'IN_TRANSIT' ? today : null) ??
          istDayOf(record.startedAt) ??
          today,
      );
    }
  }, [day, record, today]);

  /*
   * Each answer carries the day it was asked for, and only the day on show is
   * drawn: `useApi` keeps its last data through a new read, so a slow — or
   * failed — read for a newly picked day left the previous day's path on the
   * map, and its fix count in the card, under the new day's name.
   */
  const trail = useApi(
    () =>
      day
        ? tripOpsService
            .dayTrail(String(record?.id ?? tripId), day)
            .then(read => ({ day, read }))
        : Promise.resolve(null),
    [tripId, day],
  );
  const shown = trail.data && trail.data.day === day ? trail.data.read : null;
  /** The day on show is still being read — a first read, or a retry after a failure. */
  const trailBusy = Boolean(day) && (trail.loading || (trail.refreshing && !shown));
  const fixes = useMemo(() => shown?.fixes ?? [], [shown]);
  const first = fixes[0] ?? null;
  const last = fixes[fixes.length - 1] ?? null;
  /* The fixes, timed — so a silence reads as a hole, not a road driven. */
  const path = useMemo<PathPoint[]>(
    () =>
      fixes.map(f => ({ latitude: f.latitude, longitude: f.longitude, t: Date.parse(f.at) })),
    [fixes],
  );
  // The lorry at the last fix faces the way it was last moving.
  const lastHeading = useMemo(() => lastBearing(path) ?? 0, [path]);

  const booking = (record?.booking ?? {}) as Record<string, unknown>;
  const point = (lat: unknown, lng: unknown) =>
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && lat != null && lng != null
      ? { latitude: Number(lat), longitude: Number(lng) }
      : null;
  const pickup = point(booking.pickupLat, booking.pickupLng);
  const drop = point(booking.dropLat, booking.dropLng);

  // Framed on the day's path, or the trip's two ends when the day is quiet.
  const mapRef = useRef<MapView | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const frame = useMemo(
    () =>
      fixes.length
        ? fixes.map(f => ({ latitude: f.latitude, longitude: f.longitude }))
        : ([pickup, drop].filter(Boolean) as Array<{ latitude: number; longitude: number }>),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fixes, pickup?.latitude, drop?.latitude],
  );
  useEffect(() => {
    if (!mapReady || !frame.length) {
      return;
    }
    if (frame.length === 1) {
      mapRef.current?.animateToRegion(
        { ...frame[0], latitudeDelta: 0.05, longitudeDelta: 0.05 },
        300,
      );
      return;
    }
    mapRef.current?.fitToCoordinates(frame, {
      edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
      animated: true,
    });
  }, [mapReady, frame]);

  /*
   * The trip's halts — where the lorry sat still too long — pinned as on
   * every SMT map (the web's "Location on" map pins the same, from the same
   * tracking read). A failed read pins nothing; the day's path still shows.
   */
  const tracking = useApi(() => tripService.tracking(tripId), [tripId]);
  const rawHalts = tracking.data?.halts;
  const halts = useMemo<Halt[]>(() => readHalts(rawHalts), [rawHalts]);
  const haltNumbers = useMemo(() => stopNumbers(halts, halt => halt.startedAt), [halts]);

  const refetchTrip = trip.refetch;
  const refetchTrail = trail.refetch;
  const refetchTracking = tracking.refetch;
  const refresh = () => {
    refetchTrip();
    refetchTrail();
    refetchTracking();
  };

  const chosenIsRunDay = days.includes(day);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Location by day"
        subtitle={reference ? `#${reference}` : String(record?.reference ?? '')}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content
        padding={12}
        safeBottom
        refreshControl={
          <RefreshControl
            refreshing={trip.refreshing || trail.refreshing}
            onRefresh={refresh}
            tintColor={palette.navy}
          />
        }
      >
        <ListState
          loading={trip.loading && !record}
          error={record ? null : trip.error}
          what="trip"
          onRetry={trip.refetch}
        />

        {record ? (
          <>
            <Text style={styles.section}>DAYS ON THE ROAD</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chips}
            >
              {days.map((d, index) => {
                const on = d === day;
                return (
                  <Pressable
                    key={d}
                    onPress={() => setDay(d)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`Show ${dayLabel(d, today)}`}
                    style={[
                      styles.chip,
                      index < days.length - 1 && styles.chipGap,
                      on && styles.chipOn,
                    ]}
                  >
                    <Text style={on ? styles.chipTextOn : styles.chipText}>
                      {dayLabel(d, today)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <DateField
              label="Or another day"
              value={chosenIsRunDay ? '' : day}
              onChange={setDay}
              placeholder="Pick a date"
              maximumDate={new Date()}
              marginBottom={10}
            />

            <View style={styles.mapWrap}>
              <MapView
                ref={mapRef}
                provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
                style={styles.map}
                initialRegion={DEFAULT_REGION}
                onMapReady={() => setMapReady(true)}
                rotateEnabled={false}
                pitchEnabled={false}
                toolbarEnabled={false}
                loadingEnabled
                loadingBackgroundColor={palette.screenBg}
                loadingIndicatorColor={palette.gold}
              >
                <PathLines points={path} />
                {pickup ? (
                  <EndPin coordinate={pickup} kind="pickup" mapReady={mapReady} title="Pickup" />
                ) : null}
                {drop ? (
                  <EndPin coordinate={drop} kind="drop" mapReady={mapReady} title="Drop" />
                ) : null}
                {first ? (
                  <TrailDot
                    coordinate={{ latitude: first.latitude, longitude: first.longitude }}
                    kind="start"
                    mapReady={mapReady}
                    title={`First fix · ${istClock(first.at)}`}
                  />
                ) : null}
                {/* The lorry where the day's fixes end — grey: a position on
                    file, not one being reported now. */}
                {/* Numbered oldest first, as every halt list numbers them. */}
                {halts.map((halt, index) => (
                  <StopPin
                    key={`halt:${halt.startedAt}:${index}`}
                    coordinate={{ latitude: halt.lat, longitude: halt.lng }}
                    text={String(haltNumbers[index])}
                    ongoing={halt.ongoing}
                    mapReady={mapReady}
                    zIndex={6}
                    accessibilityLabel={`Halt ${haltNumbers[index]}, ${stopLabel(halt)}`}
                  />
                ))}
                {last && last !== first ? (
                  <TruckMarker
                    coordinate={{ latitude: last.latitude, longitude: last.longitude }}
                    colour={truckColour({ source: 'last-known' })}
                    heading={lastHeading}
                    mapReady={mapReady}
                    zIndex={20}
                    title={`Last fix · ${istClock(last.at)}`}
                    accessibilityLabel={`Last fix, ${istClock(last.at)}`}
                  />
                ) : null}
              </MapView>
              {!day ? null : trailBusy ? (
                <View style={styles.mapBadge}>
                  <Text style={styles.mapBadgeText}>Loading {dayLabel(day, today)}…</Text>
                </View>
              ) : trail.error && !shown ? null : !fixes.length ? (
                <View style={styles.mapBadge}>
                  <Text style={styles.mapBadgeText}>
                    No GPS fixes on {dayLabel(day, today)}
                  </Text>
                </View>
              ) : null}
            </View>

            <Card padding={12}>
              <View style={styles.summaryRow}>
                <Icon name="history" size={15} color={palette.navy} />
                <Text style={styles.summary}>
                  {trail.error
                    ? trail.error
                    : trailBusy
                      ? `Loading ${dayLabel(day, today)}…`
                      : trailSummary(shown)}
                </Text>
              </View>
              {trail.error ? (
                // The failure used to be a dead end — no way to ask again.
                <Button
                  label="Try again"
                  variant="outline"
                  icon="refresh-cw"
                  iconSize={13}
                  padding={8}
                  fontSize={11}
                  gap={6}
                  borderColor={palette.border}
                  onPress={refetchTrail}
                  style={styles.retry}
                />
              ) : (
                // The web "Location on" card's words: "Trips: #A, #B".
                <Text style={styles.trips}>
                  {shown?.trips.length
                    ? `Trips: ${shown.trips.map(r => `#${r}`).join(', ')}`
                    : 'No trip ran on this day'}
                </Text>
              )}
            </Card>
          </>
        ) : null}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  chips: { marginBottom: s(10), flexGrow: 0 },
  chip: {
    paddingVertical: s(6),
    paddingHorizontal: s(12),
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  chipGap: { marginRight: s(6) },
  chipOn: { backgroundColor: palette.navy, borderColor: palette.navy },
  chipText: font(10, '700', { color: palette.navy }),
  chipTextOn: font(10, '800', { color: palette.white }),
  mapWrap: {
    height: s(300),
    borderRadius: radius.card,
    overflow: 'hidden',
    marginBottom: s(10),
    backgroundColor: palette.screenBg,
  },
  map: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  mapBadge: {
    position: 'absolute',
    bottom: s(10),
    left: s(10),
    right: s(10),
    alignItems: 'center',
  },
  mapBadgeText: {
    ...font(10, '700', { color: palette.white }),
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    borderRadius: radius.full,
    backgroundColor: 'rgba(0,0,0,0.6)',
    overflow: 'hidden',
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  summary: { ...font(11, '800', { color: palette.navy }), marginLeft: s(8), flex: 1 },
  trips: {
    ...font(9.5, '600', { color: palette.slate500 }),
    marginTop: s(6),
  },
  retry: { marginTop: s(10) },
});
