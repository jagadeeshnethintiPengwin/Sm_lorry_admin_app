import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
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
  DocumentDates,
  DocumentFileButton,
  DocumentNotice,
  DocumentUploadSheet,
  DriverGeoMap,
  Footer,
  Icon,
  IconWell,
  ImageViewerModal,
  ListState,
  PaperList,
  RadialGlow,
  RouteView,
  Screen,
  Toast,
} from '@components/index';
import type { DocumentUploadTarget } from '@components/index';
import { MetricGrid, RecordLink, type Metric } from '@components/fleet/RecordPanel';
import { RejectReasonSheet } from '@components/fleet/RejectReasonSheet';
import { TrackingLinkCard } from '@components/fleet/TrackingLinkCard';
import { expenseService, recordService } from '@services/fleetRecords.service';
import {
  lapsedLine,
  lapsedPapers,
  revenueOf,
  timelineTrip,
  tripCountsOf,
} from '@utils/fleetRecords';
import { rupeesShort } from '@utils/money';
import { canRevoke, rejectionReason, reviewLine } from '@utils/docReview';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import type { RootStackParamList } from '@navigation/types';
import { driverPapers } from '@utils/fleetPapers';
import {
  driverService,
  tripService,
  vehicleService,
} from '@services/fleet.service';
import type { AdminVehicle, FleetDocument } from '@services/fleet.service';
import { useApi } from '@hooks/useApi';
import { openExternalUrl } from '@utils/openExternalUrl';
import { isImageDoc } from '@utils/mediaUrl';
import { distanceOf, kmProgress } from '@utils/distance';
import { truckOf } from '@utils/liveFleet';
import {
  approvalBlocker,
  approveAllQueue,
  approveAllSummary,
  carriesDates,
  documentLabel,
  liveHealth,
  needsExpiry,
  nothingOnFileLine,
  storedHealthWithoutDate,
} from '@utils/documentDates';
import {
  missingSlots,
  slotOf,
  slotOrder,
  type DocumentSlot,
  type UploadBody,
} from '@utils/documentUpload';

/**
 * Screen 7 — Vehicle Details.
 *
 *   navy hero (52px truck tile, REG NUMBER, IN TRIP / INSURED / FIT OK chips) ·
 *   ASSIGNED DRIVER card with gold presence dot and call button ·
 *   CURRENT TRIP card (route rail + 21% progress) · SPECIFICATIONS 2×3 grid ·
 *   DOCUMENTS list — icon colour is the health (green valid, gold
 *   expiring, red expired) with a key beneath, the issue / expiry dates and a
 *   validity chip under each paper, an edit button per row and an eye that
 *   opens the stored scan · gold Edit Details footer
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
    // The two identifiers the edit form has always saved and nothing showed.
    { label: 'CHASSIS NO.', value: String(vehicle.chassisNumber || '—') },
    { label: 'ENGINE NO.', value: String(vehicle.engineNumber || '—') },
  ];
}


type DocRow = {
  id: string;
  /** The document's kind (`RC` / `INS` / `FIT` / `PUC`) — carried so the row's
   *  edit button can open Upload Document for this paper directly. */
  kind: string;
  name: string;
  icon: IconName;
  bg: string;
  color: string;
  /** Whether a scan is stored, as opposed to only an expiry being recorded. */
  hasFile: boolean;
  /** Whether that scan is an image (opens in-app) rather than a PDF (opens out). */
  isImage: boolean;
  /** The number on file — what an upload prefills and compares against. */
  number: string | null;
  /** The office's verdict on this paper — the approval gate. */
  reviewStatus: 'APPROVED' | 'REJECTED' | 'PENDING';
  /**
   * The back of the card, filed as its own `${kind}_BACK` record — its own row
   * too, since it has its own review, but also opened beside the front from
   * the front's eye. Only set when a back scan is on file.
   */
  backId?: string;
  backIsImage?: boolean;
  /** The "given date" and "valid till" printed on the paper, as the API sent them. */
  issuedAt: string | null;
  expiresAt: string | null;
  /** Why the server would refuse to approve it (it has expired), or null. */
  blocker: string | null;
  /** A paper that should carry an expiry and has none on file yet. */
  missingExpiry: boolean;
  /** `Approved by Ravi · 12 Sep 2026` — who gave the verdict, and when. */
  verdict: string | null;
  /** The reason recorded with a rejection. */
  reason: string | null;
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
const DOC_SKIN: Record<string, { tone: string; tint: string }> = {
  VALID: { tone: palette.green, tint: 'rgba(22,163,74,0.12)' },
  EXPIRING: { tone: palette.gold, tint: palette.goldTint },
  EXPIRED: { tone: palette.red, tint: palette.redTint },
};

