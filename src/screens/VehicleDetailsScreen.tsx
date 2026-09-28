import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Button,
  Card,
  ConfirmDialog,
  Content,
  DriverGeoMap,
  Footer,
  Icon,
  IconWell,
  ImageViewerModal,
  ListState,
  RadialGlow,
  RouteView,
  Screen,
} from '@components/index';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import type { RootStackParamList } from '@navigation/types';
import { tripService, vehicleService } from '@services/fleet.service';
import type { AdminVehicle } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { openExternalUrl } from '@utils/openExternalUrl';
import { isImageDoc } from '@utils/mediaUrl';

/**
 * Screen 7 — Vehicle Details.
 *
 *   navy hero (52px truck tile, REG NUMBER, IN TRIP / INSURED / FIT OK chips) ·
 *   ASSIGNED DRIVER card with gold presence dot and call button ·
 *   CURRENT TRIP card (route rail + 21% progress) · SPECIFICATIONS 2×3 grid ·
 *   DOCUMENTS list — icon colour is the health (green valid, gold
 *   expiring, red expired) with a key beneath, an edit button per row and an
 *   eye that opens the stored scan · gold Edit Details footer
 */
/**
 * The spec grid, from the record rather than from the mock.
 *
 * Every value here was a literal — "14 Ft Truck", "7 Ton", "Tata Motors" —
 * so every lorry in the fleet opened onto the same six specifications no
 * matter which row was tapped.
 */
function specsOf(vehicle: AdminVehicle | null): Array<{ label: string; value: string }> {
  if (!vehicle) {
    return [];
  }
  return [
    { label: 'TYPE', value: String(vehicle.type ?? '—') },
    { label: 'CAPACITY', value: String(vehicle.capacity ?? '—') },
    { label: 'MAKE', value: String(vehicle.make ?? '—') },
    { label: 'MODEL', value: String(vehicle.model ?? '—') },
    { label: 'YEAR', value: vehicle.year ? String(vehicle.year) : '—' },
    {
      label: 'STATUS',
      // The mock said "FUEL · Diesel", which the fleet does not record. Status
      // is what the record actually carries and what an operator needs here.
      value: String(vehicle.status ?? '—').replace('_', ' '),
    },
  ];
}


type DocRow = {
  id: string;
  /** The document's kind (`RC` / `INS` / `FIT` / `PUC`) — carried so the row's
   *  edit button can open Upload Document for this paper directly. */
  kind: string;
  name: string;
  meta: string;
  metaTone: 'muted' | 'danger';
  icon: IconName;
  bg: string;
  color: string;
  /** Whether a scan is stored, as opposed to only an expiry being recorded. */
  hasFile: boolean;
  /** Whether that scan is an image (opens in-app) rather than a PDF (opens out). */
  isImage: boolean;
  /** The office's verdict on this paper — the approval gate. */
  reviewStatus: 'APPROVED' | 'REJECTED' | 'PENDING';
  /**
   * The back of the card, filed as its own `${kind}_BACK` record. The list
   * still shows one row per paper — the back rides along on the front's row and
   * opens beside it — so these are only set when a back scan is on file.
   */
  backId?: string;
  backIsImage?: boolean;
};

