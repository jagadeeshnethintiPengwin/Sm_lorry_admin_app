import React, { memo, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';

import { CenterModal } from './CenterModal';
import { PaperList } from '@components/common/DocumentDates';
import { Icon } from '@components/common/Icon';
import { ListState } from '@components/common/ListState';
import { Loader } from '@components/common/Loader';
import { RadialGlow } from '@components/common/RadialGlow';
import { ListSearchBar } from '@components/common/ListSearch';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { hp, s } from '@theme/metrics';
import { vehicleService, type AdminVehicle } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { vehiclePapers } from '@utils/fleetPapers';
import { collectAllPages } from '@utils/listPaging';

/**
 * Every lorry in the fleet, a full page (100) at a time.
 *
 * This read `vehicles?limit=100` once, so in a fleet past a hundred the spare
 * lorries on later pages were never offered — the office was told "Every
 * lorry already has a driver" with free ones on page two. The server has no
 * "unassigned" filter, so the whole fleet is read and the free ones picked
 * out here; the search box below then narrows a long list.
 */
export async function readWholeFleet(): Promise<{ items: AdminVehicle[] }> {
  const all = await collectAllPages<AdminVehicle>(async (page, limit) => {
    const result = await vehicleService.page({ page, limit });
    const total = Number(result.meta?.total);
    return {
      items: result.items,
      total: Number.isFinite(total) ? total : result.items.length,
      page,
      counts: {},
    };
  });
  return { items: all.items };
}

/** Whether a lorry answers what was typed — plate (spaces ignored), type, make or model. */
export function vehicleMatches(vehicle: AdminVehicle, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) {
    return true;
  }
  const squash = (v: unknown) => String(v ?? '').toLowerCase().replace(/\s+/g, '');
  if (squash(vehicle.registration).includes(q.replace(/\s+/g, ''))) {
    return true;
  }
  return [vehicle.type, vehicle.capacity, vehicle.make, vehicle.model]
    .map(v => String(v ?? '').toLowerCase())
    .some(v => v.includes(q));
}

/**
 * Gives a driver a lorry.
 *
 * The roster's Assign button had no `onPress` at all — it rendered, it
 * pressed, and nothing happened. This is what it needed to open.
 *
 * Only lorries with nobody on them are offered. `Vehicle_driverId_key` is a
 * unique index, so a vehicle that already has a driver cannot take another;
 * listing one would be offering a choice the API is bound to refuse.
 *
 * Each lorry carries its RC / INS / FIT / PUC with their Issued · Valid till
 * dates, so a truck whose insurance has lapsed is not handed out unnoticed.
 */
export type AssignVehicleDialogProps = {
  visible: boolean;
  /** Named in the heading so it is obvious who is being given a lorry. */
  driverName: string;
  busy?: boolean;
  /** The failure from the last attempt, if it failed. */
  error?: string | null;
  onAssign: (vehicleId: string) => void;
  onClose: () => void;
};

