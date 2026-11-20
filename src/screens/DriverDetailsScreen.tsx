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
  driverService,
  tripService,
  vehicleService,
} from '@services/fleet.service';
import type {
  DocumentDateFields,
  FleetDocument,
} from '@services/fleet.service';
import { useApi } from '@hooks/useApi';

import {
  AppHeader,
  Button,
  Card,
  ConfirmDialog,
  Content,
  DocumentDates,
  DocumentDatesSheet,
  DocumentFileButton,
  DocumentNotice,
  DocumentUploadSheet,
  DriverGeoMap,
  Icon,
  IconWell,
  ImageViewerModal,
  ListState,
  PaperList,
  RadialGlow,
  Screen,
  Select,
  Toast,
} from '@components/index';
import type { DocumentUploadTarget } from '@components/index';
import { BlockAccountSheet } from '@components/accounts/BlockAccountSheet';
import { LastLocationCard } from '@components/fleet/LastLocationCard';
import { MetricGrid, RecordLink, type Metric } from '@components/fleet/RecordPanel';
import { RejectReasonSheet } from '@components/fleet/RejectReasonSheet';
import { expenseService, recordService } from '@services/fleetRecords.service';
import { driverCurrentTrip, timelineTrip, tripCountsOf } from '@utils/fleetRecords';
import { rupeesShort } from '@utils/money';
import { canRevoke, rejectionReason, reviewLine } from '@utils/docReview';
import {
  blockDoneMessage,
  blockedBanner,
  driverBlockAction,
  driverOnLiveTrip,
  isBlocked,
} from '@utils/accountAccess';
import { formatDate } from '@utils/documentDates';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import { openExternalUrl } from '@utils/openExternalUrl';
import { isImageDoc } from '@utils/mediaUrl';
import { distanceOf, kmProgress } from '@utils/distance';
import {
  approvalBlocker,
  approveAllQueue,
  approveAllSummary,
  canonicalKind,
  carriesDates,
  documentLabel,
  needsExpiry,
  nothingOnFileLine,
  toDateInput,
} from '@utils/documentDates';
import type { RootStackParamList } from '@navigation/types';
import { vehiclePapers } from '@utils/fleetPapers';
import {
  canUploadKind,
  missingSlots,
  slotOf,
  slotOrder,
  type DocumentSlot,
  type UploadBody,
} from '@utils/documentUpload';
import { DriverAppCard } from '@components/fleet/DriverAppStatus';
import { DriverGpsSignals } from '@components/fleet/GpsSignalsPanel';
import type { DriverAppStatus } from '@utils/driverStatus';

/**
 * Screen 11 — Driver Profile.
 *
 *   navy hero (gold-ringed 60px avatar, VERIFIED · ONLINE chip, call button) ·
 *   stats card overlapping by -24px (TRIPS / EXPERIENCE / ON TIME) ·
 *   CURRENT TRIP navy card · ASSIGNED VEHICLE row · DOCUMENTS (DL / Aadhaar /
 *   PAN, each with its issue and expiry dates, a validity chip and the
 *   office's approve / reject) · outline Edit Driver Profile
 */
type KycRow = {
  id: string;
  /** The kind as filed (`DL`, `AADHAAR`, a legacy `LICENCE`…) — dates are saved back under it. */
  kind: string;
  title: string;
  meta: string;
  icon: IconName;
  bg: string;
  color: string;
  reviewStatus: 'APPROVED' | 'PENDING' | 'REJECTED' | string;
  /** Whether the scan is an image (opens in-app) rather than a PDF (opens out). */
  isImage: boolean;
  /** Whether a scan is on file at all — Upload when not, Replace when so. */
  hasFile: boolean;
  /** The number on the document row itself — what an upload compares against. */
  number: string | null;
  /** The "given date" and "valid till" printed on the paper, as the API sent them. */
  issuedAt: string | null;
  expiresAt: string | null;
  /** Whether the paper has dates of its own (not a photo, not a card's back). */
  hasDates: boolean;
  /**
   * The expiry the dates sheet opens with. The document's own, or — for a
   * licence filed before documents carried dates — the one on the driver.
   */
  prefillExpiry: string | null;
  /** Why the server would refuse to approve it (it has expired), or null. */
  blocker: string | null;
  /** A licence with no expiry on file — worth fixing before approving. */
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
  onConfirm: () => void;
};

/** The three availability states the web panel sets, for the dropdown. */
const AVAILABILITY_OPTIONS = [
  { label: 'Online', value: 'ONLINE' },
  { label: 'Offline', value: 'OFFLINE' },
  // "On Trip", as the web roster and its edit form name it.
  { label: 'On Trip', value: 'ON_TRIP' },
];

/** Each personal paper's icon and tint — both sides of a card share them. */
const KYC_LOOK: Record<string, { icon: IconName; bg: string; color: string }> = {
  DL: { icon: 'id-card', bg: palette.goldTint, color: palette.gold },
  AADHAAR: { icon: 'fingerprint', bg: palette.navyTint, color: palette.navy },
  PAN: { icon: 'credit-card', bg: palette.redTint, color: palette.red },
};

/**
 * One line of the DOCUMENTS card: a paper on file, or an empty slot for one
 * that has never been filed — so the office can add a missing licence back or
 * PAN from here rather than only review what the driver sent.
 */
type KycEntry =
  | { type: 'doc'; row: KycRow; order: number }
  | { type: 'slot'; slot: DocumentSlot; order: number };



