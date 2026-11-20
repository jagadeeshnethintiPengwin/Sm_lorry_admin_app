import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Card,
  Content,
  FleetPapers,
  Footer,
  Icon,
  ListState,
  PaperList,
  Screen,
} from '@components/index';
import { Select } from '@components/inputs/Select';
import { ConfirmDialog } from '@components/modals/ConfirmDialog';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { RootStackParamList } from '@navigation/types';
import { driverService, tripService, vehicleService } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { driverPapers, vehiclePapers } from '@utils/fleetPapers';
import { tripStatusLabel } from '@utils/tripPhase';
import {
  REPLACEMENT_WORDS,
  assignmentHistory,
  lockedHalves,
  outstandingReplacement,
  replacementNeedOf,
  replacementReason,
  type ReplacementNeed,
} from '@utils/tripAlerts';

/**
 * Reassign Trip — the office's escape hatch when a lorry breaks down, a driver
 * cannot continue, or the wrong one was sent.
 *
 * The web panel's reassign, brought to the admin app: swap the driver, the
 * vehicle, or both on one live trip. Each picker defaults to *keeping* what is
 * there, so changing one leaves the other alone. The pickers list only what is
 * actually free — `drivers/available` and `vehicles/available` both leave out
 * anything on another live trip (and vehicles in maintenance) — with the
 * current one offered separately as the "keep" default, since it never appears
 * in its own free list. The API makes the same refusals server-side, so nothing
 * shown here can double-book.
 *
 * Every candidate — and the one being kept — shows its papers with their
 * Issued · Valid till dates, in the picker and under it once chosen, so a
 * swap is never made onto a lapsed licence or policy without seeing it.
 */
type Nav = NativeStackNavigationProp<RootStackParamList, 'ReassignTrip'>;
type Rt = RouteProp<RootStackParamList, 'ReassignTrip'>;