/** A pending decision or outcome shown by the dialog at the foot of the screen. */
type Dialog = {
  tone: ConfirmTone;
  icon: IconName;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

/**
 * How a document's health reads on the card.
 *
 * The health used to be spelled out in a pill beside each row — VALID,
 * EXPIRING, EXPIRED — which spent the widest part of the row repeating what a
 * colour says at a glance, and left no room for an action. It is carried by
 * the icon's colour now, with a key under the list, and the freed space holds
 * the edit button.
 *
 * `EXPIRING` is kept as its own tone rather than folded into one of the other
 * two: a paper that is still valid but runs out this month is exactly the one
 * an office wants to see before it becomes a lorry standing at a checkpoint.
 */
const DOC_SKIN: Record<
  string,
  {
    tone: string;
    tint: string;
    metaTone: 'muted' | 'danger';
  }
> = {
  VALID: {
    tone: palette.green,
    tint: 'rgba(22,163,74,0.12)',
    metaTone: 'muted',
  },
  EXPIRING: { tone: palette.gold, tint: palette.goldTint, metaTone: 'muted' },
  EXPIRED: { tone: palette.red, tint: palette.redTint, metaTone: 'danger' },
};

/** The papers a truck carries, named as the upload tiles name them. */
const DOC_LABEL: Record<string, { name: string; icon: IconName }> = {
  RC: { name: 'RC Book', icon: 'file-text' },
  INS: { name: 'Insurance', icon: 'shield-check' },
  FIT: { name: 'Fitness Certificate', icon: 'badge-check' },
  PUC: { name: 'PUC Certificate', icon: 'leaf' },
};

function docsOf(vehicle: AdminVehicle | null): DocRow[] {
  const documents = Array.isArray(vehicle?.documents)
    ? (vehicle.documents as Array<{
        id?: string;
        kind?: string;
        health?: string;
        expiresAt?: string | null;
        /* Null until the office files the scan itself. */
        fileUrl?: string | null;
        reviewStatus?: string | null;
      }>)
    : [];

  // One row per front paper. A back scan is its own `${kind}_BACK` record, not a
  // row of its own — it is paired onto the front below, so the list still shows
  // the four papers rather than eight halves.
  return documents
    .filter(doc => !String(doc.kind ?? '').toUpperCase().endsWith('_BACK'))
    .map(doc => {
      const kind = String(doc.kind ?? '').toUpperCase();
      const health = String(doc.health ?? '').toUpperCase();
      const skin = DOC_SKIN[health] ?? DOC_SKIN.EXPIRING;
      const named = DOC_LABEL[kind] ?? { name: kind || 'Document', icon: 'file-text' as IconName };

      const expires = doc.expiresAt ? new Date(doc.expiresAt) : null;
      const readable =
        expires && !Number.isNaN(expires.getTime())
          ? expires.toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })
          : null;

      // The matching back scan, when one has been filed — so the eye can open
      // front and back together.
      const backDoc = documents.find(
        row => String(row.kind ?? '').toUpperCase() === `${kind}_BACK` && row.fileUrl,
      );

      return {
        id: String(doc.id ?? kind),
        kind,
        name: named.name,
        // A paper with no expiry on file says so, rather than showing a blank.
        meta: readable ? `Valid till ${readable}` : 'Not uploaded yet',
        metaTone: skin.metaTone,
        icon: named.icon,
        // The colour *is* the health now — see the key under the list.
        bg: skin.tint,
        color: skin.tone,
        hasFile: Boolean(doc.fileUrl),
        // Decided off the stored path's extension, so the eye knows before it
        // even fetches the link whether to open a viewer or leave the app.
        isImage: isImageDoc(doc.fileUrl),
        // Missing reads as pending — an unreviewed paper is not yet approved.
        reviewStatus: (String(doc.reviewStatus ?? 'PENDING').toUpperCase() ===
        'APPROVED'
          ? 'APPROVED'
          : String(doc.reviewStatus ?? '').toUpperCase() === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING') as DocRow['reviewStatus'],
        backId: backDoc ? String(backDoc.id) : undefined,
        backIsImage: backDoc ? isImageDoc(backDoc.fileUrl) : undefined,
      };
    });
}

