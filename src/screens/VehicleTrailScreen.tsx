import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from 'react-native-maps';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Card,
  Content,
  DateField,
  Icon,
  ListState,
  Screen,
} from '@components/index';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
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

/**
 * Where a lorry went on one day — the web profile's Geo Location tab with its
 * date picker.
 *
 *   ‹ day › stepper and date field · the day's path (navy casing, gold line)
 *   from a green start to a red finish · the day in numbers (fixes, tracked
 *   km, first and last fix, top speed) · the trips that ran that day
 *
 * `GET vehicles/:id/trail?date=` stitches the fixes of every trip that
 * overlapped the day, so a lorry that ran two short hauls shows both. A day
 * with no fixes still shows where the GPS box last put the lorry, when it has
 * reported at all, rather than an empty map.
 */
type Rt = RouteProp<RootStackParamList, 'VehicleTrail'>;

const MAP_HEIGHT = 260;

export const VehicleTrailScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { params } = useRoute<Rt>();
  const today = useMemo(() => todayInput(), []);
  const [day, setDay] = useState(today);

  const { data, loading, error, refetch } = useApi<DayTrail>(
    () => recordService.vehicleTrail(params.vehicleId, day),
    [params.vehicleId, day],
  );

  const points = useMemo(() => cleanTrail(data?.positions), [data]);
  const summary = useMemo(() => trailSummary(points), [points]);
  const path = useMemo(
    () => points.map(p => ({ latitude: p.lat, longitude: p.lng })),
    [points],
  );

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

      <Content padding={12} safeBottom>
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
                key={`${day}-${points.length}`}
                provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
                style={styles.map}
                initialRegion={region}
                toolbarEnabled={false}
                loadingEnabled
                loadingBackgroundColor={palette.screenBg}
                loadingIndicatorColor={palette.gold}
              >
                {path.length > 1 ? (
                  <>
                    <Polyline
                      coordinates={path}
                      strokeColor="rgba(13,38,71,0.35)"
                      strokeWidth={s(6)}
                      lineCap="round"
                    />
                    <Polyline
                      coordinates={path}
                      strokeColor={palette.gold}
                      strokeWidth={s(3)}
                      lineCap="round"
                    />
                  </>
                ) : null}
                {first ? (
                  <Marker
                    coordinate={{ latitude: first.lat, longitude: first.lng }}
                    anchor={{ x: 0.5, y: 0.5 }}
                    tracksViewChanges={false}
                    title={`Start · ${clockOf(first.recordedAt)}`}
                  >
                    <View style={[styles.marker, styles.markerStart]}>
                      <Icon name="map-pin" size={13} color={palette.white} />
                    </View>
                  </Marker>
                ) : null}
                {last && points.length > 1 ? (
                  <Marker
                    coordinate={{ latitude: last.lat, longitude: last.lng }}
                    anchor={{ x: 0.5, y: 0.5 }}
                    tracksViewChanges={false}
                    title={`Last fix · ${clockOf(last.recordedAt)}`}
                  >
                    <View style={[styles.marker, styles.markerEnd]}>
                      <Icon name="truck" size={13} color={palette.white} />
                    </View>
                  </Marker>
                ) : null}
                {points.length === 0 && parked ? (
                  <Marker
                    coordinate={{ latitude: parked.lat, longitude: parked.lng }}
                    anchor={{ x: 0.5, y: 0.5 }}
                    tracksViewChanges={false}
                    title="Last reported position"
                  >
                    <View style={[styles.marker, styles.markerParked]}>
                      <Icon name="truck" size={13} color={palette.white} />
                    </View>
                  </Marker>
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
                <Stat label="Trips" value={String(data?.trips.length ?? 0)} divider />
              </View>
            </Card>
            <Text style={styles.footnote}>
              Tracked km is measured along the fixes — close to, and never more than,
              the road driven.
            </Text>

            {data && data.trips.length > 0 ? (
              <>
                <Text style={styles.section}>TRIPS THAT DAY</Text>
                <Card padding={0} clip>
                  {data.trips.map((trip, index) => (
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
                      <Text style={styles.tripStatus}>{tripStatusMeta(trip.status).label}</Text>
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
  marker: {
    width: s(26),
    height: s(26),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: palette.white,
  },
  markerStart: { backgroundColor: palette.green },
  markerEnd: { backgroundColor: palette.red },
  markerParked: { backgroundColor: palette.navy },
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