type Dialog = {
  tone: ConfirmTone;
  icon?: IconName;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

const KEEP = '';

export const ReassignTripScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { tripId, need: askedNeed } = useRoute<Rt>().params;

  const trip = useApi(() => tripService.get(tripId), [tripId]);
  const roster = useApi(() => driverService.available(), []);
  const fleet = useApi(() => vehicleService.available(), []);

  const [newDriverId, setNewDriverId] = useState(KEEP);
  const [newVehicleId, setNewVehicleId] = useState(KEEP);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const data = (trip.data ?? null) as Record<string, any> | null;
  const reference: string = data?.reference ?? '';
  const status: string = data?.status ?? '';
  const currentDriverId: string = data?.driverId ?? '';
  const currentDriverName: string = data?.driver?.user?.name ?? 'current driver';
  const currentVehicleReg: string = data?.vehicle?.registration ?? 'current vehicle';
  const currentVehicleId: string = data?.vehicleId ?? data?.vehicle?.id ?? '';

  /*
   * The pair on the trip now, read in full for their papers — the trip joins
   * the vehicle's columns and the driver's name, not their documents.
   */
  const currentDriver = useApi(
    () =>
      currentDriverId ? driverService.get(currentDriverId) : Promise.resolve(null),
    [currentDriverId],
  );
  const currentVehicle = useApi(
    () =>
      currentVehicleId
        ? vehicleService.get(currentVehicleId)
        : Promise.resolve(null),
    [currentVehicleId],
  );

  // Only a trip still running can move. A delivered or cancelled one is settled,
  // and the API refuses it — so the screen says so rather than offering pickers
  // that lead to a rejection.
  const live =
    (status === 'SCHEDULED' || status === 'IN_TRANSIT') && !data?.deliveredAt;

  /*
   * What the driver asked to have replaced — handed in by the alert or the
   * banner that opened this screen, else read off the trip's outstanding
   * request. It binds the swap: the server refuses to change the half that
   * was not asked for until the request is answered (a driver whose clutch
   * has gone expects to keep the load), so that half is locked here rather
   * than left to fail on Reassign.
   */
  const request = useMemo(
    () => outstandingReplacement(data?.events),
    [data?.events],
  );
  const need: ReplacementNeed | null =
    askedNeed ?? replacementNeedOf(request?.note) ?? null;
  // Binding only while the request is outstanding — answered, the next swap
  // may change anything, exactly as the server allows.
  const locked = lockedHalves(request ? need : null);
  const history = useMemo(
    () =>
      assignmentHistory(data?.events, {
        driver: currentDriverName,
        vehicle: currentVehicleReg,
      }),
    [data?.events, currentDriverName, currentVehicleReg],
  );

  const driverOptions = useMemo(() => {
    const now = new Date();
    return [
      {
        value: KEEP,
        label: `Keep ${currentDriverName}`,
        detail: currentDriver.data ? (
          <PaperList papers={driverPapers(currentDriver.data, now)} />
        ) : undefined,
      },
      ...(roster.data ?? []).map(row => {
        const user = (row.user ?? {}) as { name?: string };
        return {
          value: String(row.id),
          label: user.name ?? 'Driver',
          detail: <PaperList papers={driverPapers(row, now)} />,
        };
      }),
    ];
  }, [roster.data, currentDriverName, currentDriver.data]);

  const vehicleOptions = useMemo(() => {
    const now = new Date();
    return [
      {
        value: KEEP,
        label: `Keep ${currentVehicleReg}`,
        detail: currentVehicle.data ? (
          <PaperList papers={vehiclePapers(currentVehicle.data, now)} chip="issues" />
        ) : undefined,
      },
      ...(fleet.data ?? []).map(row => {
        const v = row as { registration?: string; type?: string };
        return {
          value: String(row.id),
          label: [v.registration ?? 'Vehicle', v.type && `(${v.type})`]
            .filter(Boolean)
            .join(' '),
          detail: <PaperList papers={vehiclePapers(row, now)} chip="issues" />,
        };
      }),
    ];
  }, [fleet.data, currentVehicleReg, currentVehicle.data]);

  // Whoever the trip will run with once saved: the new pick, or the one kept.
  const selectedDriver = newDriverId
    ? (roster.data ?? []).find(row => String(row.id) === newDriverId) ?? null
    : currentDriver.data;
  const selectedVehicle = newVehicleId
    ? (fleet.data ?? []).find(row => String(row.id) === newVehicleId) ?? null
    : currentVehicle.data;

  const chosenDriverName =
    driverOptions.find(o => o.value === newDriverId)?.label ?? '';
  const chosenVehicleName =
    vehicleOptions.find(o => o.value === newVehicleId)?.label ?? '';

  const commit = useCallback(async () => {
    setBusy(true);
    try {
      await tripService.reassign(tripId, {
        // The endpoint always needs a driver; send the current one unchanged
        // when only the vehicle is being swapped.
        driverId: newDriverId || currentDriverId,
        ...(newVehicleId ? { vehicleId: newVehicleId } : {}),
      });
      setDialog({
        tone: 'success',
        icon: 'check',
        title: 'Trip reassigned',
        message: `#${reference} has been updated and the driver notified.`,
        confirmLabel: 'Done',
        onConfirm: () => {
          setDialog(null);
          navigation.goBack();
        },
      });
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Could not reassign the trip';
      // The lists are a snapshot: another dispatcher can take the same driver or
      // lorry between this screen loading and Reassign being pressed. Re-read
      // both so the next choice is made from what is free now.
      if (/already on (another live )?trip|maintenance/i.test(detail)) {
        roster.refetch();
        fleet.refetch();
      }
      setDialog({
        tone: 'danger',
        icon: 'alert-circle',
        title: 'Could not reassign',
        message: detail,
        confirmLabel: 'Close',
        onConfirm: () => setDialog(null),
      });
    } finally {
      setBusy(false);
    }
  }, [
    tripId,
    newDriverId,
    newVehicleId,
    currentDriverId,
    reference,
    navigation,
    roster,
    fleet,
  ]);

  const askConfirm = useCallback(() => {
    if (!newDriverId && !newVehicleId) {
      setDialog({
        tone: 'gold',
        icon: 'user-cog',
        title: 'Nothing to change',
        message:
          need === 'vehicle'
            ? 'Pick the lorry to swap in.'
            : need === 'driver'
              ? 'Pick the driver to swap in.'
              : 'Pick a new driver or a new vehicle to swap in.',
        confirmLabel: 'Got it',
        onConfirm: () => setDialog(null),
      });
      return;
    }
    const lines = [
      newDriverId ? `Driver → ${chosenDriverName}` : null,
      newVehicleId ? `Vehicle → ${chosenVehicleName}` : null,
    ].filter(Boolean);
    setDialog({
      tone: 'gold',
      icon: 'user-cog',
      title: `Reassign #${reference}?`,
      message: `${lines.join('\n')}\n\nWhatever is replaced is freed for the pool.`,
      confirmLabel: 'Reassign',
      cancelLabel: 'Cancel',
      onConfirm: commit,
    });
  }, [
    newDriverId,
    newVehicleId,
    chosenDriverName,
    chosenVehicleName,
    reference,
    commit,
    need,
  ]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Reassign Trip"
        subtitle={reference ? `#${reference}` : 'Loading…'}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content>
        {/* A failed re-read keeps the trip on screen. */}
        <ListState
          loading={trip.loading}
          error={data ? null : trip.error}
          empty={!trip.loading && !trip.error && !data}
          what="trip"
          emptyIcon="truck"
          emptyHint="This trip could not be found."
          onRetry={trip.refetch}
        />

        {data ? (
          !live ? (
            <Card padding={14} style={styles.settled}>
              <Icon name="alert-circle" size={18} color={palette.red} />
              {/* Said by phase, not status: a handed-over trip is still
                  IN_TRANSIT and read "is in transit and can no longer be
                  reassigned", which contradicted itself. */}
              <Text style={styles.settledText}>
                #{reference} is {tripStatusLabel(data).toLowerCase()} and can
                no longer be reassigned.
              </Text>
            </Card>
          ) : (
            <>
              {request ? (
                <Card padding={12} style={styles.ask}>
                  <View style={styles.askHead}>
                    <Icon name="alert-triangle" size={13} color={palette.goldText} />
                    <Text style={styles.askTitle}>
                      Driver asked for a replacement · Needs:{' '}
                      {REPLACEMENT_WORDS[need ?? 'unknown'].needs}
                    </Text>
                  </View>
                  <Text style={styles.askReason}>
                    {replacementReason(request.note) || 'No reason given.'}
                  </Text>
                  {locked.driver || locked.vehicle ? (
                    <Text style={styles.askNote}>
                      {locked.driver
                        ? 'They asked for another lorry, so only the lorry can be changed here.'
                        : 'They asked for another driver, so only the driver can be changed here.'}
                    </Text>
                  ) : null}
                </Card>
              ) : null}

              <Text style={styles.hint}>
                Change the driver, the vehicle, or both. Change one and the other
                stays as it is. Whatever is replaced goes back to the pool, and
                the driver is notified.
              </Text>

              {/* Everyone and everything this trip has carried — so a swap
                  after a breakdown shows who has been on it before. */}
              {history.drivers.length > 1 || history.vehicles.length > 1 ? (
                <Card padding={12} style={styles.card}>
                  <Text style={styles.label}>ASSIGNED ON THIS TRIP</Text>
                  <Text style={styles.historyLine}>
                    Drivers: {history.drivers.join(', ')}
                  </Text>
                  <Text style={styles.historyLine}>
                    Vehicles: {history.vehicles.join(', ')}
                  </Text>
                </Card>
              ) : null}

              {/* The free lists failing to load left the pickers holding only
                  "Keep …" — read as nobody being free, with no way to ask
                  again. */}
              {roster.error || fleet.error ? (
                <Pressable
                  onPress={() => {
                    if (roster.error) {
                      roster.refetch();
                    }
                    if (fleet.error) {
                      fleet.refetch();
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading the free drivers and vehicles"
                  style={({ pressed }) => [styles.listError, pressed && styles.pressed]}
                >
                  <Icon name="alert-circle" size={14} color={palette.red} />
                  <Text style={styles.listErrorText}>
                    {roster.error && fleet.error
                      ? 'Could not load the free drivers and vehicles.'
                      : roster.error
                        ? 'Could not load the free drivers.'
                        : 'Could not load the free vehicles.'}{' '}
                    Tap to try again.
                  </Text>
                </Pressable>
              ) : null}

              <Card padding={14} style={styles.card}>
                <Text style={styles.label}>
                  <Icon name="user-cog" size={12} color={palette.red} /> DRIVER
                </Text>
                {locked.driver ? (
                  <LockedHalf
                    text={`Keeps ${currentDriverName} — the driver asked for another lorry.`}
                  />
                ) : (
                  <Select
                    label="Driver"
                    options={driverOptions}
                    value={newDriverId}
                    onChange={setNewDriverId}
                    marginBottom={12}
                  />
                )}
                {/* Reassigning is not refused over papers the way approving a
                    booking is, so the not-approved notice is amber here. */}
                {selectedDriver ? (
                  <FleetPapers
                    of="driver"
                    record={selectedDriver}
                    alerts
                    style={styles.papersAfterDriver}
                  />
                ) : null}

                <Text style={styles.label}>
                  <Icon name="truck" size={12} color={palette.red} /> VEHICLE
                </Text>
                {locked.vehicle ? (
                  <LockedHalf
                    text={`Keeps ${currentVehicleReg} — the driver asked for another driver.`}
                  />
                ) : (
                  <Select
                    label="Vehicle"
                    options={vehicleOptions}
                    value={newVehicleId}
                    onChange={setNewVehicleId}
                  />
                )}
                {selectedVehicle ? (
                  <FleetPapers
                    of="vehicle"
                    record={selectedVehicle}
                    chip="issues"
                    alerts
                    style={styles.papersAfterVehicle}
                  />
                ) : null}
              </Card>

              {(need === 'vehicle' && fleet.data?.length === 0) ||
              (need === 'driver' && roster.data?.length === 0) ||
              (need !== 'vehicle' &&
                need !== 'driver' &&
                roster.data?.length === 0 &&
                fleet.data?.length === 0) ? (
                <Card padding={12} style={styles.warn}>
                  <Text style={styles.warnText}>
                    {need === 'vehicle'
                      ? 'No other lorry is free right now. Free one from another trip first.'
                      : need === 'driver'
                        ? 'No other driver is free right now. Free one from another trip first.'
                        : 'No other driver or vehicle is free right now. Free one from another trip first.'}
                  </Text>
                </Card>
              ) : null}
            </>
          )
        ) : null}
      </Content>

      {data && live ? (
        <Footer>
          <Button
            label="Reassign"
            variant="primary"
            icon="user-cog"
            iconSize={15}
            padding={12}
            onPress={askConfirm}
            disabled={!newDriverId && !newVehicleId}
          />
        </Footer>
      ) : null}

      <ConfirmDialog
        visible={dialog !== null}
        tone={dialog?.tone}
        icon={dialog?.icon}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        busy={busy}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={() => (busy ? undefined : setDialog(null))}
      />
    </Screen>
  );
};

/** The half of the swap the driver's request leaves alone — shown, not offered. */
const LockedHalf: React.FC<{ text: string }> = ({ text }) => (
  <View style={styles.locked} accessibilityLabel={text}>
    <Icon name="lock" size={13} color={palette.slate500} />
    <Text style={styles.lockedText}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  ask: {
    marginBottom: s(10),
    backgroundColor: palette.goldTint,
    borderColor: palette.goldSoft,
    borderWidth: 1,
  },
  askHead: { flexDirection: 'row', alignItems: 'center' },
  askTitle: {
    ...font(10, '800', { color: palette.goldText }),
    marginLeft: s(6),
    flex: 1,
  },
  askReason: {
    ...font(11, '800', { color: palette.navy, lineHeight: 1.35 }),
    marginTop: s(6),
  },
  askNote: {
    ...font(9.5, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(4),
  },
  historyLine: {
    ...font(10, '700', { color: palette.navy, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(10),
    marginBottom: s(12),
    borderRadius: 8,
    backgroundColor: '#f7f9fc',
    borderWidth: 1,
    borderColor: palette.border,
  },
  lockedText: {
    ...font(10, '700', { color: palette.slate500, lineHeight: 1.4 }),
    marginLeft: s(8),
    flex: 1,
  },
  hint: {
    ...font(11, '500', { color: palette.slate500 }),
    marginBottom: s(12),
    lineHeight: s(16),
  },
  card: { marginBottom: s(10) },
  // 8 under the driver picker (which keeps 12 below it), 12 before VEHICLE.
  papersAfterDriver: { marginTop: -s(4), marginBottom: s(12) },
  papersAfterVehicle: { marginTop: s(8) },
  label: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(6),
  },
  settled: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.redTint,
  },
  // Icon takes no style, so the spacing after it sits on the text.
  settledText: {
    ...font(11, '600', { color: palette.navy }),
    flex: 1,
    marginLeft: s(10),
  },
  listError: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(11),
    marginBottom: s(10),
    borderRadius: 8,
    backgroundColor: palette.redTint,
    borderWidth: 1,
    borderColor: palette.redSoft,
  },
  listErrorText: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  pressed: { opacity: 0.8 },
  warn: { backgroundColor: palette.goldTint, marginTop: s(2) },
  warnText: font(10, '700', { color: palette.goldText }),
});