export const VehicleDetailsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'VehicleDetails'>>();
  const { vehicleId } = route.params;

  const { data, loading, error, refetch } = useApi(
    () => vehicleService.get(vehicleId),
    [vehicleId],
  );

  /*
   * The trip this lorry is on, if any.
   *
   * `GET /vehicles/:id` returns the truck and its papers but not its trip, so
   * the running trips are read separately and matched on `vehicleId`. The card
   * used to be a fixed `#TR-2026-8836` bound to no vehicle at all.
   */
  const live = useApi(() => tripService.live(), []);
  const trip = useMemo(
    () => (live.data ?? []).find(t => t.vehicleId === vehicleId) ?? null,
    [live.data, vehicleId],
  );

  const specs = useMemo(() => specsOf(data), [data]);
  const docs = useMemo(() => docsOf(data), [data]);
  // Papers that have a scan on file but the office has not yet approved — the
  // ones the review controls and "Approve all" act on.
  const pendingDocs = useMemo(
    () => docs.filter(d => d.hasFile && d.reviewStatus !== 'APPROVED'),
    [docs],
  );

  const driver = (data?.driver ?? null) as {
    user?: { name?: string; mobile?: string };
  } | null;
  const registration = String(data?.registration ?? '');
  const driverName = driver?.user?.name ?? '';
  const driverInitials =
    driverName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || '—';

  /*
   * The lorry and its driver on one map.
   *
   * A vehicle has no tracker of its own — the driver's phone reports where it
   * is while a trip runs — so the fix comes from the live board. Off a trip the
   * board carries no position and the map reads "not reported" rather than
   * guessing. The driver rides in the cab, so both sit at that one point and
   * the map spreads them side by side.
   */
  const liveLoc = trip?.location ?? null;
  const geoVehicle =
    liveLoc && registration
      ? {
          position: { latitude: liveLoc.lat, longitude: liveLoc.lng },
          reg: registration,
        }
      : null;
  // The person actually on this trip — the live board's driver, not the
  // vehicle's roster assignment, which can differ from who is behind the wheel.
  const tripDriverName = trip?.driver || driverName;
  const geoDriver =
    liveLoc && tripDriverName
      ? {
          position: { latitude: liveLoc.lat, longitude: liveLoc.lng },
          name: tripDriverName,
          onTrip: true,
        }
      : null;

  /*
   * The chips under the plate: state, insurance, fitness.
   *
   * They were three fixed labels — IN TRIP, INSURED, FIT OK — so a lorry laid
   * up in the workshop with lapsed insurance advertised itself as on the road
   * and covered. `docs` already carries the health the backend computed from
   * each paper's expiry, so the chips read from that.
   */
  const healthOf = (kind: string): string | undefined => {
    /*
     * Read from the raw rows, not from `docs`.
     *
     * `docsOf` projects them into display shape and drops `kind` and `health`
     * on the way, which are exactly the two fields a chip needs.
     */
    const rows = (data?.documents ?? []) as Array<Record<string, any>>;
    const row = rows.find(d =>
      String(d.kind ?? '').toUpperCase().startsWith(kind),
    );
    return row ? String(row.health ?? '') || undefined : undefined;
  };

  const callDriver = useCallback(() => {
    const mobile = driver?.user?.mobile;
    if (!mobile) {
      return;
    }
    Linking.openURL(`tel:${mobile}`).catch(() => undefined);
  }, [driver]);

  const openTrip = useCallback(() => {
    if (trip) {
      navigation.navigate('TripDetails', { tripId: String(trip.tripId) });
    }
  }, [navigation, trip]);

  /**
   * Editing reuses the Add Vehicle form.
   *
   * The id is what tells that screen to open in edit mode — it fetches this
   * vehicle, prefills every field, and saves as an update. Navigating with no
   * params, as this used to, opened a blank form that would have *created* a
   * second truck instead of editing this one.
   */
  const editVehicle = useCallback(
    () => navigation.navigate('AddVehicle', { vehicleId }),
    [navigation, vehicleId],
  );

  const [openingDoc, setOpeningDoc] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  /*
   * Reviewing the truck's papers — the office's approve/reject verdict, the same
   * gate driver KYC has and the web panel drives. A pending paper is cleared
   * here without leaving the vehicle.
   */
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const reviewDoc = useCallback(
    async (documentId: string, status: 'APPROVED' | 'REJECTED') => {
      setReviewingId(documentId);
      try {
        await vehicleService.reviewDocument(documentId, status);
        await refetch();
      } finally {
        setReviewingId(null);
      }
    },
    [refetch],
  );
  const approveAllDocs = useCallback(async () => {
    setApprovingAll(true);
    try {
      await vehicleService.approveAllDocuments(vehicleId);
      await refetch();
    } finally {
      setApprovingAll(false);
    }
  }, [vehicleId, refetch]);

  /*
   * Removing the truck — the same delete the web panel has, refused by the API
   * while trips still reference it, behind a confirm because it cannot be undone.
   */
  const [deleting, setDeleting] = useState(false);
  const removeVehicle = useCallback(async () => {
    setDialog(null);
    setDeleting(true);
    try {
      await vehicleService.remove(vehicleId);
      navigation.goBack();
    } catch (failure) {
      setDialog({
        tone: 'danger',
        icon: 'alert-circle',
        title: 'Could not remove',
        message:
          failure instanceof Error
            ? failure.message
            : 'This vehicle could not be removed. It may still have trips on file.',
        confirmLabel: 'Close',
        onConfirm: () => setDialog(null),
      });
    } finally {
      setDeleting(false);
    }
  }, [vehicleId, navigation]);
  const confirmRemove = useCallback(() => {
    setDialog({
      tone: 'danger',
      icon: 'trash-2',
      title: 'Delete this vehicle?',
      message:
        'This truck will be removed from the fleet. This cannot be undone, and is refused while it still has trips on file.',
      confirmLabel: 'Delete',
      onConfirm: removeVehicle,
    });
  }, [removeVehicle]);

  /**
   * The scan currently open in the in-app image viewer, if any.
   *
   * A list of sides rather than a single image: a card filed with both faces
   * opens as a front/back pager, and one filed with only a front is simply a
   * pager of one.
   */
  const [viewer, setViewer] = useState<{
    images: Array<{ uri: string; label: string }>;
    title: string;
  } | null>(null);
  const closeViewer = useCallback(() => setViewer(null), []);

  /*
   * Filing a document.
   *
   * Each row's edit (pencil) opens Upload Document for that paper directly — the
   * row already *is* the RC, the insurance, the fitness or the PUC, so there is
   * no type to pick first. A vehicle is created with all four rows, so every
   * paper is reachable this way and the old type-chooser sheet is gone.
   */
  const editDocument = useCallback(
    (kind: string, kindLabel: string) => {
      navigation.navigate('UploadDocument', {
        ownerId: vehicleId,
        ownerLabel: registration,
        kind,
        kindLabel,
      });
    },
    [navigation, registration, vehicleId],
  );

  /**
   * Opens one of the truck's papers.
   *
   * The eye navigated to the *upload* screen, so the one thing an operator
   * could not do from a list of paperwork was read it. It fetches a signed
   * link now — `/uploads/*` is guarded and the system viewer sends no bearer
   * token. An image opens in-app in the viewer below; a PDF, which has no
   * in-app renderer, still hands off to the OS.
   */
  const viewDocument = useCallback(
    async (doc: DocRow) => {
      /*
       * Nothing filed yet is an answer, not a dead button.
       *
       * The office reaches for the eye to check a paper before letting a lorry
       * out. "There is no scan on file" is precisely what they need to hear,
       * and the useful next step is offered in the same breath.
       */
      if (!doc.hasFile) {
        /*
         * View only views.
         *
         * This used to offer "Upload one", which navigated straight to the
         * upload screen — so pressing the *view* eye led to *uploading*, which
         * is a different action with its own button (the pencil beside it).
         * It now just says there is nothing to read and points at that button,
         * so the eye never leaves this screen.
         */
        setDialog({
          tone: 'gold',
          icon: 'file-text',
          title: doc.name,
          message:
            'No scan has been filed against this document yet. Use the edit (pencil) button on this row to upload one.',
          confirmLabel: 'Got it',
          onConfirm: () => setDialog(null),
        });
        return;
      }

      setOpeningDoc(doc.id);
      try {
        /*
         * The image sides to read in-app: the front when it is an image, and
         * the back when one is filed and it too is an image. A PDF has no in-app
         * renderer, so a side that is one is left out of the pager.
         */
        const sides: Array<{ id: string; label: string }> = [];
        if (doc.isImage) {
          sides.push({ id: doc.id, label: 'Front' });
        }
        if (doc.backId && doc.backIsImage) {
          sides.push({ id: doc.backId, label: 'Back' });
        }

        if (sides.length > 0) {
          // One signed link per side, fetched together — the viewer re-roots
          // each onto the reachable host itself.
          const images = await Promise.all(
            sides.map(async side => ({
              uri: await vehicleService.documentUrl(side.id),
              label: side.label,
            })),
          );
          setViewer({ images, title: doc.name });
        } else {
          // A PDF front with no image side — hand it to the OS, which has the
          // renderer the app does not.
          const url = await vehicleService.documentUrl(doc.id);
          await openExternalUrl(url);
        }
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: 'Could not open it',
          message:
            failure instanceof Error
              ? failure.message
              : 'That document is not available.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      } finally {
        setOpeningDoc(null);
      }
    },
    // Everything it touches — the two state setters, the params, the imported
    // helpers — is stable, so it never needs rebuilding.
    [],
  );


  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Vehicle Details"
        subtitle={registration}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content>
        <ListState
          loading={loading}
          error={error}
          empty={!data}
          what="this vehicle"
          onRetry={refetch}
        />

        {data ? (
          <>

        {/* Hero */}
        <LinearGradient
          colors={gradients.navyHero as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <RadialGlow
            size={130}
            color={palette.gold}
            opacity={0.32}
            top={-30}
            right={-30}
          />

          <View style={styles.heroBody}>
            <View style={styles.heroRow}>
              <View style={styles.heroTile}>
                <Icon name="truck" size={22} color={palette.gold} />
              </View>
              <View style={styles.heroText}>
                <Text style={styles.heroKicker}>REG NUMBER</Text>
                <Text style={styles.heroReg}>{registration || '—'}</Text>
                <Text style={styles.heroModel}>
                  {[data?.make, data?.model, data?.type]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </Text>
              </View>
            </View>

            <View style={styles.heroChips}>
              <View style={trip ? styles.heroChipGold : styles.heroChip}>
                {trip ? <BlinkDot color={palette.gold} size={5} /> : null}
                <Text
                  style={trip ? styles.heroChipGoldText : styles.heroChipText}
                >
                  {String(data?.status ?? '—').replace(/_/g, ' ')}
                </Text>
              </View>
              {healthOf('INS') ? (
                <View style={styles.heroChip}>
                  <Text style={styles.heroChipText}>
                    {healthOf('INS') === 'VALID' ? 'INSURED' : `INS ${healthOf('INS')}`}
                  </Text>
                </View>
              ) : null}
              {healthOf('FIT') ? (
                <View style={styles.heroChip}>
                  <Text style={styles.heroChipText}>
                    {healthOf('FIT') === 'VALID' ? 'FIT OK' : `FIT ${healthOf('FIT')}`}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </LinearGradient>

        {/* Assigned driver */}
        <Text style={styles.section}>ASSIGNED DRIVER</Text>
        <Card padding={11} style={styles.driverCard}>
          <View>
            <LinearGradient
              colors={gradients.navyHero as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.driverAvatar}
            >
              <Text style={styles.driverInitials}>{driverInitials}</Text>
            </LinearGradient>
            <View style={styles.presence} />
          </View>

          <View style={styles.driverBody}>
            {/*
              The driver actually assigned to this lorry — or a plain line
              saying there isn't one. `Ramesh Kumar · 240 trips · 98% on-time`
              appeared even on an unassigned truck, and nothing in the system
              measures on-time performance per driver at all.
            */}
            <Text style={styles.driverName} numberOfLines={1}>
              {driverName || 'No driver assigned'}
            </Text>
            <View style={styles.driverMeta}>
              {driver?.user?.mobile ? (
                <>
                  <Icon name="check-circle-2" size={12} color={palette.gold} />
                  <Text style={styles.driverTrips}>{driver.user.mobile}</Text>
                </>
              ) : (
                <Text style={styles.driverStats}>
                  Assign one from the fleet list
                </Text>
              )}
            </View>
          </View>

          <Pressable
            onPress={callDriver}
            accessibilityRole="button"
            accessibilityLabel={driverName ? `Call ${driverName}` : 'No driver assigned'}
            disabled={!driver?.user?.mobile}
            style={({ pressed }) => [
              styles.callBtn,
              pressed && styles.pressed,
              !driver?.user?.mobile && styles.callDisabled,
            ]}
          >
            <Icon name="phone" size={14} color={palette.navy} />
          </Pressable>
        </Card>

        {/* Geo location — the lorry and its driver on one map while a trip runs;
            "not reported" otherwise (a lorry has no tracker of its own — the
            driver's phone in the cab is its position). */}
        <Text style={[styles.section, styles.sectionGap]}>GEO LOCATION</Text>
        <DriverGeoMap
          driver={geoDriver}
          vehicle={geoVehicle}
          height={s(200)}
          onPress={() =>
            navigation.navigate('GeoMap', {
              title: registration ? `Vehicle ${registration}` : 'Location',
              driver: geoDriver,
              vehicle: geoVehicle,
            })
          }
        />

        {/* Current trip — only when this lorry is actually on one. */}
        {trip ? (
          <>
            <Text style={[styles.section, styles.sectionGap]}>CURRENT TRIP</Text>
            <Card
              padding={11}
              onPress={openTrip}
              accessibilityLabel="Open current trip"
            >
              <View style={styles.tripHead}>
                <Text style={styles.tripRef}>#{String(trip.reference ?? '')}</Text>
                <View style={styles.pillNavy}>
                  <BlinkDot color={palette.gold} size={4} />
                  <Text style={styles.pillNavyText}>
                    {String(trip.status ?? '').replace('_', ' ')}
                  </Text>
                </View>
              </View>

              {/*
                The live board sends the leg already joined as `route`
                ("Vizag → Hyderabad"); it has no `booking` object, so reading
                `trip.booking.pickupPlace` rendered an em dash at both ends on
                every vehicle. Split back into the two the row draws.
              */}
              <RouteView
                pickup={(trip.route ?? '').split('→')[0]?.trim() || '—'}
                drop={(trip.route ?? '').split('→')[1]?.trim() || '—'}
                pickupLabel="Pickup"
                dropLabel="Drop"
                style={styles.route}
              />

              {Number(trip.distanceKm ?? 0) > 0 ? (
                <>
                  <View style={styles.progressHead}>
                    <Text style={styles.progressText}>
                      {Number(trip.coveredKm ?? 0)} / {Number(trip.distanceKm)} KM
                    </Text>
                    <Text style={styles.progressPct}>
                      {Math.min(
                        100,
                        Math.round(
                          (Number(trip.coveredKm ?? 0) /
                            Number(trip.distanceKm)) *
                            100,
                        ),
                      )}
                      %
                    </Text>
                  </View>
                  <View style={styles.track}>
                    <LinearGradient
                      colors={[palette.gold, palette.red]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[
                        styles.fill,
                        {
                          width: `${Math.min(
                            100,
                            Math.round(
                              (Number(trip.coveredKm ?? 0) /
                                Number(trip.distanceKm)) *
                                100,
                            ),
                          )}%`,
                        },
                      ]}
                    />
                  </View>
                </>
              ) : null}
            </Card>
          </>
        ) : null}

        {/* Specs */}
        <Text style={[styles.section, styles.sectionGap]}>SPECIFICATIONS</Text>
        <Card padding={12}>
          <View style={styles.specGrid}>
            {specs.map((spec: { label: string; value: string }, index: number) => (
              <View
                key={spec.label}
                style={[
                  styles.specCell,
                  index % 2 === 0 && styles.specCellLeft,
                  index > 1 && styles.specCellBelow,
                ]}
              >
                <Text style={styles.specLabel}>{spec.label}</Text>
                <Text style={styles.specValue}>{spec.value}</Text>
              </View>
            ))}
          </View>
        </Card>

        {/* Documents */}
        <View style={[styles.docsHead, styles.sectionGap]}>
          <Text style={styles.section}>DOCUMENTS</Text>
          {pendingDocs.length > 0 ? (
            <Pressable
              onPress={approveAllDocs}
              disabled={approvingAll}
              accessibilityRole="button"
              accessibilityLabel="Approve all pending papers"
              style={({ pressed }) => [
                styles.approveAllBtn,
                pressed && styles.pressed,
              ]}
            >
              {approvingAll ? (
                <ActivityIndicator size="small" color={palette.green} />
              ) : (
                <>
                  <Icon name="check-circle-2" size={12} color={palette.green} />
                  <Text style={styles.approveAllText}>
                    Approve all ({pendingDocs.length})
                  </Text>
                </>
              )}
            </Pressable>
          ) : null}
        </View>
        <Card padding={0} clip marginBottom={0}>
          {docs.map((doc: DocRow, index: number) => (
            <View
              key={doc.id}
              style={[styles.docRow, index < docs.length - 1 && styles.docDivider]}
            >
              <IconWell
                icon={doc.icon}
                size={26}
                iconSize={14}
                backgroundColor={doc.bg}
                color={doc.color}
                borderRadius={radius.md}
              />
              <View style={styles.docBody}>
                <Text style={styles.docName}>{doc.name}</Text>
                <Text
                  style={
                    doc.metaTone === 'danger' ? styles.docMetaRed : styles.docMeta
                  }
                >
                  {doc.meta}
                </Text>
              </View>

              {/*
                Review controls — the office's verdict on this paper. A scan
                that is still pending shows approve/reject; once approved it
                reads as a small green tick, the assignment gate cleared. Absent
                entirely when there is no scan to judge yet.
              */}
              {doc.hasFile ? (
                reviewingId === doc.id ? (
                  <ActivityIndicator
                    size="small"
                    color={palette.navy}
                    style={styles.reviewSpinner}
                  />
                ) : doc.reviewStatus === 'APPROVED' ? (
                  <View style={styles.docApproved}>
                    <Icon name="check-circle-2" size={13} color={palette.green} />
                  </View>
                ) : (
                  <>
                    <Pressable
                      onPress={() => reviewDoc(doc.id, 'APPROVED')}
                      accessibilityRole="button"
                      accessibilityLabel={`Approve ${doc.name}`}
                      style={({ pressed }) => [
                        styles.reviewBtn,
                        styles.reviewApprove,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Icon name="check" size={13} color={palette.green} />
                    </Pressable>
                    <Pressable
                      onPress={() => reviewDoc(doc.id, 'REJECTED')}
                      accessibilityRole="button"
                      accessibilityLabel={`Reject ${doc.name}`}
                      style={({ pressed }) => [
                        styles.reviewBtn,
                        styles.reviewReject,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Icon name="x" size={13} color={palette.red} />
                    </Pressable>
                  </>
                )
              ) : null}

              {/*
                Edit, where the status pill used to be.

                The pill only ever restated the icon's colour. This is the
                action that was missing: replacing a paper that has expired, or
                filing one for the first time, without leaving the vehicle.
              */}
              <Pressable
                onPress={() => editDocument(doc.kind, doc.name)}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${doc.name}`}
                style={({ pressed }) => [styles.eye, pressed && styles.pressed]}
              >
                <Icon name="edit-3" size={14} color={palette.navy} />
              </Pressable>

              {/*
                Always the eye — this is the button for reading the document,
                and it stays the same control whether or not one has been
                filed yet. Adding a scan is the edit button beside it.

                It is never inert: with nothing stored, pressing says so and
                offers to file one, rather than opening a request that can only
                404 or — worse — doing nothing at all.
              */}
              <Pressable
                onPress={() => viewDocument(doc)}
                disabled={openingDoc !== null}
                accessibilityRole="button"
                accessibilityLabel={`View ${doc.name}`}
                accessibilityState={{ busy: openingDoc === doc.id }}
                style={({ pressed }) => [styles.eye, pressed && styles.pressed]}
              >
                {openingDoc === doc.id ? (
                  <ActivityIndicator size="small" color={palette.navy} />
                ) : (
                  <Icon
                    name="eye"
                    size={14}
                    color={doc.hasFile ? palette.navy : palette.slate400}
                  />
                )}
              </Pressable>
            </View>
          ))}
        </Card>

        {/*
          The key to the icon colours.
          
          Sits under the list rather than beside each row, which is the whole
          point of moving the status onto the icon: said once, not repeated on
          every line. `EXPIRING` is included because it is a real state in the
          data and the one worth acting on before it becomes the red one.
        */}
        <View style={styles.legend}>
          {[
            { tone: palette.green, label: 'Valid' },
            { tone: palette.gold, label: 'Expiring soon' },
            { tone: palette.red, label: 'Expired' },
          ].map(entry => (
            <View key={entry.label} style={styles.legendItem}>
              <View
                style={[styles.legendDot, { backgroundColor: entry.tone }]}
              />
              <Text style={styles.legendText}>{entry.label}</Text>
            </View>
          ))}
        </View>
          </>
        ) : null}
      </Content>

      <Footer>
        <View style={styles.footerRow}>
          <Button
            label={deleting ? 'Removing…' : 'Delete'}
            variant="outline"
            icon="trash-2"
            color={palette.red}
            borderColor={palette.redSoft}
            padding={12}
            fontSize={12}
            flex={1}
            style={styles.footerBtnGap}
            loading={deleting}
            disabled={deleting}
            onPress={confirmRemove}
          />
          <Button
            label="Edit Details"
            variant="gold"
            icon="edit-3"
            padding={12}
            fontSize={12}
            flex={1.4}
            onPress={editVehicle}
          />
        </View>
      </Footer>

      <ConfirmDialog
        visible={dialog !== null}
        tone={dialog?.tone}
        icon={dialog?.icon}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={closeDialog}
      />

      {/* The image sides — front, and the back when one is filed — read inside
          the app as a swipeable pager. */}
      <ImageViewerModal
        visible={viewer !== null}
        images={viewer?.images}
        title={viewer?.title}
        onClose={closeViewer}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  hero: {
    borderRadius: radius.xxl,
    padding: s(14),
    marginBottom: s(12),
    overflow: 'hidden',
  },
  heroBody: { position: 'relative' },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(12),
  },
  heroTile: {
    width: s(52),
    height: s(52),
    backgroundColor: alpha.gold20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  heroText: { flex: 1 },
  heroKicker: font(8, '800', { color: palette.gold, letterSpacing: 1.5 }),
  heroReg: font(17, '800', { color: palette.white, letterSpacing: 1 }),
  heroModel: {
    ...font(9, '700', { color: palette.white }),
    opacity: 0.85,
    marginTop: s(1),
  },
  // Cancels the last line's chip marginBottom, so the space below is unchanged.
  heroChips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: -s(5) },
  heroChipGold: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: s(5),
    marginBottom: s(5),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    backgroundColor: alpha.gold20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    borderRadius: radius.lg,
  },
  // Only used with a trip, when the BlinkDot always sits before it.
  heroChipGoldText: {
    ...font(8, '800', { color: palette.gold, letterSpacing: 0.5 }),
    marginLeft: s(3),
  },
  heroChip: {
    marginRight: s(5),
    marginBottom: s(5),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    backgroundColor: alpha.white10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.white15,
    borderRadius: radius.lg,
  },
  heroChipText: font(8, '800', { color: palette.white }),

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },

  driverCard: { flexDirection: 'row', alignItems: 'center' },
  driverAvatar: {
    width: s(38),
    height: s(38),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callDisabled: { opacity: 0.4 },
  driverInitials: font(12, '800', { color: palette.white }),
  presence: {
    position: 'absolute',
    bottom: s(-1),
    right: s(-1),
    width: s(11),
    height: s(11),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    borderWidth: s(2),
    borderColor: palette.white,
  },
  driverBody: { flex: 1, marginHorizontal: s(10) },
  driverName: font(11, '800', { color: palette.navy }),
  driverMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(1),
  },
  driverTrips: {
    ...font(9, '800', { color: palette.navy }),
    marginLeft: s(4),
  },
  driverStats: font(9, '400', { color: palette.slate500 }),
  callBtn: {
    width: s(32),
    height: s(32),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },

  tripHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(6),
  },
  tripRef: font(10, '800', { color: palette.red }),
  pillNavy: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.navyTint,
    borderRadius: radius.sm,
  },
  pillNavyText: {
    ...font(8, '800', { color: palette.navy }),
    marginLeft: s(3),
  },
  route: { marginBottom: s(6) },
  progressHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(3),
  },
  progressText: font(8, '700', { color: palette.slate500 }),
  progressPct: font(8, '700', { color: palette.gold }),
  track: {
    height: s(4),
    backgroundColor: palette.border,
    borderRadius: radius.xxs,
    overflow: 'hidden',
  },
  fill: { height: '100%', width: '21%', borderRadius: radius.xxs },

  specGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  specCell: { width: '47%' },
  // Always two to a line (47% each), so the gaps go by index: a trailing
  // margin on every cell would stop two fitting on a line.
  specCellLeft: { marginRight: s(10) },
  specCellBelow: { marginTop: s(12) },
  specLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
  specValue: {
    ...font(11, '800', { color: palette.navy }),
    marginTop: s(2),
  },

  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(11),
    paddingHorizontal: s(12),
  },
  docDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  // Every child after the icon well carries the row's gap as a marginLeft.
  docBody: { flex: 1, marginLeft: s(10) },
  docName: font(11, '800', { color: palette.navy }),
  docMeta: font(9, '400', { color: palette.slate500 }),
  docMetaRed: font(9, '800', { color: palette.red }),
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: s(9),
    // The 2 below the key, less the last line's item marginBottom.
    marginBottom: s(2) - s(14),
    paddingHorizontal: s(2),
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: s(14),
    marginBottom: s(14),
  },
  legendDot: { width: s(7), height: s(7), borderRadius: radius.full },
  legendText: {
    ...font(9, '600', { color: palette.slate500 }),
    marginLeft: s(5),
  },
  eye: {
    width: s(28),
    height: s(28),
    marginLeft: s(10),
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },

  docsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(8),
  },
  approveAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.green,
    backgroundColor: palette.white,
  },
  approveAllText: {
    ...font(9, '800', { color: palette.green }),
    marginLeft: s(4),
  },

  reviewSpinner: { marginLeft: s(10) },
  reviewBtn: {
    width: s(28),
    height: s(28),
    marginLeft: s(10),
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  reviewApprove: {
    backgroundColor: palette.surfaceAlt,
    borderColor: palette.green,
  },
  reviewReject: {
    backgroundColor: palette.redTint,
    borderColor: palette.redSoft,
  },
  docApproved: {
    width: s(28),
    height: s(28),
    marginLeft: s(10),
    alignItems: 'center',
    justifyContent: 'center',
  },

  footerRow: { flexDirection: 'row' },
  footerBtnGap: { marginRight: s(8) },

  pressed: { opacity: 0.75 },
});