const AssignVehicleDialogComponent: React.FC<AssignVehicleDialogProps> = ({
  visible,
  driverName,
  busy = false,
  error = null,
  onAssign,
  onClose,
}) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  /*
   * Each opening starts with nothing picked. The dialog stays mounted on the
   * roster, so the last pick survived the close — and on the next driver's
   * Assign the button was already lit, for a lorry that had since been
   * handed out and was no longer even in the list.
   */
  useEffect(() => {
    if (!visible) {
      setChosen(null);
      setQuery('');
    }
  }, [visible]);

  /*
   * Read when the dialog opens rather than once on mount.
   *
   * Which lorries are spare changes while the roster is on screen — another
   * operator assigning one, a trip ending. Reading at open means the list is
   * what is true now, not what was true when the screen loaded.
   */
  const { data, loading, refreshing, error: loadError, refetch } = useApi(
    () => (visible ? readWholeFleet() : Promise.resolve(null)),
    [visible],
  );
  // A retry after a failure re-reads as a refresh, with no list to keep up.
  const reading = loading || (refreshing && !data);

  const spare = useMemo(
    () => (data?.items ?? []).filter(vehicle => !vehicle.driverId),
    [data],
  );
  const free = useMemo(() => {
    const now = new Date();
    return spare
      .filter(vehicle => vehicleMatches(vehicle, query))
      .map(vehicle => ({ vehicle, papers: vehiclePapers(vehicle, now) }));
  }, [spare, query]);

  return (
    <CenterModal
      visible={visible}
      onClose={onClose}
      dismissOnBackdropPress={!busy}
      padding={0}
    >
      <LinearGradient
        colors={gradients.navyHero as unknown as string[]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <RadialGlow
          size={110}
          color={palette.gold}
          opacity={0.28}
          top={-34}
          right={-24}
        />
        <View style={styles.well}>
          <Icon name="truck" size={20} color={palette.gold} />
        </View>
        <Text style={styles.title}>Assign a vehicle</Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {driverName}
        </Text>
      </LinearGradient>

      <View style={styles.body}>
        {reading ? (
          <View style={styles.state}>
            <Loader size={26} label="Loading vehicles…" />
          </View>
        ) : loadError ? (
          // A failed read is not an empty yard: "No spare vehicle" here sent
          // the office looking for lorries when it was the signal that failed.
          <ListState error={loadError} what="vehicles" onRetry={refetch} />
        ) : spare.length === 0 ? (
          <View style={styles.state}>
            <Text style={styles.stateTitle}>No spare vehicle</Text>
            <Text style={styles.stateBody}>
              Every lorry already has a driver. Free one up first, then assign.
            </Text>
          </View>
        ) : (
          <>
          {/* A long fleet is searched, not scrolled — shown once there is a list to narrow. */}
          {spare.length > 6 ? (
            <ListSearchBar
              value={query}
              onChangeText={setQuery}
              placeholder="Search plate or type"
              accessibilityLabel="Search spare vehicles"
              style={styles.search}
            />
          ) : null}
          {free.length === 0 ? (
            <View style={styles.state}>
              <Text style={styles.stateTitle}>No match</Text>
              <Text style={styles.stateBody}>
                No spare lorry matches “{query.trim()}”.
              </Text>
            </View>
          ) : (
          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {free.map(({ vehicle, papers }, index) => {
              const id = String(vehicle.id);
              const isChosen = id === chosen;
              return (
                <Pressable
                  key={id}
                  onPress={() => setChosen(id)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isChosen }}
                  accessibilityLabel={String(vehicle.registration ?? 'Vehicle')}
                  style={({ pressed }) => [
                    styles.option,
                    index > 0 && styles.optionGap,
                    isChosen && styles.optionOn,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.tile, isChosen && styles.tileOn]}>
                    <Icon
                      name={isChosen ? 'check' : 'truck'}
                      size={14}
                      color={isChosen ? palette.white : palette.slate400}
                      strokeWidth={isChosen ? 3 : 2}
                    />
                  </View>
                  <View style={styles.optionBody}>
                    <Text style={styles.reg} numberOfLines={1}>
                      {String(vehicle.registration ?? '—')}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {[vehicle.type, vehicle.capacity]
                        .filter(Boolean)
                        .join(' · ') || 'No details'}
                    </Text>
                    <PaperList
                      papers={papers}
                      chip="issues"
                      style={styles.papers}
                    />
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          )}
          </>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.actions}>
          <Pressable
            onPress={onClose}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
          >
            <Text style={styles.cancelText}>CANCEL</Text>
          </Pressable>

          <Pressable
            onPress={() => chosen && onAssign(chosen)}
            // Nothing to assign until one is picked, and the API needs a real
            // id — an enabled button with nothing chosen is a guaranteed 400.
            disabled={busy || !chosen}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.confirm,
              (busy || !chosen) && styles.confirmOff,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.confirmText}>
              {busy ? 'ASSIGNING…' : 'ASSIGN'}
            </Text>
          </Pressable>
        </View>
      </View>
    </CenterModal>
  );
};

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    paddingTop: s(20),
    paddingBottom: s(16),
    paddingHorizontal: s(18),
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  well: {
    width: s(42),
    height: s(42),
    borderRadius: radius.full,
    backgroundColor: 'rgba(245,166,35,0.18)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(245,166,35,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(10),
  },
  title: font(13, '800', { color: palette.white, letterSpacing: -0.2 }),
  subtitle: {
    ...font(9, '600', { color: palette.white, letterSpacing: 0.2 }),
    opacity: 0.75,
    marginTop: s(3),
  },

  body: { padding: s(14), flexShrink: 1, minHeight: 0 },
  search: { marginBottom: s(10) },
  list: { maxHeight: hp(38), flexShrink: 1, minHeight: 0 },
  listContent: { paddingVertical: s(3), paddingHorizontal: s(2) },

  // Top-aligned: the papers make the row tall, and the tile belongs by the plate.
  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(11),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.xl,
    backgroundColor: palette.white,
  },
  optionGap: { marginTop: s(8) },
  optionOn: { backgroundColor: palette.goldTint, borderColor: palette.gold },
  tile: {
    width: s(32),
    height: s(32),
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surfaceAlt,
    flexShrink: 0,
  },
  tileOn: { backgroundColor: palette.gold },
  optionBody: { flex: 1, minWidth: 0, marginLeft: s(12) },
  reg: font(11, '800', { color: palette.navy }),
  meta: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(1) },
  papers: { marginTop: s(6) },

  state: { alignItems: 'center', paddingVertical: s(22) },
  stateTitle: font(12, '800', { color: palette.navy }),
  stateBody: {
    ...font(9, '600', { color: palette.slate500 }),
    textAlign: 'center',
    lineHeight: s(14),
    marginTop: s(4),
  },

  error: {
    ...font(9, '700', { color: palette.red }),
    textAlign: 'center',
    marginTop: s(10),
  },

  actions: {
    flexDirection: 'row',
    marginTop: s(10),
    paddingTop: s(12),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  cancel: {
    flex: 1,
    marginRight: s(8),
    paddingVertical: s(11),
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: palette.surfaceAlt,
  },
  cancelText: font(10, '800', { color: palette.slate500, letterSpacing: 1.2 }),
  confirm: {
    flex: 1.4,
    paddingVertical: s(11),
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: palette.gold,
  },
  confirmOff: { opacity: 0.45 },
  confirmText: font(10, '800', { color: palette.navy, letterSpacing: 1.2 }),
  pressed: { opacity: 0.75 },
});

export const AssignVehicleDialog = memo(AssignVehicleDialogComponent);
AssignVehicleDialog.displayName = 'AssignVehicleDialog';