export const DriverDetailsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'DriverDetails'>>();
  const { driverId } = route.params;

  /*
   * The screen never read its own route parameter.
   *
   * Everything below was a literal — a fixed phone number, `vehicleId: 'v1'`,
   * `tripId: 'TR-2026-8836'` — so whichever driver you opened, the call button
   * rang one number and the vehicle card opened an id that does not exist,
   * which is a Vehicle Details screen that 404s and never loads.
   */
  /*
   * `loading` and `error` are read as well as the data: a read that failed
   * used to leave the profile drawn over nothing — a "—" name, "No number on
   * file", no papers, an Edit button — with no sign the network was the
   * problem and no way to try again.
   */
  // No `cacheKey`: the driver record carries full licence / Aadhaar / PAN
  // numbers, which must not be persisted to the on-disk (plaintext) cache.
  const { data, loading, error, refreshing, refetch } = useApi(
    () => driverService.get(driverId),
    [driverId],
  );

  const vehicle = (data?.vehicle ?? null) as {
    id?: string;
    registration?: string;
  } | null;

  /*
   * The assigned lorry's papers, for the ASSIGNED VEHICLE card. The driver
   * record joins only the truck's columns, so its RC / INS / FIT / PUC and
   * their dates come from the vehicle's own record.
   */
  const vehicleId = vehicle?.id ?? '';
  const vehicleRecord = useApi(
    () => (vehicleId ? vehicleService.get(vehicleId) : Promise.resolve(null)),
    [vehicleId],
  );
  const vehicleDocs = useMemo(
    () => (vehicleRecord.data ? vehiclePapers(vehicleRecord.data) : []),
    [vehicleRecord.data],
  );
  /*
   * The record behind the driver — the web profile's metric strip and its
   * Trips / Expenses / Timeline tabs. The history endpoint sends the driver's
   * lifetime counts with every page, and its newest trip is the one the
   * Timeline row opens.
   */
  const history = useApi(
    () => recordService.tripHistory('driver', driverId, { page: 1, limit: 5 }),
    [driverId],
  );
  const ledger = useApi(() => expenseService.ledger('driver', driverId), [driverId]);
  const tripCounts = useMemo(() => tripCountsOf(history.data?.meta), [history.data]);
  const latestTrip = useMemo(
    () => timelineTrip(history.data?.items ?? []),
    [history.data],
  );

  const mobile = (data?.user as { mobile?: string } | undefined)?.mobile;
  const email = (data?.user as { email?: string | null } | undefined)?.email ?? '';
  const name = (data?.user as { name?: string } | undefined)?.name ?? '—';
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || '—';

  /*
   * The papers this driver actually has on file.
   *
   * `KYC` was three literals — `DLAP 04...123456 · Till 2029`, Aadhaar ending
   * 4521, PAN `ABCDE1234F` — shown identically for every driver in the roster,
   * including one who had uploaded nothing. The API returns the real rows,
   * each with the health the backend computed from its expiry.
   */
  /*
   * The licence number, which hangs off the driver rather than the document
   * rows. It used to carry `Till 2029` too — the year alone, off the driver's
   * column — which is not enough to review a licence against its scan. The
   * dates now come from the DL document itself, in full, on their own line.
   */
  const licence = data?.licenceNumber ? String(data.licenceNumber) : null;
  const licenceValid = data?.licenceValid ? String(data.licenceValid) : null;

  const kyc = useMemo<KycRow[]>(() => {
    const rows = (data?.documents ?? []) as FleetDocument[];
    const now = new Date();
    return rows.map(row => {
      const kind = String(row.kind ?? '');
      // Named by side — `Driving License (back)` rather than `DL BACK` — with
      // the legacy `LICENCE` read as the licence it is.
      const slot = slotOf(kind);
      const style = {
        title: slot.fullTitle,
        ...(KYC_LOOK[slot.base] ?? {
          icon: 'file-text' as IconName,
          bg: palette.navyTint,
          color: palette.navy,
        }),
      };
      const hasFile = Boolean(row.fileUrl);
      /*
       * The licence number lives on the driver, not on the document row.
       * `Document.number` is null for scans filed by the Add Driver screen,
       * so the DL row would read a bare "On file" while the number the office
       * typed in sat one field away.
       */
      const isLicence = canonicalKind(kind) === 'DL';
      const expiresAt = row.expiresAt ?? null;
      return {
        id: String(row.id),
        kind,
        title: style.title,
        meta:
          (isLicence ? licence : null) ??
          (row.number || (hasFile ? 'On file' : 'No scan on file')),
        icon: style.icon,
        bg: style.bg,
        color: style.color,
        reviewStatus: String(row.reviewStatus ?? 'PENDING'),
        // An image is read in-app; a PDF still opens outside.
        isImage: isImageDoc(row.fileUrl),
        hasFile,
        number: row.number ?? null,
        issuedAt: row.issuedAt ?? null,
        expiresAt,
        hasDates: carriesDates(kind),
        prefillExpiry: expiresAt ?? (isLicence ? licenceValid : null),
        blocker: approvalBlocker({ kind, expiresAt }, now),
        missingExpiry: needsExpiry(kind, expiresAt),
        verdict: reviewLine(row),
        reason: rejectionReason(row),
      };
    });
  }, [data?.documents, licence, licenceValid]);

  /*
   * The list as drawn: every paper on file, plus an empty "Upload" slot for
   * each of the driver's own papers that was never filed — licence and Aadhaar
   * front and back, PAN — each side beside its partner. Slots only once the
   * record has loaded, so a slow read never flashes five "missing" rows.
   */
  const kycEntries = useMemo<KycEntry[]>(() => {
    if (!data) {
      return [];
    }
    const entries: KycEntry[] = [
      ...kyc.map(row => ({
        type: 'doc' as const,
        row,
        order: slotOrder('driver', row.kind),
      })),
      ...missingSlots('driver', (data.documents ?? []) as FleetDocument[]).map(
        slot => ({
          type: 'slot' as const,
          slot,
          order: slotOrder('driver', slot.kind),
        }),
      ),
    ];
    // Stable, so papers the list does not know keep the server's order.
    return entries.sort((a, b) => a.order - b.order);
  }, [data, kyc]);

  /*
   * The onboarding gate. A driver cannot be assigned a trip until every paper is
   * approved — the backend refuses it — so the office clears them here, the same
   * review the web panel does. A driver with no documents on file is left
   * assignable (the roster predates the rule), which is why an empty list is not
   * treated as "pending".
   */
  const pendingCount = useMemo(
    () =>
      kyc.filter(
        row =>
          row.reviewStatus !== 'APPROVED' &&
          // The PAN card is optional; its review holds no trip up.
          !slotOf(row.kind).optional,
      ).length,
    [kyc],
  );
  /*
   * What "Approve all" can actually clear. An expired paper is left pending by
   * the server, so it is not counted in the button — the row itself says why
   * it cannot be approved and what to ask the driver for instead.
   */
  /*
   * And a paper with nothing on file — no scan, no number — is left pending
   * too: approving those placeholders made a driver with no papers assignable.
   * They are counted apart so the gate note can say to upload them first.
   * Only PENDING rows count at all; a rejected one waits for a new scan.
   */
  const approveQueue = useMemo(() => approveAllQueue(kyc), [kyc]);
  const approvableCount = approveQueue.approvable;

  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [openingDoc, setOpeningDoc] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  /** The paper whose dates are open in the dates sheet, if any. */
  const [datesFor, setDatesFor] = useState<KycRow | null>(null);
  const closeDates = useCallback(() => setDatesFor(null), []);

  /** The scan currently open in the in-app image viewer, if any. */
  const [viewer, setViewer] = useState<{ uri: string; title: string } | null>(
    null,
  );
  const closeViewer = useCallback(() => setViewer(null), []);

  /**
   * Opens the scan the driver filed, through a signed link. The office reviews
   * a document by looking at it, so an image opens in-app in the viewer below;
   * a PDF, which has no in-app renderer, opens in the device's own viewer.
   */
  const viewDoc = useCallback(
    async (documentId: string, title: string, isImage: boolean) => {
      setOpeningDoc(documentId);
      try {
        // A driver's papers are in the `DriverDocument` table, reachable only by
        // the driver-scoped route — the shipment `documents/:id/download` cannot
        // find them, which is why these scans would not open.
        const url = await driverService.documentUrl(driverId, documentId);
        if (isImage) {
          setViewer({ uri: url, title });
        } else {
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
    [driverId],
  );

  /*
   * A refusal is shown as the server wrote it. Approving an expired paper is
   * the one the office will meet — "This driving licence expired on 12 Mar
   * 2026 — ask for the renewed one instead of approving it." — and it was
   * swallowed: the button spun, stopped, and the paper stayed pending with no
   * word as to why.
   */
  const reviewDoc = useCallback(
    async (documentId: string, status: 'APPROVED' | 'REJECTED') => {
      setReviewingId(documentId);
      try {
        await driverService.reviewDocument(driverId, documentId, status);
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
    [driverId, refetch],
  );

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

  /*
   * A rejection, with its reason, from the reason sheet. Unlike `reviewDoc` it
   * lets a refusal through, so the sheet shows it where the reason was being
   * written instead of closing on a dialog.
   */
  const rejectDoc = useCallback(
    async (note: string | undefined) => {
      if (!rejectFor) {
        return;
      }
      await driverService.reviewDocument(driverId, rejectFor.id, 'REJECTED', note);
      await refetch();
    },
    [driverId, refetch, rejectFor],
  );

  /*
   * Approve all, then say what happened. The server approves what is in date
   * and leaves an expired paper pending, so "approved 2, 1 left pending" is a
   * real outcome the office needs told rather than inferred from the list.
   */
  const approveAll = useCallback(async () => {
    setApprovingAll(true);
    try {
      const result = await driverService.approveAllDocuments(driverId);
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
            : 'The documents could not be approved. Try again.',
        confirmLabel: 'Close',
        onConfirm: () => setDialog(null),
      });
    } finally {
      setApprovingAll(false);
    }
  }, [driverId, refetch]);

  /*
   * Saving a paper's dates from the sheet. Dates alone never reset the review
   * — only a new number or scan does — so an approved licence stays approved
   * while its expiry is corrected. Throws on refusal; the sheet shows the
   * server's sentence.
   *
   * A licence's expiry is also kept on the driver (`licenceValid`, which the
   * roster and the edit form read), so it follows the document's. Best-effort:
   * that column refuses a date that has already passed, and the document —
   * which is what the review gate reads — is already saved.
   */
  const saveDates = useCallback(
    async (row: KycRow, dates: DocumentDateFields) => {
      await driverService.saveDocument(driverId, { kind: row.kind, ...dates });
      if (
        canonicalKind(row.kind) === 'DL' &&
        dates.expiresAt &&
        dates.expiresAt > toDateInput(new Date())
      ) {
        await driverService
          .update(driverId, { licenceValid: dates.expiresAt })
          .catch(() => undefined);
      }
      await refetch();
    },
    [driverId, refetch],
  );

  /*
   * Uploading or replacing a scan, from the office.
   *
   * The sheet uploads the file and hands back the body; it is filed with the
   * same upsert-by-kind the driver app uses (`POST /drivers/:id/documents`), so
   * a replacement never leaves two rows for one paper. A new scan sends the
   * paper back to PENDING — the Approve button below is how it is cleared.
   */
  const [uploadFor, setUploadFor] = useState<DocumentUploadTarget | null>(null);
  const closeUpload = useCallback(() => setUploadFor(null), []);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const ownerLabel = name !== '—' ? name : undefined;
  const uploadDoc = useCallback(
    (row: KycRow) =>
      setUploadFor({
        owner: 'driver',
        kind: row.kind,
        ownerLabel,
        hasFile: row.hasFile,
        number: row.number,
        issuedAt: row.issuedAt,
        expiresAt: row.expiresAt,
        // A licence filed before documents carried them: start from the number
        // and expiry kept on the driver, and file them onto the paper.
        suggested:
          canonicalKind(row.kind) === 'DL'
            ? { number: licence, expiresAt: licenceValid }
            : undefined,
      }),
    [licence, licenceValid, ownerLabel],
  );
  const uploadSlot = useCallback(
    (slot: DocumentSlot) =>
      setUploadFor({
        owner: 'driver',
        kind: slot.kind,
        ownerLabel,
        hasFile: false,
        suggested:
          slot.kind === 'DL'
            ? { number: licence, expiresAt: licenceValid }
            : undefined,
      }),
    [licence, licenceValid, ownerLabel],
  );

  /*
   * A licence's number and expiry are also kept on the driver (the roster and
   * the edit form read them, and this list shows that number), so they follow
   * the paper — best-effort, as with the dates: the column refuses a lapsed
   * expiry or a number another driver holds, and the paper is already filed.
   */
  const submitUpload = useCallback(
    async (body: UploadBody) => {
      await driverService.saveDocument(driverId, body);
      if (body.kind === 'DL') {
        const mirror = {
          ...(body.number ? { licenceNumber: body.number } : {}),
          ...(body.expiresAt && body.expiresAt > toDateInput(new Date())
            ? { licenceValid: body.expiresAt }
            : {}),
        };
        if (Object.keys(mirror).length > 0) {
          await driverService.update(driverId, mirror).catch(() => undefined);
        }
      }
    },
    [driverId],
  );
  const uploaded = useCallback(
    (message: string) => {
      setUploadFor(null);
      setToast(message);
      refetch();
    },
    [refetch],
  );

  /* The eye on a paper with nothing filed says so, and where to add one. */
  const explainNoScan = useCallback((title: string) => {
    setDialog({
      tone: 'gold',
      icon: 'file-text',
      title,
      message:
        'No scan has been filed for this document yet. Use Upload under it to add one.',
      confirmLabel: 'Got it',
      onConfirm: () => setDialog(null),
    });
  }, []);

  /*
   * Blocking, not deleting: the driver is signed out of the driver app, set
   * off duty and offered no work, and keeps their roster record and every trip
   * they drove — unblocked, they are back as they were. The sheet asks first
   * and holds the server's refusal (a driver on a trip is a 409).
   */
  const accountBlocked = isBlocked(data);
  const [blockOpen, setBlockOpen] = useState(false);
  const openBlock = useCallback(() => setBlockOpen(true), []);
  const closeBlock = useCallback(() => setBlockOpen(false), []);
  const blockDone = useCallback(
    (_updated: Record<string, unknown> | null, nowBlocked: boolean) => {
      setBlockOpen(false);
      setToast(blockDoneMessage('driver', name !== '—' ? name : '', nowBlocked));
      refetch();
    },
    [name, refetch],
  );

  /** How long they have been with the firm, from `joinedAt`. */
  const tenure = (() => {
    if (!data?.joinedAt) {
      return '—';
    }
    const months = Math.max(
      0,
      Math.round(
        (Date.now() - new Date(String(data.joinedAt)).getTime()) /
          (1000 * 60 * 60 * 24 * 30.44),
      ),
    );
    return months >= 12 ? `${Math.floor(months / 12)}y` : `${months}m`;
  })();

  /*
   * The metric cells, each opening its section — the web profile's strip:
   * trips by state, what the office has paid out, and the rating.
   */
  const metrics = useMemo<Metric[]>(() => {
    const openTrips = () =>
      navigation.navigate('FleetTrips', { owner: 'driver', id: driverId, label: name });
    const rating = Number(data?.rating ?? 0);
    return [
      { label: 'Total', value: String(tripCounts.all), icon: 'package-search', onPress: openTrips },
      { label: 'Delivered', value: String(tripCounts.delivered), icon: 'check-circle-2', color: palette.green, onPress: openTrips },
      { label: 'In Transit', value: String(tripCounts.inTransit), icon: 'activity', color: palette.gold, onPress: openTrips },
      { label: 'Cancelled', value: String(tripCounts.cancelled), icon: 'x', color: palette.red, onPress: openTrips },
      {
        label: 'Expenses',
        value: rupeesShort(ledger.data?.total ?? 0),
        icon: 'receipt',
        onPress: () =>
          navigation.navigate('FleetExpenses', { owner: 'driver', id: driverId, label: name }),
      },
      { label: 'Rating', value: rating > 0 ? rating.toFixed(1) : '—', icon: 'star', color: palette.gold },
    ];
  }, [data?.rating, driverId, ledger.data, name, navigation, tripCounts]);



  /*
   * The trip this driver is on, if any — from the driver's own trips, as the
   * web profile takes it (the one IN_TRANSIT), with the live board's row for
   * that trip supplying its distance and route.
   *
   * It was matched on the live board by the plate of the driver's assigned
   * lorry, so a driver on a trip in another lorry — a swap after a breakdown,
   * a reassignment — read "Not on a trip right now".
   */
  const live = useApi(() => tripService.live(), []);
  const ownLive = useApi(
    () => recordService.tripHistory('driver', driverId, { page: 1, limit: 5, status: 'IN_TRANSIT' }),
    [driverId],
  );
  const trip = useMemo(
    () => driverCurrentTrip(ownLive.data?.items, live.data),
    [live.data, ownLive.data],
  );

  /*
   * Block only off a trip: blocking mid-run would strand a live load on a
   * driver who can no longer open it (the API refuses it too). The API says
   * so with `liveTrip`; before that field, the ON_TRIP status or the trip on
   * the live board. Unblock is always there.
   */
  const onLiveTrip = driverOnLiveTrip(data, trip !== null);
  const blockAction = driverBlockAction(accountBlocked, onLiveTrip);

  /*
   * The driver on the map, and their lorry beside them.
   *
   * The phone streams the driver's own fix; the lorry carries no tracker of its
   * own, so while a trip is running it is exactly where the driver is (the same
   * cab). So the vehicle falls back to the driver's fix on a trip, and off a
   * trip it reads "not reported" rather than a guessed pin — the same rule the
   * web panel follows.
   */
  const status = String(data?.status ?? '');
  const onTrip = status === 'ON_TRIP';
  const driverLat = (data as Record<string, any> | undefined)?.lastLat as
    | number
    | null
    | undefined;
  const driverLng = (data as Record<string, any> | undefined)?.lastLng as
    | number
    | null
    | undefined;
  const driverPingAt = (data as Record<string, any> | undefined)?.lastPingAt as
    | string
    | null
    | undefined;
  const geoDriver =
    driverLat != null && driverLng != null
      ? { position: { latitude: driverLat, longitude: driverLng }, name, onTrip }
      : null;

  const vehLat =
    ((vehicle as Record<string, any> | null)?.lastLat as number | null | undefined) ??
    (onTrip ? driverLat : null);
  const vehLng =
    ((vehicle as Record<string, any> | null)?.lastLng as number | null | undefined) ??
    (onTrip ? driverLng : null);
  const geoVehicle =
    vehicle?.registration && vehLat != null && vehLng != null
      ? {
          position: { latitude: vehLat, longitude: vehLng },
          reg: vehicle.registration,
        }
      : null;

  const call = useCallback(() => {
    if (mobile) {
      Linking.openURL(`tel:${mobile}`).catch(() => undefined);
    }
  }, [mobile]);

  const openTrip = useCallback(() => {
    if (trip) {
      navigation.navigate('TripDetails', { tripId: trip.tripId });
    }
  }, [navigation, trip]);

  const openVehicle = useCallback(() => {
    /* No truck assigned means nothing to open — better inert than a 404. */
    if (vehicle?.id) {
      navigation.navigate('VehicleDetails', { vehicleId: vehicle.id });
    }
  }, [navigation, vehicle]);

  /**
   * Editing reuses the Add Driver form.
   *
   * The id is what tells that screen to open in edit mode — it fetches this
   * driver, prefills every field, and saves as an update. Navigating with no
   * params, as this used to, opened a blank form that would have *created* a
   * second driver instead of editing this one.
   */
  const editDriver = useCallback(
    () => navigation.navigate('AddDriver', { driverId }),
    [navigation, driverId],
  );

  /*
   * Dispatch this driver onto a new trip — the office's assign action, the same
   * one the web panel drives. The New Trip flow raises a booking and, with a
   * vehicle and driver picked, approves it into a trip; opening it with this
   * driver's id pre-selects them so the office only picks the load and the lorry.
   */
  const assignTrip = useCallback(
    () => navigation.navigate('NewTrip', { driverId }),
    [navigation, driverId],
  );

  /*
   * GPS signals: a driver online or on a trip should be sending — a quiet
   * phone today is then a red chip. "View on route history" opens that
   * day's history map, the driver's phone fixes and all.
   */
  const sendingSignals = status === 'ONLINE' || onTrip || onLiveTrip;
  const openSignalsHistory = useCallback(
    (day: string) =>
      navigation.navigate('RouteHistory', {
        driverId,
        day,
        name: name && name !== '—' ? name : undefined,
      }),
    [navigation, driverId, name],
  );

  /*
   * Changing a driver's availability — Online / Offline / On Trip, the same
   * three-value status the web edit form sets. Writes through `PATCH /drivers/:id`
   * and re-reads, so the chip and the assignment gate follow immediately.
   */
  const changeStatus = useCallback(
    async (next: 'ONLINE' | 'OFFLINE' | 'ON_TRIP') => {
      if (next === status) {
        return;
      }
      try {
        await driverService.update(driverId, { status: next });
        await refetch();
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: 'Could not change status',
          message:
            failure instanceof Error
              ? failure.message
              : 'The status could not be updated. Try again.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      }
    },
    [driverId, status, refetch],
  );

  /*
   * Pull to refresh re-reads everything the profile is drawn from — the
   * driver, their lorry's papers, the record strip and the live board — so a
   * paper approved or a trip started elsewhere shows without leaving.
   */
  const refetchVehicle = vehicleRecord.refetch;
  const refetchHistory = history.refetch;
  const refetchLedger = ledger.refetch;
  const refetchLive = live.refetch;
  const refetchOwnLive = ownLive.refetch;
  const refreshAll = useCallback(() => {
    refetch();
    refetchVehicle();
    refetchHistory();
    refetchLedger();
    refetchLive();
    refetchOwnLive();
  }, [refetch, refetchHistory, refetchLedger, refetchLive, refetchOwnLive, refetchVehicle]);
  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={refreshAll} />
  );

  /*
   * Nothing to draw until the driver has been read: the spinner while it is
   * out, and the reason — with a retry — if it failed.
   */
  if (!data) {
    return (
      <Screen backgroundColor={palette.white}>
        <AppHeader title="Driver Profile" showBack onBackPress={navigation.goBack} />
        <Content padding={0} safeBottom refreshControl={refreshControl}>
          <ListState
            loading={loading}
            error={error}
            empty={!loading && !error}
            what="driver"
            emptyIcon="users"
            emptyHint="This driver could not be found."
            onRetry={refetch}
          />
        </Content>
      </Screen>
    );
  }

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader title="Driver Profile" showBack onBackPress={navigation.goBack} />

      {/* Clear of the gesture bar, so Block Driver is never under it. */}
      <Content padding={0} safeBottom refreshControl={refreshControl}>
        {/* A re-read that failed, over the profile last read. */}
        {error ? (
          <ListState error={error} what="driver" onRetry={refetch} />
        ) : null}

        {/* Driver hero */}
        <LinearGradient
          colors={[palette.navy, palette.navyMid, palette.navyDark]}
          locations={[0, 0.6, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <RadialGlow
            size={140}
            color={palette.gold}
            opacity={0.28}
            top={-40}
            right={-40}
          />

          <View style={styles.heroRow}>
            <View style={styles.avatarWrap}>
              <LinearGradient
                colors={gradients.gold as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.avatarRing}
              />
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
              <View style={styles.presence} />
            </View>

            <View style={styles.heroBody}>
              <Text style={styles.heroName} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.heroPhone}>{mobile ?? 'No number on file'}</Text>
              {/*
                The driver's real state. This chip said VERIFIED · ONLINE for
                everyone, including drivers who were off duty or suspended.
              */}
              <View style={styles.chipRow}>
                <View style={styles.verifiedChip}>
                  <Icon name="badge-check" size={10} color={palette.navy} />
                  <Text style={styles.verifiedText}>
                    {String(data?.status ?? '—').replace(/_/g, ' ')}
                  </Text>
                </View>
                {/* Signed out and kept out — said where the name is. */}
                {accountBlocked ? (
                  <View style={styles.blockedChip}>
                    <Icon name="ban" size={10} color={palette.white} />
                    <Text style={styles.blockedChipText}>BLOCKED</Text>
                  </View>
                ) : null}
              </View>
            </View>

            <Pressable
              onPress={call}
              accessibilityRole="button"
              accessibilityLabel={`Call ${name}`}
              disabled={!mobile}
              style={({ pressed }) => [
                styles.callBtn,
                pressed && styles.pressed,
                !mobile && styles.callDisabled,
              ]}
            >
              <Icon name="phone" size={16} color={palette.navy} />
            </Pressable>
          </View>
        </LinearGradient>

        {/* Stats card overlap */}
        <View style={styles.statsWrap}>
          <View style={styles.statsCard}>
            <View style={[styles.stat, styles.statDivider]}>
              <View style={styles.statValueRow}>
                <Icon name="truck" size={12} color={palette.gold} />
                {/*
                  Real counters. These read 240 trips, 4 years and 98% on time
                  for every driver — including one hired last week with none.

                  `totalTrips` rises only when the office approves a trip's
                  completion, so it is the completed count — and labelled so.
                  As "TRIPS" it read 0 beside RECORDS "Total 1" for a driver
                  out on his first run (the web's B21).
                */}
                <Text style={styles.statValue}>
                  {Number(data?.totalTrips ?? 0)}
                </Text>
              </View>
              <Text style={styles.statLabel}>COMPLETED</Text>
            </View>
            <View style={[styles.stat, styles.statDivider]}>
              <View style={styles.statValueRow}>
                <Icon name="calendar-days" size={12} color={palette.gold} />
                <Text style={styles.statValue}>{tenure}</Text>
              </View>
              <Text style={styles.statLabel}>WITH SMT</Text>
            </View>
            <View style={styles.stat}>
              <View style={styles.statValueRow}>
                <Icon name="check-circle-2" size={12} color={palette.gold} />
                {/*
                  Rating, not an on-time percentage — nothing in the system
                  measures punctuality per driver, so 98% was an invention.
                */}
                <Text style={styles.statValue}>
                  {Number(data?.rating ?? 0) > 0
                    ? Number(data?.rating).toFixed(1)
                    : '—'}
                </Text>
              </View>
              <Text style={styles.statLabel}>RATING</Text>
            </View>
          </View>
        </View>

        {/* Blocked — what it means, and the way back. */}
        {accountBlocked ? (
          <View style={styles.block}>
            <View style={styles.blockedBanner} accessibilityLiveRegion="polite">
              <View style={styles.blockedRow}>
                <Icon name="ban" size={15} color={palette.redDark} />
                <Text style={styles.blockedText}>
                  {blockedBanner('driver', name !== '—' ? name : '')}
                </Text>
              </View>
              <Button
                label="Unblock"
                variant="outline"
                icon="shield-check"
                iconSize={13}
                padding={8}
                fontSize={11}
                gap={5}
                color={palette.green}
                borderColor={palette.green}
                accessibilityLabel={`Unblock ${name !== '—' ? name : 'this driver'}`}
                onPress={openBlock}
                style={styles.bannerBtn}
              />
            </View>
          </View>
        ) : null}

        {/* The driver app, live: open, in the background, tracking from its
            phone service, quiet or off — and what on the phone is against it. */}
        <DriverAppCard
          driverId={driverId}
          initial={(data?.appStatus as DriverAppStatus | null | undefined) ?? null}
          style={styles.driverApp}
        />

        {/* Availability — the office's Online / Offline / In Trip status, the
            same three-value the web panel sets, as a dropdown. */}
        <View style={styles.block}>
          <Text style={styles.section}>AVAILABILITY</Text>
          <Select
            options={AVAILABILITY_OPTIONS}
            value={status}
            placeholder="Set availability"
            onChange={value =>
              changeStatus(value as 'ONLINE' | 'OFFLINE' | 'ON_TRIP')
            }
            marginBottom={0}
          />
        </View>

        {/* Details — what the web profile's Details tab lists that the hero
            does not: email, the licence on the driver's own record, and the
            day they joined. */}
        <View style={styles.block}>
          <Text style={styles.section}>DETAILS</Text>
          <Card padding={0} clip marginBottom={0}>
            {(
              [
                ['Email', email || '—'],
                ['Licence no.', licence ?? '—'],
                ['Licence valid till', formatDate(licenceValid) ?? '—'],
                ['Joined', formatDate(data?.joinedAt as string | undefined) ?? '—'],
              ] as Array<[string, string]>
            ).map(([label, value], index) => (
              <View key={label} style={[styles.detailRow, index > 0 && styles.detailDivider]}>
                <Text style={styles.detailLabel}>{label}</Text>
                <Text style={styles.detailValue} numberOfLines={1}>
                  {value}
                </Text>
              </View>
            ))}
          </Card>
        </View>

        {/* RECORDS — the web profile's metric strip and its Trips, Expenses
            and Timeline tabs, each a screen of its own here. */}
        <View style={styles.block}>
          <Text style={styles.section}>RECORDS</Text>
          <MetricGrid metrics={metrics} />
          <Card padding={0} clip marginBottom={0} style={styles.records}>
            <RecordLink
              icon="clipboard-list"
              title="Trip history"
              subtitle="Every trip they have driven, with dates"
              value={`${tripCounts.all}`}
              onPress={() =>
                navigation.navigate('FleetTrips', { owner: 'driver', id: driverId, label: name })
              }
              divider
            />
            {/* The Trips list narrowed to this driver — its search, status
                tabs, sort and Track, live trips first. */}
            <RecordLink
              icon="list"
              title="View trips"
              subtitle="In the Trips list — live first, with search and Track"
              onPress={() =>
                navigation.navigate('Trips', {
                  entity: { kind: 'driver', id: driverId, label: name },
                })
              }
              divider
            />
            <RecordLink
              icon="receipt"
              title="Expenses"
              subtitle="Allowances, advances, trip costs — add one here"
              value={rupeesShort(ledger.data?.total ?? 0)}
              tint={palette.goldTint}
              color={palette.gold}
              onPress={() =>
                navigation.navigate('FleetExpenses', { owner: 'driver', id: driverId, label: name })
              }
              divider
            />
            <RecordLink
              icon="history"
              title="Timeline"
              subtitle={
                latestTrip
                  ? `${String(latestTrip.status).toUpperCase() === 'IN_TRANSIT' ? 'Live' : 'Latest'} trip #${latestTrip.reference} — its milestones`
                  : 'No trips to trace yet'
              }
              disabled={!latestTrip}
              onPress={() =>
                latestTrip && navigation.navigate('TripTimeline', { tripId: latestTrip.id })
              }
            />
          </Card>
        </View>

        {/* Current trip */}
        <View style={styles.block}>
          <Text style={styles.section}>CURRENT TRIP</Text>
          <Pressable
            onPress={openTrip}
            // Nothing to open with no trip — said to the screen reader too.
            disabled={!trip}
            accessibilityRole="button"
            accessibilityState={{ disabled: !trip }}
            accessibilityLabel={trip ? `Open current trip ${trip.reference}` : 'No trip running'}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <LinearGradient
              colors={gradients.navyHero as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.tripCard}
            >
              {/*
                The trip this driver is actually on, matched off the live
                board — or a plain line saying there isn't one. The card used
                to show `#TR-2026-8836 · 128/620 KM · Vizag → Hyderabad` for
                every driver on the roster, idle ones included.
              */}
              {trip ? (
                <>
                  <View style={styles.tripHead}>
                    <Text style={styles.tripRef}>{trip.reference}</Text>
                    <Text style={styles.tripKm}>{kmProgress(distanceOf(trip))}</Text>
                  </View>
                  {/*
                    The live board sends the leg as one `A → B` string rather
                    than two fields, so it is split on the arrow it already
                    contains instead of asking the API to change shape.
                  */}
                  <View style={styles.tripRoute}>
                    <Text
                      style={[styles.tripCity, styles.tripCityPick]}
                      numberOfLines={1}
                    >
                      {trip.route?.split('→')[0]?.trim() || '—'}
                    </Text>
                    <Icon name="arrow-right" size={14} color={palette.gold} />
                    <Text
                      style={[styles.tripCity, styles.tripCityDrop]}
                      numberOfLines={1}
                    >
                      {trip.route?.split('→')[1]?.trim() || '—'}
                    </Text>
                  </View>
                </>
              ) : (
                <Text style={styles.noTrip}>
                  {live.loading || ownLive.loading ? 'Checking…' : 'Not on a trip right now'}
                </Text>
              )}
            </LinearGradient>
          </Pressable>

          {/* Dispatch — assign this driver onto a new trip. Offered only when
              they are free; a driver already running one cannot take a second. */}
          {!onTrip ? (
            <Button
              label="Assign New Trip"
              variant="gold"
              icon="package-plus"
              onPress={assignTrip}
              style={styles.assignBtn}
            />
          ) : null}
        </View>

        {/* Assigned vehicle */}
        <View style={styles.block}>
          <Text style={styles.section}>ASSIGNED VEHICLE</Text>
          <Card
            padding={11}
            marginBottom={0}
            onPress={openVehicle}
            accessibilityLabel={
              vehicle?.registration
                ? `Open vehicle ${vehicle.registration}`
                : 'No vehicle assigned'
            }
          >
            <View style={styles.vehicleRow}>
              <IconWell
                icon="truck"
                size={38}
                iconSize={20}
                backgroundColor={palette.goldTint}
                color={palette.gold}
                borderRadius={radius.lg}
              />
              <View style={styles.vehicleBody}>
                <Text style={styles.vehicleReg}>
                  {vehicle?.registration ?? 'No vehicle assigned'}
                </Text>
                <Text style={styles.vehicleModel}>
                  {[
                    (vehicle as Record<string, any> | null)?.type,
                    (vehicle as Record<string, any> | null)?.model,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </Text>
              </View>
              <Icon name="chevron-right" size={16} color={palette.slate400} />
            </View>
            {/* The lorry's RC / INS / FIT / PUC with their dates; the chip
                only on a paper that needs attention. */}
            <PaperList
              papers={vehicleDocs}
              chip="issues"
              style={styles.vehiclePapers}
            />
          </Card>
        </View>

        {/* Geo location — the driver and their lorry on one map. Both show while
            a trip is running (the lorry rides with the driver); off a trip it
            reads "not reported" rather than guessing. */}
        <View style={styles.block}>
          <Text style={styles.section}>GEO LOCATION</Text>
          <LastLocationCard
            lat={driverLat}
            lng={driverLng}
            at={driverPingAt}
            onTrip={onTrip}
          />
          <DriverGeoMap
            driver={geoDriver}
            vehicle={geoVehicle}
            height={s(200)}
            onPress={() =>
              navigation.navigate('GeoMap', {
                title: name && name !== '—' ? `${name} · location` : 'Location',
                driver: geoDriver,
                vehicle: geoVehicle,
              })
            }
          />
        </View>

        {/* GPS signals — what the driver's phone actually sent, one India-time
            day at a time: coverage hour by hour, every silence over five
            minutes and the log, with that day's route history a tap away. */}
        <View style={styles.block}>
          <DriverGpsSignals
            driverId={driverId}
            sending={sendingSignals}
            onOpenHistory={openSignalsHistory}
          />
        </View>

        {/* Documents — the onboarding approval gate */}
        <View style={styles.block}>
          <View style={styles.sectionRow}>
            <Text style={[styles.section, styles.sectionNoMargin]}>DOCUMENTS</Text>
            {approvableCount > 0 ? (
              <Pressable
                style={styles.approveAllBtn}
                disabled={approvingAll}
                onPress={approveAll}
                accessibilityRole="button"
                accessibilityLabel="Approve all pending documents"
              >
                <Icon name="check-circle-2" size={12} color={palette.navy} />
                <Text style={styles.approveAllText}>
                  {approvingAll ? 'Approving…' : `Approve all (${approvableCount})`}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {pendingCount > 0 ? (
            <View style={styles.gateNote}>
              <Icon name="alert-triangle" size={13} color="#8a5a00" />
              <Text style={styles.gateNoteText}>
                {pendingCount} document{pendingCount > 1 ? 's' : ''} awaiting your
                review. A trip can&apos;t be assigned to this driver until every
                paper is approved.
                {approveQueue.empty > 0
                  ? ` ${nothingOnFileLine(approveQueue.empty)}`
                  : ''}
              </Text>
            </View>
          ) : null}

          <View style={styles.kycCard}>
            {data && !kyc.length ? (
              <View style={[styles.kycRow, styles.kycDivider]}>
                <Text style={styles.noKyc}>
                  No documents have been filed for this driver yet — upload them below.
                </Text>
              </View>
            ) : null}
            {kycEntries.map((entry, index) => {
              const divided =
                index < kycEntries.length - 1 ? styles.kycDivider : undefined;

              /*
               * A paper that was never filed: named, marked as missing, and
               * one tap from being uploaded.
               */
              if (entry.type === 'slot') {
                const { slot } = entry;
                return (
                  <View key={`slot-${slot.kind}`} style={divided}>
                    <View style={[styles.kycRow, styles.kycRowTight]}>
                      <IconWell
                        icon={KYC_LOOK[slot.base]?.icon ?? 'file-text'}
                        size={26}
                        iconSize={14}
                        backgroundColor={palette.surfaceAlt}
                        color={palette.slate400}
                        borderRadius={radius.md}
                      />
                      <View style={styles.kycBody}>
                        <Text style={styles.kycTitle}>{slot.fullTitle}</Text>
                        <Text style={styles.kycMeta}>
                          {slot.optional ? 'Optional · not on file' : 'Not on file'}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.reviewRow}>
                      <DocumentFileButton
                        hasFile={false}
                        paperName={slot.fullTitle}
                        onPress={() => uploadSlot(slot)}
                      />
                    </View>
                  </View>
                );
              }

              const { row } = entry;
              // The driver's own papers only — a truck's would land on the truck.
              const uploadable = canUploadKind('driver', row.kind);
              const approved = row.reviewStatus === 'APPROVED';
              const rejected = row.reviewStatus === 'REJECTED';
              const busy = reviewingId === row.id;
              /*
               * The review state, explained. An expired paper cannot be
               * approved — the server refuses it — so Approve is greyed out and
               * the reason sits right above it. A licence with no expiry on
               * file can still be approved, but the office is asked to copy
               * the dates off the scan first, one tap away.
               */
              const blocked = !approved && row.blocker !== null;
              const askForDates = !approved && !blocked && row.missingExpiry;
              const hasDetail = row.hasDates || blocked || askForDates;
              return (
                <View key={row.id} style={divided}>
                  <Pressable
                    onPress={() =>
                      row.hasFile
                        ? viewDoc(row.id, row.title, row.isImage)
                        : explainNoScan(row.title)
                    }
                    disabled={openingDoc !== null}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${row.title}`}
                    accessibilityState={{ busy: openingDoc === row.id }}
                    style={({ pressed }) => [
                      styles.kycRow,
                      hasDetail && styles.kycRowTight,
                      pressed && styles.pressed,
                    ]}
                  >
                    <IconWell
                      icon={row.icon}
                      size={26}
                      iconSize={14}
                      backgroundColor={row.bg}
                      color={row.color}
                      borderRadius={radius.md}
                    />
                    <View style={styles.kycBody}>
                      <Text style={styles.kycTitle}>{row.title}</Text>
                      <Text style={styles.kycMeta}>{row.meta}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        approved
                          ? styles.statusApproved
                          : rejected
                            ? styles.statusRejected
                            : styles.statusPending,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          approved
                            ? styles.statusApprovedText
                            : rejected
                              ? styles.statusRejectedText
                              : styles.statusPendingText,
                        ]}
                      >
                        {approved ? 'APPROVED' : rejected ? 'REJECTED' : 'PENDING'}
                      </Text>
                    </View>
                    {openingDoc === row.id ? (
                      <ActivityIndicator size="small" color={palette.navy} />
                    ) : (
                      <Icon name="eye" size={14} color={palette.slate400} />
                    )}
                  </Pressable>

                  {hasDetail ? (
                    // Never the last line: an approved paper keeps a row under
                    // it now ("Reject instead"), so no closing padding here.
                    <View style={styles.kycDetail}>
                      {/* Issued · Valid till, and the chip saying how long is left.
                          "Edit dates" corrects either without re-filing the scan. */}
                      <DocumentDates
                        kind={row.kind}
                        issuedAt={row.issuedAt}
                        expiresAt={row.expiresAt}
                        actionLabel="Edit dates"
                        onAction={
                          row.hasDates && !askForDates
                            ? () => setDatesFor(row)
                            : undefined
                        }
                      />
                      {blocked ? (
                        <DocumentNotice
                          tone="bad"
                          message={row.blocker ?? ''}
                          style={styles.kycNotice}
                        />
                      ) : askForDates ? (
                        <DocumentNotice
                          tone="warn"
                          message={`No expiry date on file — copy the dates from the ${documentLabel(
                            row.kind,
                          )} before approving it.`}
                          actionLabel="Add dates"
                          onAction={() => setDatesFor(row)}
                          style={styles.kycNotice}
                        />
                      ) : null}
                    </View>
                  ) : null}

                  {/* Who approved or rejected it, when, and why. */}
                  {row.verdict ? (
                    <Text style={styles.kycVerdict}>
                      {row.verdict}
                      {row.reason ? ` — “${row.reason}”` : ''}
                    </Text>
                  ) : null}

                  {/* The verdict, and the file action beside it: Upload when no
                      scan is on file, Replace when one is. An approved paper
                      offers "Reject instead", as the web viewer does — a KYC
                      paper approved by mistake used to have no way back, and
                      the driver stayed assignable on it. */}
                  {!approved || uploadable || canRevoke(row) ? (
                    <View style={styles.reviewRow}>
                      {canRevoke(row) ? (
                        <Pressable
                          style={[styles.reviewBtn, styles.reviewReject, styles.reviewGap]}
                          disabled={busy}
                          onPress={() =>
                            setRejectFor({
                              id: row.id,
                              name: row.title,
                              blocker: row.blocker,
                              revoking: true,
                            })
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`Reject ${row.title} instead`}
                          accessibilityHint="Overturns the approval and sends the paper back to the driver"
                        >
                          <Icon name="x" size={12} color={palette.red} />
                          <Text style={styles.reviewRejectText}>Reject instead</Text>
                        </Pressable>
                      ) : null}
                      {!approved ? (
                        <>
                          <Pressable
                            style={[
                              styles.reviewBtn,
                              styles.reviewApprove,
                              styles.reviewGap,
                              blocked && styles.reviewDisabled,
                            ]}
                            disabled={busy || blocked}
                            onPress={() => reviewDoc(row.id, 'APPROVED')}
                            accessibilityRole="button"
                            accessibilityLabel={`Approve ${row.title}`}
                            accessibilityHint={row.blocker ?? undefined}
                            accessibilityState={{ disabled: busy || blocked, busy }}
                          >
                            <Icon name="check-circle-2" size={12} color={palette.navy} />
                            <Text style={styles.reviewApproveText}>
                              {busy ? 'Saving…' : 'Approve'}
                            </Text>
                          </Pressable>
                          {!rejected ? (
                            <Pressable
                              style={[
                                styles.reviewBtn,
                                styles.reviewReject,
                                styles.reviewGap,
                              ]}
                              disabled={busy}
                              onPress={() =>
                                setRejectFor({
                                  id: row.id,
                                  name: row.title,
                                  blocker: row.blocker,
                                })
                              }
                              accessibilityRole="button"
                              accessibilityLabel={`Reject ${row.title}`}
                            >
                              <Icon name="x" size={12} color={palette.red} />
                              <Text style={styles.reviewRejectText}>Reject</Text>
                            </Pressable>
                          ) : null}
                        </>
                      ) : null}
                      {uploadable ? (
                        <DocumentFileButton
                          hasFile={row.hasFile}
                          paperName={row.title}
                          onPress={() => uploadDoc(row)}
                        />
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>

        <View style={styles.footerBlock}>
          <Button
            label="Edit Driver Profile"
            variant="outline"
            icon="edit-3"
            onPress={editDriver}
          />
          {/* Block in place of Delete — nothing is lost, and it can be undone.
              Off a trip only, and simply absent on one, as on the web; Unblock
              always. Not before the record is read. */}
          {data && blockAction ? (
            <Button
              label={blockAction === 'unblock' ? 'Unblock Driver' : 'Block Driver'}
              variant="outline"
              icon={blockAction === 'unblock' ? 'shield-check' : 'ban'}
              color={blockAction === 'unblock' ? palette.green : palette.red}
              borderColor={blockAction === 'unblock' ? palette.green : palette.redSoft}
              accessibilityHint={
                blockAction === 'unblock'
                  ? 'Let this driver sign in to the app again'
                  : 'Stop this driver signing in or taking trips — nothing is deleted'
              }
              onPress={openBlock}
              style={styles.blockBtn}
            />
          ) : null}
        </View>
      </Content>

      {/* "Driving License uploaded — pending your review." */}
      <Toast message={toast} onHide={hideToast} safeBottom />

      {/* Block or unblock — mounted per opening, so it never shows the other
          state's words while it closes. */}
      {blockOpen && data ? (
        <BlockAccountSheet
          visible
          owner="driver"
          accountId={driverId}
          name={name !== '—' ? name : ''}
          blocked={accountBlocked}
          onClose={closeBlock}
          onDone={blockDone}
        />
      ) : null}

      <ConfirmDialog
        visible={dialog !== null}
        tone={dialog?.tone}
        icon={dialog?.icon}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={closeDialog}
      />

      {/* One paper's Issued On / Valid Till, recorded or corrected. Mounted
          per paper so it always opens on that paper's own dates. */}
      {datesFor ? (
        <DocumentDatesSheet
          key={datesFor.id}
          title={datesFor.title}
          kind={datesFor.kind}
          issuedAt={datesFor.issuedAt}
          expiresAt={datesFor.prefillExpiry}
          onClose={closeDates}
          onSave={dates => saveDates(datesFor, dates)}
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

      {/* An image scan, read inside the app. */}
      <ImageViewerModal
        visible={viewer !== null}
        uri={viewer?.uri}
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
    </Screen>
  );
};

const styles = StyleSheet.create({
  hero: {
    paddingTop: s(18),
    paddingHorizontal: s(14),
    paddingBottom: s(40),
    overflow: 'hidden',
  },
  heroRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarWrap: { width: s(66), height: s(66), alignItems: 'center', justifyContent: 'center' },
  avatarRing: { ...StyleSheet.absoluteFill, borderRadius: radius.full },
  avatar: {
    width: s(60),
    height: s(60),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: font(22, '800', { color: palette.navy }),
  presence: {
    position: 'absolute',
    bottom: s(-2),
    right: s(-2),
    width: s(14),
    height: s(14),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    borderWidth: s(2),
    borderColor: palette.navy,
  },
  heroBody: { flex: 1, minWidth: 0, marginHorizontal: s(12) },
  heroName: font(15, '800', { color: palette.white, lineHeight: 1.15 }),
  heroPhone: {
    ...font(10, '400', { color: palette.white }),
    opacity: 0.75,
    marginTop: s(1),
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  verifiedChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(5),
    marginRight: s(5),
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    backgroundColor: palette.gold,
    borderRadius: radius.pill,
  },
  blockedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(5),
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    backgroundColor: palette.red,
    borderRadius: radius.pill,
  },
  blockedChipText: {
    ...font(8, '800', { color: palette.white, letterSpacing: 0.5 }),
    marginLeft: s(3),
  },
  blockedBanner: {
    padding: s(11),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  blockedRow: { flexDirection: 'row', alignItems: 'flex-start' },
  blockedText: {
    ...font(10.5, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  bannerBtn: { marginTop: s(9), backgroundColor: palette.white },
  verifiedText: {
    ...font(8, '800', { color: palette.navy, letterSpacing: 0.5 }),
    marginLeft: s(3),
  },
  callBtn: {
    width: s(36),
    height: s(36),
    backgroundColor: palette.gold,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },

  statsWrap: { paddingHorizontal: s(12), marginTop: s(-24) },
  statsCard: {
    flexDirection: 'row',
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    ...shadows.elevatedCard,
  },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.divider,
  },
  statValueRow: { flexDirection: 'row', alignItems: 'center' },
  statValue: {
    ...font(16, '800', { color: palette.navy, lineHeight: 1 }),
    marginLeft: s(4),
  },
  statLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(5),
  },

  block: { paddingTop: s(14), paddingHorizontal: s(12) },
  driverApp: { marginTop: s(14), marginHorizontal: s(12) },
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },

  tripCard: { borderRadius: radius.card, padding: s(11) },
  tripHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(6),
  },
  tripRef: font(9, '800', { color: palette.gold, letterSpacing: 0.5 }),
  tripKm: font(9, '800', { color: palette.gold }),
  tripRoute: { flexDirection: 'row', alignItems: 'center' },
  // Each end takes half the row and truncates, so a long pickup address no
  // longer swallows the line and pushes the arrow and drop out of alignment.
  tripCity: { ...font(11, '800', { color: palette.white }), flex: 1, minWidth: 0 },
  tripCityPick: { marginRight: s(6) },
  tripCityDrop: { textAlign: 'right', marginLeft: s(6) },

  vehicleRow: { flexDirection: 'row', alignItems: 'center' },
  vehicleBody: { flex: 1, marginHorizontal: s(10) },
  vehiclePapers: { marginTop: s(9) },
  callDisabled: { opacity: 0.4 },
  noTrip: font(11, '700', { color: 'rgba(255,255,255,0.7)' }),
  noKyc: font(11, '600', { color: palette.slate500 }),
  vehicleReg: font(11, '800', { color: palette.navy, letterSpacing: 0.5 }),
  vehicleModel: font(9, '400', { color: palette.slate500 }),

  kycCard: {
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  kycRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(11),
    paddingHorizontal: s(12),
  },
  kycDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  // With dates beneath, the row gives up most of its bottom padding to them.
  kycRowTight: { paddingBottom: s(5) },
  kycBody: { flex: 1, marginHorizontal: s(11) },
  /*
   * Dates, chip and notice, set under the title column (12 row padding + 26
   * icon well + 11 gap) so they read as part of the paper above them.
   */
  kycDetail: {
    paddingLeft: s(49),
    paddingRight: s(12),
    paddingBottom: s(9),
  },
  kycVerdict: {
    ...font(8.5, '600', { color: palette.slate500, lineHeight: 1.4 }),
    paddingLeft: s(49),
    paddingRight: s(12),
    paddingBottom: s(6),
  },
  records: { marginTop: s(8) },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(8),
    paddingHorizontal: s(11),
  },
  detailDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  detailLabel: { width: s(110), ...font(9.5, '700', { color: palette.slate500 }) },
  detailValue: { flex: 1, textAlign: 'right', ...font(10.5, '800', { color: palette.navy }) },
  kycNotice: { marginTop: s(7) },
  kycTitle: font(11, '800', { color: palette.navy }),
  kycMeta: font(9, '400', { color: palette.slate500 }),
  pillGold: {
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldSoft,
    borderRadius: radius.sm,
  },
  pillGoldText: font(8, '800', { color: palette.goldText }),

  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(8),
  },
  sectionNoMargin: { marginBottom: 0 },
  approveAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.pill,
    backgroundColor: palette.goldSoft,
  },
  approveAllText: {
    ...font(9, '800', { color: palette.navy, letterSpacing: 0.3 }),
    marginLeft: s(4),
  },
  gateNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(10),
    marginBottom: s(8),
    borderRadius: radius.md,
    backgroundColor: '#fff7e0',
  },
  gateNoteText: {
    ...font(10, '600', { color: '#8a5a00', lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(7),
  },
  statusPill: {
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
    marginRight: s(11),
  },
  statusPillText: font(8, '800', { letterSpacing: 0.4 }),
  statusApproved: { backgroundColor: '#e8f7ee' },
  statusApprovedText: { color: '#16a34a' },
  statusPending: { backgroundColor: '#fff7e0' },
  statusPendingText: { color: '#8a5a00' },
  statusRejected: { backgroundColor: '#fff1f2' },
  statusRejectedText: { color: palette.red },
  /*
   * Under the title column too, so the actions line up with what they judge.
   *
   * It wraps. A pending paper with a scan carries Approve, Reject and Replace,
   * and the three run past the 225 design px left of the indented column — the
   * card clips, so Replace was cut off at the right edge. The space between
   * wrapped lines is each button's own bottom margin, not `rowGap`: a vertical
   * gap is the one this Fabric build blows up, and the bottom padding gives
   * back what the last line's margin adds.
   */
  reviewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingLeft: s(49),
    paddingRight: s(12),
    paddingBottom: s(5),
  },
  reviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(6),
    paddingVertical: s(6),
    paddingHorizontal: s(12),
    borderRadius: radius.md,
  },
  reviewApprove: { backgroundColor: palette.goldSoft },
  // An expired paper: the server refuses it, so the button says so by look.
  reviewDisabled: { opacity: 0.4 },
  reviewApproveText: {
    ...font(10, '800', { color: palette.navy }),
    marginLeft: s(5),
  },
  reviewReject: { backgroundColor: '#fff1f2' },
  /*
   * The verdict buttons keep their gap on the right, so whichever button
   * wraps starts flush with the column instead of indented by a left margin.
   * Upload / Replace is last in line (first once approved) and needs none.
   */
  reviewGap: { marginRight: s(8) },
  reviewRejectText: {
    ...font(10, '800', { color: palette.red }),
    marginLeft: s(5),
  },

  footerBlock: {
    paddingTop: s(14),
    paddingHorizontal: s(12),
    paddingBottom: s(20),
  },
  blockBtn: { marginTop: s(8) },

  assignBtn: { marginTop: s(10) },

  pressed: { opacity: 0.8 },
});