/** The papers a truck carries, named as the upload tiles name them. */
const DOC_LABEL: Record<string, { name: string; icon: IconName }> = {
  RC: { name: 'RC Book', icon: 'file-text' },
  INS: { name: 'Insurance', icon: 'shield-check' },
  FIT: { name: 'Fitness Certificate', icon: 'badge-check' },
  PUC: { name: 'PUC Certificate', icon: 'leaf' },
};

function docsOf(vehicle: AdminVehicle | null, now: Date = new Date()): DocRow[] {
  // `fileUrl` is null until the office (or the driver app) files the scan.
  const documents = Array.isArray(vehicle?.documents)
    ? (vehicle.documents as Array<Partial<FleetDocument>>)
    : [];
  const kindOf = (doc: Partial<FleetDocument>) => String(doc.kind ?? '').toUpperCase();

  /*
   * One row per record — the back of a card included.
   *
   * A back scan (`RC_BACK`) used to ride along on its front's row and nowhere
   * else, which left it with no review controls of its own: it is a separate
   * record with its own PENDING status, and the dispatch gate counts it, so a
   * back filed on its own could hold the truck off the road with nothing on
   * this screen able to approve it. It now sits under its front as its own
   * row — and the front's eye still opens both sides together.
   */
  return documents
    .map(doc => {
      const kind = kindOf(doc);
      const slot = slotOf(kind);
      const back = slot.side === 'back';
      const front = back ? documents.find(row => kindOf(row) === slot.base) : undefined;
      const expiresAt = doc.expiresAt ?? null;
      /*
       * The health *today*, from the expiry, wherever one is on file. The API
       * stores `health` when the paper is saved and never recomputes it, so a
       * policy filed as VALID last year kept a green icon after it lapsed —
       * beside a red "Expired" chip. The stored value is only the fallback. A
       * back has no expiry of its own and reads as its front does.
       */
      const health =
        liveHealth(back ? front?.expiresAt : expiresAt, now) ??
        String((back ? front?.health : undefined) ?? doc.health ?? '').toUpperCase();
      const skin = DOC_SKIN[health] ?? DOC_SKIN.EXPIRING;
      const icon = DOC_LABEL[slot.base]?.icon ?? ('file-text' as IconName);

      // The matching back scan, when one has been filed — so the front's eye
      // can open front and back together.
      const backDoc = back
        ? undefined
        : documents.find(row => kindOf(row) === `${kind}_BACK` && row.fileUrl);

      return {
        id: String(doc.id ?? kind),
        kind,
        name: slot.fullTitle,
        icon,
        // The colour *is* the health now — see the key under the list.
        bg: skin.tint,
        color: skin.tone,
        hasFile: Boolean(doc.fileUrl),
        // Decided off the stored path's extension, so the eye knows before it
        // even fetches the link whether to open a viewer or leave the app.
        isImage: isImageDoc(doc.fileUrl),
        number: doc.number ?? null,
        // Missing reads as pending — an unreviewed paper is not yet approved.
        reviewStatus: (String(doc.reviewStatus ?? 'PENDING').toUpperCase() ===
        'APPROVED'
          ? 'APPROVED'
          : String(doc.reviewStatus ?? '').toUpperCase() === 'REJECTED'
            ? 'REJECTED'
            : 'PENDING') as DocRow['reviewStatus'],
        backId: backDoc ? String(backDoc.id) : undefined,
        backIsImage: backDoc ? isImageDoc(backDoc.fileUrl) : undefined,
        issuedAt: doc.issuedAt ?? null,
        expiresAt,
        blocker: approvalBlocker({ kind, expiresAt }, now),
        missingExpiry: needsExpiry(kind, expiresAt),
        verdict: reviewLine(doc),
        reason: rejectionReason(doc),
      };
    })
    .sort((a, b) => slotOrder('vehicle', a.kind) - slotOrder('vehicle', b.kind));
}

/**
 * One line of the DOCUMENTS card: a paper on file, or an empty slot for one
 * never filed (the back of the RC, usually) that the office can upload here.
 */
type DocEntry =
  | { type: 'doc'; doc: DocRow; order: number }
  | { type: 'slot'; slot: DocumentSlot; order: number };

