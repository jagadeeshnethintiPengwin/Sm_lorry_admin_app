import React, { useMemo, useState } from 'react';
import { Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import MapView, { PROVIDER_DEFAULT, PROVIDER_GOOGLE } from 'react-native-maps';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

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
import { PathLines, StopPin, TrailDot, TruckMarker } from '@components/map';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
import { tripService, type Halt } from '@services/fleet.service';
import { recordService } from '@services/fleetRecords.service';
import {
  cleanTrail,
  clockOf,
  regionFor,
  shiftDay,
  todayInput,
  trailSummary,
  type DayTrail,
} from '@utils/trail';
import { tripStatusMeta } from '@utils/fleetRecords';
import {
  lastBearing,
  stopLabel,
  stopNumbers,
  truckColour,
  type PathPoint,
} from '@utils/mapGraphics';

import { readHalts } from './tracking/hooks';

/**
 * Where a lorry went on one day — the web profile's Geo Location tab with its
 * date picker.
 *
 *   ‹ day › stepper and date field · the day's path (the clean "Completed"
 *   blue line every SMT map draws, nothing on it) from its start to the lorry at the
 *   last fix · the day in numbers (fixes, tracked km, first and last fix, top
 *   speed) · the trips that ran that day
 *
 * `GET vehicles/:id/trail?date=` stitches the fixes of every trip that
 * overlapped the day, so a lorry that ran two short hauls shows both. A day
 * with no fixes still shows where the GPS box last put the lorry, when it has
 * reported at all, rather than an empty map.
 */
type Rt = RouteProp<RootStackParamList, 'VehicleTrail'>;

const MAP_HEIGHT = 260;
const NO_HALTS: Halt[] = [];

export const VehicleTrailScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const today = useMemo(() => todayInput(), []);
  const [day, setDay] = useState(today);

  const { data, loading, refreshing, error, refetch } = useApi<DayTrail>(
    () => recordService.vehicleTrail(params.vehicleId, day),
    [params.vehicleId, day],
  );
  /*
   * The trail comes straight off the wire, unchecked — a body without
   * `trips` threw "Cannot read property 'length' of undefined" here and took
   * the screen down with it.
   */
  const trips = useMemo(() => (Array.isArray(data?.trips) ? data.trips : []), [data]);

  /*
   * Where the lorry sat still too long on the trips that ran that day — every
   * SMT map pins its halts. The trail carries none, so each of the day's
   * trips' own tracking read is asked for them (the web profile's Geo tab
   * reads the same); a trip whose read fails just pins nothing.
   */
  const tripKey = trips.map(trip => trip.id).filter(Boolean).join(',');
  const haltRead = useApi<{ key: string; halts: Halt[] }>(
    () =>
      Promise.all(
        (tripKey ? tripKey.split(',') : []).map(id =>
          tripService
            .tracking(id)
            .then(tracking => readHalts(tracking?.halts))
            .catch(() => NO_HALTS),
        ),
      ).then(lists => ({ key: tripKey, halts: lists.flat() })),
    [tripKey],
  );
  // Only the halts of the trips on show — never the last day's under this one's.
  const halts = useMemo(
    () => (haltRead.data?.key === tripKey ? haltRead.data.halts : NO_HALTS),
    [haltRead.data, tripKey],
  );
  const haltNumbers = useMemo(() => stopNumbers(halts, halt => halt.startedAt), [halts]);
  const refetchHalts = haltRead.refetch;
  const refresh = () => {
    refetch();
    refetchHalts();
  };

  const points = useMemo(() => cleanTrail(data?.positions), [data]);
  const summary = useMemo(() => trailSummary(points), [points]);
  /* The fixes, timed — so a silence reads as a hole, not a road driven. */
  const path = useMemo<PathPoint[]>(
    () => points.map(p => ({ latitude: p.lat, longitude: p.lng, t: Date.parse(p.recordedAt) })),
    [points],
  );
  // The lorry at the last fix faces the way it was last moving.
  const lastHeading = useMemo(() => lastBearing(path) ?? 0, [path]);

  /*
   * The map is rebuilt for each day (its key), and its markers take their
   * pictures once *that* map is up — so "ready" belongs to one key.
   */
  const mapKey = `${day}-${points.length}`;
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const mapReady = readyKey === mapKey;

  const { lastLat, lastLng } = params;
  const parked = useMemo(
    () => (lastLat != null && lastLng != null ? { lat: lastLat, lng: lastLng } : null),
    [lastLat, lastLng],
  );
  const region = useMemo(
    () =>
      regionFor(points.length ? points : parked ? [parked] : []) ?? {
        latitude: 17.385,
        longitude: 78.4867,
        latitudeDelta: 3,
        longitudeDelta: 3,
      },
    [points, parked],
  );

  const first = points[0] ?? null;
  const last = points[points.length - 1] ?? null;

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Day Trail"
        subtitle={params.registration}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content
        padding={12}
        safeBottom
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={palette.navy} />
        }
      >
        {/* The day — stepped a day at a time, or picked outright. */}
        <View style={styles.dayRow}>
          <Pressable
            onPress={() => setDay(d => shiftDay(d, -1))}
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            style={({ pressed }) => [styles.step, pressed && styles.pressed]}
          >
            <Icon name="chevron-left" size={16} color={palette.navy} />
          </Pressable>
          <View style={styles.dayField}>
            <DateField
              value={day}
              onChange={setDay}
              maximumDate={new Date()}
              marginBottom={0}
            />
          </View>
          <Pressable
            onPress={() => setDay(d => (d >= today ? d : shiftDay(d, 1)))}
            disabled={day >= today}
            accessibilityRole="button"
            accessibilityLabel="Next day"
            accessibilityState={{ disabled: day >= today }}
            style={({ pressed }) => [
              styles.step,
              day >= today && styles.stepOff,
              pressed && styles.pressed,
            ]}
          >
            <Icon name="chevron-right" size={16} color={palette.navy} />
          </Pressable>
        </View>

        <ListState
          loading={loading}
          error={error}
          empty={false}
          what="the trail"
          onRetry={refetch}
        />

        {!loading && !error ? (
          <>
            <View style={styles.mapWrap}>
              <MapView
                key={mapKey}
                provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
                style={styles.map}
                initialRegion={region}
                onMapReady={() => setReadyKey(mapKey)}
                // North-up: the truck is turned against the screen (see `TruckMarker`).
                rotateEnabled={false}
                toolbarEnabled={false}
                loadingEnabled
                loadingBackgroundColor={palette.screenBg}
                loadingIndicatorColor={palette.gold}
              >
                <PathLines points={path} />
                {first ? (
                  <TrailDot
                    coordinate={{ latitude: first.lat, longitude: first.lng }}
                    kind="start"
                    mapReady={mapReady}
                    title={`Start · ${clockOf(first.recordedAt)}`}
                  />
                ) : null}
                {/* The lorry where the day's fixes end — grey: a position on
                    file, not one being reported now. */}
                {last && points.length > 1 ? (
                  <TruckMarker
                    coordinate={{ latitude: last.lat, longitude: last.lng }}
                    colour={truckColour({ source: 'last-known' })}
                    heading={lastHeading}
                    mapReady={mapReady}
                    zIndex={20}
                    title={`Last fix · ${clockOf(last.recordedAt)}`}
                    accessibilityLabel={`Last fix, ${clockOf(last.recordedAt)}`}
                  />
                ) : null}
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
                {points.length === 0 && parked ? (
                  <TruckMarker
                    coordinate={{ latitude: parked.lat, longitude: parked.lng }}
                    colour={truckColour({ source: 'last-known' })}
                    heading={0}
                    source="last-known"
                    mapReady={mapReady}
                    zIndex={20}
                    title="Last reported position"
                    accessibilityLabel="Last reported position"
                  />
                ) : null}
              </MapView>
              {points.length === 0 ? (
                <View style={styles.mapNote} pointerEvents="none">
                  <Text style={styles.mapNoteText}>
                    {parked
                      ? 'No movement recorded this day — showing where the tracker last put the lorry.'
                      : 'No movement recorded this day.'}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* The day's drives and numbered stops, WheelsEye-style. */}
            <Button
              label="Route history"
              variant="outline"
              icon="history"
              iconSize={13}
              padding={9}
              fontSize={11}
              gap={6}
              borderColor={palette.border}
              accessibilityHint="Lists the day's drives and numbered stops over the road driven"
              onPress={() =>
                navigation.navigate('RouteHistory', { registration: params.registration, day })
              }
              style={styles.routeBtn}
            />

            <Text style={styles.section}>THE DAY</Text>
            <Card padding={0} clip>
              <View style={styles.statRow}>
                <Stat label="Tracked" value={`${summary.km} km`} />
                <Stat label="Fixes" value={String(summary.points)} divider />
                <Stat
                  label="Top speed"
                  value={summary.topSpeedKph === null ? '—' : `${summary.topSpeedKph} km/h`}
                  divider
                />
              </View>
              <View style={[styles.statRow, styles.statRowDivider]}>
                <Stat label="First fix" value={clockOf(summary.firstAt)} />
                <Stat label="Last fix" value={clockOf(summary.lastAt)} divider />
                <Stat label="Trips" value={String(trips.length)} divider />
              </View>
            </Card>
            <Text style={styles.footnote}>
              Tracked km is measured along the fixes — close to, and never more than,
              the road driven.
            </Text>

            {trips.length > 0 ? (
              <>
                <Text style={styles.section}>TRIPS THAT DAY</Text>
                <Card padding={0} clip>
                  {trips.map((trip, index) => (
                    <Pressable
                      key={trip.id}
                      onPress={() => navigation.navigate('TripDetails', { tripId: trip.id })}
                      accessibilityRole="button"
                      accessibilityLabel={`Open trip ${trip.reference}`}
                      style={({ pressed }) => [
                        styles.trip,
                        index > 0 && styles.tripDivider,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Icon name="route" size={14} color={palette.gold} />
                      <Text style={styles.tripRef}>#{trip.reference}</Text>
                      <Text style={styles.tripStatus}>{tripStatusMeta(trip.status, trip).label}</Text>
                      <Icon name="chevron-right" size={13} color={palette.slate300} />
                    </Pressable>
                  ))}
                </Card>
              </>
            ) : null}
          </>
        ) : null}
      </Content>
    </Screen>
  );
};

const Stat: React.FC<{ label: string; value: string; divider?: boolean }> = ({
  label,
  value,
  divider,
}) => (
  <View style={[styles.stat, divider && styles.statDivider]}>
    <Text style={styles.statValue} numberOfLines={1}>
      {value}
    </Text>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  dayRow: { flexDirection: 'row', alignItems: 'center', marginBottom: s(10) },
  step: {
    width: s(34),
    height: s(34),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOff: { opacity: 0.35 },
  dayField: { flex: 1, marginHorizontal: s(8) },
  mapWrap: {
    height: s(MAP_HEIGHT),
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.mapBg,
  },
  map: { flex: 1 },
  mapNote: {
    position: 'absolute',
    left: s(10),
    right: s(10),
    bottom: s(10),
    paddingVertical: s(7),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  mapNoteText: font(9.5, '700', { color: palette.navy, lineHeight: 1.4 }),
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 0.8 }),
    marginTop: s(14),
    marginBottom: s(6),
  },
  statRow: { flexDirection: 'row' },
  statRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  stat: { flex: 1, alignItems: 'center', paddingVertical: s(9) },
  statDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: palette.divider,
  },
  statValue: font(13, '800', { color: palette.navy }),
  statLabel: {
    ...font(7.5, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    textTransform: 'uppercase',
    marginTop: s(2),
  },
  routeBtn: { marginTop: s(8) },
  footnote: {
    ...font(8.5, '500', { color: palette.slate400, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  trip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(10),
    paddingHorizontal: s(11),
  },
  tripDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  tripRef: { flex: 1, marginLeft: s(8), ...font(11, '800', { color: palette.navy }) },
  tripStatus: { ...font(8.5, '800', { color: palette.slate500 }), marginRight: s(6) },
});