export const VehicleDetailsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'VehicleDetails'>>();
  const { vehicleId } = route.params;

  const { data, loading, refreshing, error, refetch } = useApi(
    () => vehicleService.get(vehicleId),
    [vehicleId],
    { cacheKey: 'vehicle' },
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
  // The board row's distance summary — the figures every other screen shows.
  const tripDist = useMemo(() => distanceOf(trip), [trip]);

  /*
   * The record behind the lorry — the web profile's metric strip and its
   * Trips / Revenue / Expenses tabs. One page of history is enough here: the
   * server sends the lorry's lifetime counts and revenue with every page, and
   * its newest trip is the one the Timeline row opens.
   */
  const history = useApi(
    () => recordService.tripHistory('vehicle', vehicleId, { page: 1, limit: 5 }),
    [vehicleId],
  );
  const ledger = useApi(() => expenseService.ledger('vehicle', vehicleId), [vehicleId]);
  const tripCounts = useMemo(() => tripCountsOf(history.data?.meta), [history.data]);
  const revenue = revenueOf(history.data?.meta);
  const latestTrip = useMemo(
    () => timelineTrip(history.data?.items ?? []),
    [history.data],
  );
  // Papers that have run out or are about to — the banner under the hero.
  const lapsed = useMemo(() => lapsedPapers(data?.documents), [data]);

  const specs = useMemo(() => specsOf(data), [data]);
  const docs = useMemo(() => docsOf(data), [data]);
  /*
   * The list as drawn: the papers on file, plus an "Upload" slot for any of
   * RC (front and back), insurance, fitness and PUC that has no record at all.
   * Only once the record has loaded, so a slow read shows no false gaps.
   */
  const docEntries = useMemo<DocEntry[]>(() => {
    if (!data) {
      return [];
    }
    const entries: DocEntry[] = [
      ...docs.map(doc => ({
        type: 'doc' as const,
        doc,
        order: slotOrder('vehicle', doc.kind),
      })),
      ...missingSlots(
        'vehicle',
        (data.documents ?? []) as Array<Partial<FleetDocument>>,
      ).map(slot => ({
        type: 'slot' as const,
        slot,
        order: slotOrder('vehicle', slot.kind),
      })),
    ];
    return entries.sort((a, b) => a.order - b.order);
  }, [data, docs]);
  /*
   * What "Approve all" can actually clear, by the server's own rule: pending
   * papers that are in date and have a scan or a number on file. An expired
   * paper's row already says why and what to ask for instead; a placeholder
   * with nothing on file is counted apart, so the queue can say to upload it
   * first — the button used to offer it, and the server approved a lorry with
   * no papers at all into the assignable pool.
   */
  const approveQueue = useMemo(() => approveAllQueue(docs), [docs]);

  const driver = (data?.driver ?? null) as {
    id?: string;
    user?: { name?: string; mobile?: string };
  } | null;

  /*
   * The assigned driver's licence, for the ASSIGNED DRIVER card. The vehicle
   * record joins the driver's columns but not their documents, so the DL's
   * Issued / Valid till come from the driver's own record.
   */
  const assignedDriverId = String(data?.driverId ?? driver?.id ?? '');
  const driverRecord = useApi(
    () =>
      assignedDriverId
        ? driverService.get(assignedDriverId)
        : Promise.resolve(null),
    [assignedDriverId],
  );
  const licence = useMemo(
    () => (driverRecord.data ? driverPapers(driverRecord.data) : []),
    [driverRecord.data],
  );

  /*
   * Pull to refresh — every read this screen draws from, not just the truck.
   *
   * The screen only re-read when it came back into focus, so a paper the
   * driver app filed while the office sat on this screen stayed "Not uploaded
   * yet" (and un-approvable) until they left and came back. The trip, the
   * record strip and the driver's licence are re-read with it, so the pull
   * never leaves one card newer than the rest.
   */
  const refetchLive = live.refetch;
  const refetchHistory = history.refetch;
  const refetchLedger = ledger.refetch;
  const refetchDriver = driverRecord.refetch;
  const refreshAll = useCallback(() => {
    refetch();
    refetchLive();
    refetchHistory();
    refetchLedger();
    refetchDriver();
  }, [refetch, refetchLive, refetchHistory, refetchLedger, refetchDriver]);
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
   * While a trip runs the fix comes from the live board — the driver's phone
   * in the cab, so both sit at that one point and the map spreads them side
   * by side. Off a trip, the lorry falls back to its GPS box's own last fix:
   * a lorry fitted with one reports all day, parked or not, which the web
   * panel shows and this map used to ignore. With neither, the map reads "not
   * reported" rather than guessing.
   */
  const trackerLat = typeof data?.lastLat === 'number' ? data.lastLat : null;
  const trackerLng = typeof data?.lastLng === 'number' ? data.lastLng : null;
  const liveLoc =
    trip?.location ??
    (trackerLat !== null && trackerLng !== null ? { lat: trackerLat, lng: trackerLng } : null);
  // On a trip the board row colours, turns and badges the truck; the GPS box's
  // own last fix says nothing more, so it is drawn grey.
  const geoVehicle =
    liveLoc && registration
      ? {
          position: { latitude: liveLoc.lat, longitude: liveLoc.lng },
          reg: registration,
          ...truckOf(trip?.location ? trip : null),
        }
      : null;
  // The person actually on this trip — the live board's driver, not the
  // vehicle's roster assignment, which can differ from who is behind the wheel.
  const tripDriverName = trip?.driver || driverName;
  const geoDriver =
    trip?.location && tripDriverName
      ? {
          position: { latitude: trip.location.lat, longitude: trip.location.lng },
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
    const rows = (data?.documents ?? []) as Array<Partial<FleetDocument>>;
    const kindOf = (d: Partial<FleetDocument>) =>
      String(d.kind ?? '').toUpperCase();
    // The front's own row first — never its `_BACK`, which carries no expiry.
    const row =
      rows.find(d => kindOf(d) === kind) ??
      rows.find(d => kindOf(d).startsWith(kind));
    if (!row) {
      return undefined;
    }
    // Today's reading when an expiry is on file; the stored one otherwise —
    // never the EXPIRING stamp an unfiled placeholder carries, which put
    // "INS EXPIRING · FIT EXPIRING" on a lorry added a minute ago.
    return liveHealth(row.expiresAt) ?? storedHealthWithoutDate(row.health) ?? undefined;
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

  /*
   * The metric cells, each opening its section — the web profile's strip:
   * trips by state, what the lorry has earned, and what it has cost.
   */
  const metrics = useMemo<Metric[]>(() => {
    const openTrips = () =>
      navigation.navigate('FleetTrips', { owner: 'vehicle', id: vehicleId, label: registration });
    return [
      { label: 'Total', value: String(tripCounts.all), icon: 'package-search', onPress: openTrips },
      { label: 'Delivered', value: String(tripCounts.delivered), icon: 'check-circle-2', color: palette.green, onPress: openTrips },
      { label: 'In Transit', value: String(tripCounts.inTransit), icon: 'activity', color: palette.gold, onPress: openTrips },
      { label: 'Cancelled', value: String(tripCounts.cancelled), icon: 'x', color: palette.red, onPress: openTrips },
      {
        label: 'Revenue',
        value: rupeesShort(revenue),
        icon: 'credit-card',
        color: palette.green,
        onPress: () => navigation.navigate('VehicleRevenue', { vehicleId, label: registration }),
      },
      {
        label: 'Expenses',
        value: rupeesShort(ledger.data?.total ?? 0),
        icon: 'receipt',
        onPress: () =>
          navigation.navigate('FleetExpenses', { owner: 'vehicle', id: vehicleId, label: registration }),
      },
    ];
  }, [ledger.data, navigation, registration, revenue, tripCounts, vehicleId]);

  /**
   * The paper whose rejection is being written, if any — `revoking` when it
   * is an approved paper being overturned ("Reject instead").
   */
  const [rejectFor, setRejectFor] = useState<{
    id: string;
    name: string;
    blocker: string | null;
    revoking?: boolean;
  } | null>(null);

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
  /*
   * A refusal is shown as the server wrote it — approving an expired paper is
   * answered with "This insurance expired on 12 Mar 2026 — ask for the renewed
   * one instead of approving it." — rather than a spinner that stops and a
   * paper that silently stays pending.
   */
  const reviewDoc = useCallback(
    async (documentId: string, status: 'APPROVED' | 'REJECTED', note?: string) => {
      setReviewingId(documentId);
      try {
        await vehicleService.reviewDocument(documentId, status, note);
        await refetch();
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: status === 'APPROVED' ? 'Could not approve' : 'Could not reject',
          message:
            failure instanceof Error
              ? failure.message
              : 'The review could not be saved. Try again.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      } finally {
        setReviewingId(null);
      }
    },
    [refetch],
  );
  /*
   * A rejection, with its reason, from the reason sheet. Unlike `reviewDoc` it
   * lets a refusal through, so the sheet can show it where the reason was
   * being written instead of closing on a dialog.
   */
  const rejectDoc = useCallback(
    async (note: string | undefined) => {
      if (!rejectFor) {
        return;
      }
      await vehicleService.reviewDocument(rejectFor.id, 'REJECTED', note);
      await refetch();
    },
    [refetch, rejectFor],
  );

  /*
   * Approve all, then say what it did. Expired papers are left pending by the
   * server and counted, so a partial result is reported as one — the truck
   * stays off the road until a renewed paper is filed.
   */
  const approveAllDocs = useCallback(async () => {
    setApprovingAll(true);
    try {
      const result = await vehicleService.approveAllDocuments(vehicleId);
      const summary = approveAllSummary(result);
      setDialog({
        tone: summary.tone === 'warn' ? 'gold' : 'success',
        icon: summary.tone === 'warn' ? 'alert-triangle' : 'check-circle-2',
        title: summary.title,
        message: summary.message,
        confirmLabel: 'Got it',
        onConfirm: () => setDialog(null),
      });
      await refetch();
    } catch (failure) {
      setDialog({
        tone: 'danger',
        icon: 'alert-circle',
        title: 'Could not approve',
        message:
          failure instanceof Error
            ? failure.message
            : 'The papers could not be approved. Try again.',
        confirmLabel: 'Close',
        onConfirm: () => setDialog(null),
      });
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
    images: Array<{ uri: string; label: string; isPdf?: boolean }>;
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

  /*
   * Uploading or replacing one side of one paper, without leaving the truck.
   *
   * The pencil above still opens the full Upload Document form (both sides,
   * number, dates, reminder); this is the quick path the row's Upload /
   * Replace button takes. The sheet uploads the file and the paper is upserted
   * by kind (`POST /vehicles/:id/documents`), which works whether or not a row
   * was seeded — the back of an RC never is. A new scan comes back PENDING,
   * cleared with the tick on its row.
   */
  const [uploadFor, setUploadFor] = useState<DocumentUploadTarget | null>(null);
  const closeUpload = useCallback(() => setUploadFor(null), []);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const uploadDocument = useCallback(
    (doc: DocRow) =>
      setUploadFor({
        owner: 'vehicle',
        kind: doc.kind,
        ownerLabel: registration || undefined,
        hasFile: doc.hasFile,
        number: doc.number,
        issuedAt: doc.issuedAt,
        expiresAt: doc.expiresAt,
      }),
    [registration],
  );
  const uploadSlot = useCallback(
    (slot: DocumentSlot) =>
      setUploadFor({
        owner: 'vehicle',
        kind: slot.kind,
        ownerLabel: registration || undefined,
        hasFile: false,
      }),
    [registration],
  );
  const submitUpload = useCallback(
    (body: UploadBody) => vehicleService.saveDocumentByKind(vehicleId, body),
    [vehicleId],
  );
  const uploaded = useCallback(
    (message: string) => {
      setUploadFor(null);
      setToast(message);
      refetch();
    },
    [refetch],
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
            'No scan has been filed against this document yet. Use Upload under it to add one.',
          confirmLabel: 'Got it',
          onConfirm: () => setDialog(null),
        });
        return;
      }

      setOpeningDoc(doc.id);
      try {
        /*
         * The sides to show: this one, and — from a front — its back when one
         * is filed. A picture is read in the in-app viewer; a PDF, which an
         * `<Image>` cannot draw, becomes a card there that opens it in the
         * phone's own viewer. It used to be dropped from the pager instead, so
         * a PDF front with a photographed back opened on the back alone.
         */
        const sides: Array<{ id: string; label: string; isPdf: boolean }> = [
          {
            id: doc.id,
            label: doc.kind.endsWith('_BACK') ? 'Back' : 'Front',
            isPdf: !doc.isImage,
          },
        ];
        if (doc.backId) {
          sides.push({ id: doc.backId, label: 'Back', isPdf: !doc.backIsImage });
        }

        if (sides.length === 1 && sides[0].isPdf) {
          // A lone PDF goes straight to the OS, which has the renderer the
          // app does not — no card to tap through first.
          const url = await vehicleService.documentUrl(doc.id);
          await openExternalUrl(url);
        } else {
          // One signed link per side, fetched together — the viewer re-roots
          // each onto the reachable host itself.
          const images = await Promise.all(
            sides.map(async side => ({
              uri: await vehicleService.documentUrl(side.id),
              label: side.label,
              isPdf: side.isPdf,
            })),
          );
          setViewer({ images, title: doc.name });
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

      <Content
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} />}
      >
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

        {/* Papers that have run out or are about to — read from their dates,
            so the banner and the rows below always agree. */}
        {lapsed.length > 0 ? (
          <View style={styles.lapsed} accessibilityRole="alert">
            <Icon name="alert-triangle" size={14} color={palette.redDark} />
            <Text style={styles.lapsedText}>
              {lapsedLine(lapsed)}. Review the papers under DOCUMENTS.
            </Text>
          </View>
        ) : null}

        {/* Assigned driver */}
        <Text style={styles.section}>ASSIGNED DRIVER</Text>
        <Card padding={11}>
          <View style={styles.driverCard}>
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
          </View>
          {/* Their licence's Issued · Valid till and how long it has left. */}
          <PaperList papers={licence} style={styles.driverPapers} />
        </Card>

        {/* Geo location — the lorry and its driver on one map while a trip
            runs; the GPS box's last fix off a trip; "not reported" with
            neither. */}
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

        {/* The GPS box — its last fix and the provider's live-location link. */}
        <Text style={[styles.section, styles.sectionGap]}>GPS TRACKING</Text>
        <TrackingLinkCard
          vehicleId={vehicleId}
          trackingUrl={typeof data.trackingUrl === 'string' ? data.trackingUrl : null}
          lastLat={trackerLat}
          lastLng={trackerLng}
          lastPingAt={typeof data.lastPingAt === 'string' ? data.lastPingAt : null}
          onSaved={refetch}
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

              {tripDist.plannedKm !== null ? (
                <>
                  <View style={styles.progressHead}>
                    <Text style={styles.progressText}>{kmProgress(tripDist)}</Text>
                    <Text style={styles.progressPct}>{tripDist.percent}%</Text>
                  </View>
                  <View style={styles.track}>
                    <LinearGradient
                      colors={[palette.gold, palette.red]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.fill, { width: `${tripDist.percent}%` }]}
                    />
                  </View>
                </>
              ) : null}
            </Card>
          </>
        ) : null}

        {/*
          RECORDS — the web profile's metric strip and its Trips, Revenue,
          Expenses, Geo and Timeline tabs, each a screen of its own here. The
          counts and revenue are the lorry's lifetime figures.
        */}
        <Text style={[styles.section, styles.sectionGap]}>RECORDS</Text>
        <MetricGrid metrics={metrics} />
        <Card padding={0} clip marginBottom={0} style={styles.records}>
          <RecordLink
            icon="clipboard-list"
            title="Trip history"
            subtitle="Every trip this lorry has run, with dates"
            value={`${tripCounts.all}`}
            onPress={() =>
              navigation.navigate('FleetTrips', { owner: 'vehicle', id: vehicleId, label: registration })
            }
            divider
          />
          {/* The Trips list narrowed to this lorry — its search, status tabs,
              sort and Track, live trips first. */}
          <RecordLink
            icon="list"
            title="View trips"
            subtitle="In the Trips list — live first, with search and Track"
            onPress={() =>
              navigation.navigate('Trips', {
                entity: { kind: 'vehicle', id: vehicleId, label: registration },
              })
            }
            divider
          />
          <RecordLink
            icon="credit-card"
            title="Revenue"
            subtitle="Fares on delivered trips, by month"
            value={rupeesShort(revenue)}
            tint={palette.greenTint}
            color={palette.green}
            onPress={() =>
              navigation.navigate('VehicleRevenue', { vehicleId, label: registration })
            }
            divider
          />
          <RecordLink
            icon="receipt"
            title="Expenses"
            subtitle="Fuel, tolls, maintenance — add one here"
            value={rupeesShort(ledger.data?.total ?? 0)}
            tint={palette.goldTint}
            color={palette.gold}
            onPress={() =>
              navigation.navigate('FleetExpenses', { owner: 'vehicle', id: vehicleId, label: registration })
            }
            divider
          />
          <RecordLink
            icon="route"
            title="Day trail"
            subtitle="Where it went on any day, on the map"
            onPress={() =>
              navigation.navigate('VehicleTrail', {
                vehicleId,
                registration,
                lastLat: trackerLat,
                lastLng: trackerLng,
              })
            }
            divider
          />
          <RecordLink
            icon="history"
            title="Timeline"
            subtitle={
              latestTrip
                ? `${trip ? 'Live' : 'Latest'} trip #${latestTrip.reference} — its milestones`
                : 'No trips to trace yet'
            }
            disabled={!latestTrip}
            onPress={() =>
              latestTrip && navigation.navigate('TripTimeline', { tripId: latestTrip.id })
            }
          />
        </Card>
        {String(data.status ?? '').toUpperCase() === 'AVAILABLE' && !trip ? (
          <Button
            label="Assign New Trip"
            variant="gold"
            icon="package-plus"
            padding={11}
            fontSize={12}
            onPress={() => navigation.navigate('NewTrip', { vehicleId })}
            style={styles.assignTrip}
          />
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
          {approveQueue.approvable > 0 ? (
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
                    Approve all ({approveQueue.approvable})
                  </Text>
                </>
              )}
            </Pressable>
          ) : null}
        </View>
        {approveQueue.empty > 0 ? (
          <Text style={styles.queueNote}>
            {nothingOnFileLine(approveQueue.empty)}
          </Text>
        ) : null}
        <Card padding={0} clip marginBottom={0}>
          {docEntries.map((entry, index) => {
            const divided = index < docEntries.length - 1 && styles.docDivider;

            /*
             * A paper with no record at all (the back of the RC, usually):
             * named, marked as not on file, and one tap from being uploaded.
             */
            if (entry.type === 'slot') {
              const { slot } = entry;
              return (
                <View key={`slot-${slot.kind}`} style={[styles.docItem, divided]}>
                  <View style={styles.docRow}>
                    <IconWell
                      icon={DOC_LABEL[slot.base]?.icon ?? 'file-text'}
                      size={26}
                      iconSize={14}
                      backgroundColor={palette.surfaceAlt}
                      color={palette.slate400}
                      borderRadius={radius.md}
                    />
                    <View style={styles.docBody}>
                      <Text style={styles.docName}>{slot.fullTitle}</Text>
                      <Text style={styles.docMeta}>Not on file</Text>
                    </View>
                  </View>
                  <View style={styles.docDetail}>
                    <DocumentFileButton
                      hasFile={false}
                      paperName={slot.fullTitle}
                      onPress={() => uploadSlot(slot)}
                    />
                  </View>
                </View>
              );
            }

            const { doc } = entry;
            // A back's number and dates are its front's: the pencil edits those.
            const editKind = slotOf(doc.kind).base;
            const editName = slotOf(editKind).title;
            /*
             * The review state, explained under the paper. An expired one
             * cannot be approved (the server refuses it), so its tick is greyed
             * out and the reason is spelled out; one that should carry an expiry
             * and has none can still be approved, but the office is asked to
             * record the dates first — "Add dates" opens the same Upload
             * Document form as the pencil, with the scan already on it.
             */
            const pending = doc.hasFile && doc.reviewStatus !== 'APPROVED';
            const blocked = pending && doc.blocker !== null;
            const askForDates = pending && !blocked && doc.missingExpiry;
            const recorded = Boolean(doc.issuedAt || doc.expiresAt);
            // A back or a photo has no dates of its own to show.
            const datesShown = (doc.hasFile || recorded) && (carriesDates(doc.kind) || recorded);
            return (
              <View key={doc.id} style={[styles.docItem, divided]}>
                <View style={styles.docRow}>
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
                    {doc.hasFile && doc.reviewStatus === 'REJECTED' ? (
                      <View style={styles.rejectedPill}>
                        <Text style={styles.rejectedText}>REJECTED</Text>
                      </View>
                    ) : null}
                    {/* A paper with nothing on file says so, rather than a blank. */}
                    {!doc.hasFile && !recorded ? (
                      <Text style={styles.docMeta}>Not uploaded yet</Text>
                    ) : null}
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
                          disabled={blocked}
                          accessibilityRole="button"
                          accessibilityLabel={`Approve ${doc.name}`}
                          accessibilityHint={doc.blocker ?? undefined}
                          accessibilityState={{ disabled: blocked }}
                          style={({ pressed }) => [
                            styles.reviewBtn,
                            styles.reviewApprove,
                            blocked && styles.reviewDisabled,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Icon name="check" size={13} color={palette.green} />
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            setRejectFor({ id: doc.id, name: doc.name, blocker: doc.blocker })
                          }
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
                    onPress={() => editDocument(editKind, editName)}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${editName}`}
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

                {/* Issued · Valid till, the validity chip, and — while a verdict
                    is still to be given — why it cannot or should not be yet.
                    Then the file action: Upload with no scan, Replace with one. */}
                <View style={styles.docDetail}>
                  {doc.verdict ? (
                    <Text style={styles.verdict}>
                      {doc.verdict}
                      {doc.reason ? ` — “${doc.reason}”` : ''}
                    </Text>
                  ) : null}
                  {/*
                    An approved paper can be overturned, as in the web viewer —
                    "Reject instead". A paper approved by mistake used to be a
                    green tick with no way back from the phone, and the lorry
                    stayed assignable on it.
                  */}
                  {canRevoke(doc) ? (
                    <Pressable
                      onPress={() =>
                        setRejectFor({
                          id: doc.id,
                          name: doc.name,
                          blocker: doc.blocker,
                          revoking: true,
                        })
                      }
                      disabled={reviewingId !== null}
                      hitSlop={s(6)}
                      accessibilityRole="button"
                      accessibilityLabel={`Reject ${doc.name} instead`}
                      accessibilityHint="Overturns the approval and sends the paper back to the owner"
                      style={({ pressed }) => [styles.revokeBtn, pressed && styles.pressed]}
                    >
                      <Icon name="x" size={11} color={palette.red} />
                      <Text style={styles.revokeText}>Reject instead</Text>
                    </Pressable>
                  ) : null}
                  {datesShown ? (
                    <DocumentDates
                      kind={doc.kind}
                      issuedAt={doc.issuedAt}
                      expiresAt={doc.expiresAt}
                    />
                  ) : null}
                  {blocked ? (
                    <DocumentNotice
                      tone="bad"
                      message={doc.blocker ?? ''}
                      style={styles.docNotice}
                    />
                  ) : askForDates ? (
                    <DocumentNotice
                      tone="warn"
                      message={`No expiry date on file — record the dates from the ${documentLabel(
                        doc.kind,
                      )} before approving it.`}
                      actionLabel="Add dates"
                      onAction={() => editDocument(editKind, editName)}
                      style={styles.docNotice}
                    />
                  ) : null}
                  <DocumentFileButton
                    hasFile={doc.hasFile}
                    paperName={doc.name}
                    onPress={() => uploadDocument(doc)}
                    style={
                      datesShown || blocked || askForDates ? styles.fileBtnGap : null
                    }
                  />
                </View>
              </View>
            );
          })}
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

      {/* "RC Book (back) uploaded — pending your review." Above the footer,
          never over it. */}
      <Toast message={toast} onHide={hideToast} />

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

      {/* Upload or replace one side of one paper. Mounted per paper, so it
          always opens on that paper's own number and dates. */}
      {uploadFor ? (
        <DocumentUploadSheet
          key={`${uploadFor.kind}-${uploadFor.hasFile}`}
          target={uploadFor}
          onClose={closeUpload}
          onSubmit={submitUpload}
          onUploaded={uploaded}
        />
      ) : null}

      {/* Rejecting asks why — the owner reads the reason. */}
      {rejectFor ? (
        <RejectReasonSheet
          paperName={rejectFor.name}
          blocker={rejectFor.blocker}
          revoking={rejectFor.revoking}
          onClose={() => setRejectFor(null)}
          onReject={rejectDoc}
        />
      ) : null}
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

  lapsed: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(4),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
  },
  lapsedText: {
    ...font(9.5, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(7),
  },
  records: { marginTop: s(8) },
  assignTrip: { marginTop: s(10) },
  rejectedPill: {
    alignSelf: 'flex-start',
    marginTop: s(2),
    paddingVertical: s(1),
    paddingHorizontal: s(5),
    borderRadius: radius.xs,
    backgroundColor: palette.redTint,
  },
  rejectedText: font(7.5, '800', { color: palette.red, letterSpacing: 0.4 }),
  verdict: {
    ...font(8.5, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginBottom: s(4),
  },

  driverCard: { flexDirection: 'row', alignItems: 'center' },
  driverPapers: { marginTop: s(9) },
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

  docItem: {
    paddingVertical: s(11),
    paddingHorizontal: s(12),
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // Under the name column: the 26 icon well plus its 10 gap.
  docDetail: { marginLeft: s(36), marginTop: s(5) },
  docNotice: { marginTop: s(7) },
  // Upload / Replace under the dates and any notice.
  fileBtnGap: { marginTop: s(8) },
  docDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  // Every child after the icon well carries the row's gap as a marginLeft.
  docBody: { flex: 1, marginLeft: s(10) },
  docName: font(11, '800', { color: palette.navy }),
  docMeta: font(9, '400', { color: palette.slate500 }),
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
  // The queue's warning for papers "Approve all" will leave behind.
  queueNote: {
    ...font(10, '600', { color: '#8a5a00', lineHeight: 1.4 }),
    marginBottom: s(8),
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
  // An expired paper: the server refuses it, so the tick says so by look.
  reviewDisabled: { opacity: 0.35 },
  // "Reject instead" under an approved paper's verdict — a quiet red link,
  // since overturning an approval is the exception, not the row's main action.
  revokeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(5),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
    backgroundColor: palette.redTint,
  },
  revokeText: { ...font(9, '800', { color: palette.red }), marginLeft: s(4) },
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
